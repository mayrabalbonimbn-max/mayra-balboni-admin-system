import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { automationDefinitions, ensureAutomationRules, logAutomation, serializeAutomationRule } from '../services/automation.js';
import { getEmailStatus, sendTestEmail } from '../services/emailService.js';

const router = express.Router();

const ruleKeys = new Set(automationDefinitions.map((rule) => rule.key));

const safeLog = (event: any) => ({
  id: event.id,
  type: event.type,
  createdAt: event.createdAt,
  leadId: event.leadId,
  clientId: event.clientId,
  data: event.data ?? null,
});

const automationEventTypes = [
  'AUTOMATION_RUN',
  'AUTOMATION_SKIPPED',
  'AUTOMATION_FAILED',
  'AUTOMATION_MANUAL',
  'AUTOMATION_RULE_UPDATED',
];

const emailEventTypes = [
  'EMAIL_FORM1_RECEIVED_SENT',
  'EMAIL_FORM2_RECEIVED_SENT',
  'EMAIL_CONTRACT_READY_SENT',
  'EMAIL_CONTRACT_SIGNED_UPLOAD_RECEIVED',
  'EMAIL_SIGNATURE_VALIDATED_SENT',
  'EMAIL_PAYMENT_CONFIRMED_SENT',
  'EMAIL_GALLERY_SELECTION_RECEIVED_SENT',
  'EMAIL_FINAL_GALLERY_PUBLISHED_SENT',
  'EMAIL_TEST_SENT',
  'EMAIL_SEND_FAILED',
  'EMAIL_SEND_DISABLED',
  'EMAIL_SEND_SKIPPED',
];

router.get('/', authenticateToken, async (req, res) => {
  try {
    const rules = await ensureAutomationRules(prisma);
    const [logs, pendingTasks, failedTasks] = await Promise.all([
      prisma.activityEvent.findMany({
        where: { type: { in: [...automationEventTypes, ...emailEventTypes] } },
        orderBy: { createdAt: 'desc' },
        take: 120,
      } as any),
      prisma.automationTask.count({ where: { status: 'PENDING' } } as any),
      prisma.automationTask.count({ where: { status: 'CANCELLED' } } as any),
    ]);

    res.json({
      rules,
      logs: logs.map(safeLog),
      stats: {
        totalRules: rules.length,
        enabledRules: rules.filter((rule: any) => rule.enabled).length,
        disabledRules: rules.filter((rule: any) => !rule.enabled).length,
        pendingTasks,
        failedTasks,
      },
      email: getEmailStatus(),
    });
  } catch (error) {
    console.error('List automation rules error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:key/logs', authenticateToken, async (req, res) => {
  const key = String(req.params.key || '').trim().toUpperCase();
  if (!ruleKeys.has(key as any)) return res.status(404).json({ message: 'Automação não encontrada.' });

  try {
    const logs = await prisma.activityEvent.findMany({
      where: {
        type: { in: [...automationEventTypes, ...emailEventTypes] },
        data: { path: ['ruleKey'], equals: key },
      } as any,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ logs: logs.map(safeLog) });
  } catch (error) {
    console.error('List automation logs error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:key', authenticateToken, async (req, res) => {
  const key = String(req.params.key || '').trim().toUpperCase();
  if (!ruleKeys.has(key as any)) return res.status(404).json({ message: 'Automação não encontrada.' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ message: 'Informe enabled como boolean.' });

  try {
    await ensureAutomationRules(prisma);
    const rule = await prisma.automationRule.update({
      where: { key },
      data: { enabled: req.body.enabled } as any,
    });
    await logAutomation(prisma, {
      key: key as any,
      status: 'MANUAL',
      message: req.body.enabled ? 'Automação ligada pela admin.' : 'Automação desligada pela admin.',
      data: { enabled: req.body.enabled },
    });
    const updated = await prisma.automationRule.findUnique({ where: { key } } as any);
    res.json({ rule: serializeAutomationRule(updated ?? rule) });
  } catch (error) {
    console.error('Toggle automation rule error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/email/test', authenticateToken, async (req, res) => {
  try {
    const result = await sendTestEmail(prisma);
    res.json({ ok: Boolean(result.sent), result, email: getEmailStatus() });
  } catch (error) {
    console.error('Send test email error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:key/test-log', authenticateToken, async (req, res) => {
  const key = String(req.params.key || '').trim().toUpperCase();
  if (!ruleKeys.has(key as any)) return res.status(404).json({ message: 'Automação não encontrada.' });

  try {
    await logAutomation(prisma, {
      key: key as any,
      status: 'MANUAL',
      message: 'Registro manual de teste criado pela admin. Nenhuma ação externa foi executada.',
      data: { dryRun: true },
    });
    const logs = await prisma.activityEvent.findMany({
      where: {
        type: { in: [...automationEventTypes, ...emailEventTypes] },
        data: { path: ['ruleKey'], equals: key },
      } as any,
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    res.json({ ok: true, logs: logs.map(safeLog) });
  } catch (error) {
    console.error('Create automation test log error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
