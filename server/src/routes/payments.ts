import express from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { recordActivityEvent, tryConfirmAppointmentForContract } from '../services/workflow.js';
import { createAutomationTaskIfEnabled } from '../services/automation.js';
import { isPortfolioSessionContract } from '../services/portfolioSession.js';
import { notifyPaymentConfirmed } from '../services/emailNotifications.js';

const router = express.Router();
const _prisma = prisma as any;

const asInt = (value: any) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

router.get('/', authenticateToken, async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : undefined;
  const contractId = asInt(req.query.contractId);
  const orderId = asInt(req.query.orderId);
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';

  try {
    const payments = await _prisma.payment.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!status && !includeArchived ? { status: { not: 'CANCELLED' } } : {}),
        ...(contractId ? { contractId } : {}),
        ...(orderId ? { orderId } : {}),
      } as any,
      include: {
        contract: { include: { quote: { include: { client: true, lead: true } } } },
        order: { include: { client: true, gallery: true } },
      } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });
    res.json({ payments });
  } catch (error) {
    console.error('List payments error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/for-contract/:contractId', authenticateToken, async (req, res) => {
  const contractId = Number(req.params.contractId);
  if (!Number.isFinite(contractId)) return res.status(400).json({ message: 'ID inválido.' });

  const { amountCents, dueAt, method, externalRef } = req.body ?? {};

  try {
    const contract = await _prisma.contract.findUnique({
      where: { id: contractId },
      include: { quote: { include: { lead: true } }, payments: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (isPortfolioSessionContract(contract)) {
      return res.status(409).json({ message: 'Pagamento contratual não se aplica a Ensaio de Portfólio. Fotos extras são cobradas separadamente na galeria.' });
    }

    const nextAmount = Number.isFinite(Number(amountCents))
      ? Math.max(0, Number(amountCents))
      : Math.max(0, Number(contract.quote?.totalCents || 0));

    const payment = await _prisma.payment.create({
      data: {
        contractId: contract.id,
        amountCents: nextAmount,
        currency: contract.quote?.currency || 'BRL',
        dueAt: dueAt ? new Date(dueAt) : null,
        method: typeof method === 'string' && method.trim() ? method.trim() : null,
        externalRef: typeof externalRef === 'string' && externalRef.trim() ? externalRef.trim() : null,
        status: 'PENDING',
      } as any,
      include: { contract: { include: { quote: { include: { client: true, lead: true } } } } } as any,
    });

    await _prisma.activityEvent.create({
      data: {
        type: 'PAYMENT_CREATED',
        leadId: payment.contract?.leadId ?? payment.contract?.quote?.leadId ?? null,
        clientId: payment.contract?.clientId ?? payment.contract?.quote?.clientId ?? null,
        data: { paymentId: payment.id, contractId: contract.id, amountCents: payment.amountCents },
      } as any,
    });

    res.json({ payment });
  } catch (error) {
    console.error('Create payment for contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/for-order/:orderId', authenticateToken, async (req, res) => {
  const orderId = Number(req.params.orderId);
  if (!Number.isFinite(orderId)) return res.status(400).json({ message: 'ID inválido.' });

  const { amountCents, dueAt, method, externalRef } = req.body ?? {};

  try {
    const order = await _prisma.galleryOrder.findUnique({ where: { id: orderId } } as any);
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });

    const nextAmount = Number.isFinite(Number(amountCents))
      ? Math.max(0, Number(amountCents))
      : Math.max(0, Number(order.totalCents || 0));

    const payment = await _prisma.payment.create({
      data: {
        orderId: order.id,
        amountCents: nextAmount,
        currency: order.currency || 'BRL',
        dueAt: dueAt ? new Date(dueAt) : null,
        method: typeof method === 'string' && method.trim() ? method.trim() : null,
        externalRef: typeof externalRef === 'string' && externalRef.trim() ? externalRef.trim() : null,
        status: 'PENDING',
      } as any,
      include: { order: { include: { client: true, gallery: true } } } as any,
    });

    res.json({ payment });
  } catch (error) {
    console.error('Create payment for order error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/mark-paid', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 6) {
    return res.status(400).json({ message: 'Informe um motivo/justificativa para marcar o pagamento como pago.' });
  }
  const actor = (req as any).user ?? null;
  const markedPaidAt = new Date();

  try {
    const result = await _prisma.$transaction(async (tx: any) => {
      const payment = await tx.payment.update({
        where: { id },
        data: { status: 'PAID', paidAt: markedPaidAt },
        include: {
          contract: { include: { quote: { include: { client: true, lead: true } }, gallery: true } },
          order: { include: { client: true, gallery: true } },
        } as any,
      });

      if (payment.orderId) {
        await tx.galleryOrder.update({ where: { id: payment.orderId }, data: { status: 'PAID' } } as any);
        if (payment.order?.galleryId) {
          await tx.clientGallery.update({ where: { id: payment.order.galleryId }, data: { status: 'READY_FOR_EDITING' } } as any);
        }
      }

      await recordActivityEvent(tx, {
        type: payment.orderId ? 'EXTRA_PAYMENT_PAID' : 'PAYMENT_MARKED_PAID',
        leadId: payment.contract?.leadId ?? payment.contract?.quote?.leadId ?? null,
        clientId: payment.contract?.clientId ?? payment.contract?.quote?.clientId ?? payment.order?.clientId ?? null,
        data: {
          paymentId: payment.id,
          contractId: payment.contractId ?? null,
          orderId: payment.orderId ?? null,
          galleryId: payment.order?.galleryId ?? null,
          manual: true,
          reason,
          actorId: actor?.id ?? null,
          actorUsername: actor?.username ?? null,
          markedPaidAt: markedPaidAt.toISOString(),
        },
      });

      const workflow = payment.contractId
        ? await tryConfirmAppointmentForContract(tx, payment.contractId, 'payment_paid')
        : null;

      return { payment, workflow };
    });

    try {
      await createAutomationTaskIfEnabled(_prisma, 'PAYMENT_CONFIRMED_FOLLOW_UP', {
        kind: 'FOLLOW_UP',
        dueAt: new Date(),
        title: `Pagamento Recebido: ${result.payment.contract?.quote?.lead?.name || 'Cliente'}`,
        body: `Confirmar recebimento do valor de R$ ${(result.payment.amountCents / 100).toFixed(2)}`,
        leadId: result.payment.contract?.leadId ?? result.payment.contract?.quote?.leadId ?? null,
        clientId: result.payment.contract?.clientId ?? result.payment.contract?.quote?.clientId ?? result.payment.order?.clientId ?? null,
        metadata: { paymentId: result.payment.id, contractId: result.payment.contractId ?? null, orderId: result.payment.orderId ?? null },
      });
    } catch (e) {
      console.error('Error creating automation task for payment:', e);
    }

    await notifyPaymentConfirmed(_prisma, result.payment);
    res.json({ payment: result.payment, workflow: result.workflow });
  } catch (error) {
    console.error('Mark payment paid error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/cancel', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const payment = await _prisma.payment.findUnique({
      where: { id },
      include: {
        contract: { include: { quote: { include: { client: true, lead: true } } } },
        order: { include: { client: true, gallery: true } },
      } as any,
    });
    if (!payment) return res.status(404).json({ message: 'Pagamento não encontrado.' });
    if (payment.status === 'PAID') {
      return res.status(409).json({ message: 'Pagamento PAID não pode ser cancelado ou apagado. Mantenha o histórico financeiro.' });
    }
    const updated = await _prisma.payment.update({
      where: { id },
      data: { status: 'CANCELLED' } as any,
      include: {
        contract: { include: { quote: { include: { client: true, lead: true } } } },
        order: { include: { client: true, gallery: true } },
      } as any,
    });
    await recordActivityEvent(_prisma, {
      type: 'PAYMENT_CANCELLED',
      leadId: updated.contract?.leadId ?? updated.contract?.quote?.leadId ?? null,
      clientId: updated.contract?.clientId ?? updated.contract?.quote?.clientId ?? updated.order?.clientId ?? null,
      data: { paymentId: updated.id, contractId: updated.contractId ?? null, orderId: updated.orderId ?? null },
    });
    res.json({ payment: updated });
  } catch (error) {
    console.error('Cancel payment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const payment = await _prisma.payment.findUnique({
      where: { id },
      include: { contract: { include: { quote: true } }, order: true } as any,
    });
    if (!payment) return res.status(404).json({ message: 'Pagamento não encontrado.' });
    if (payment.status === 'PAID') {
      return res.status(409).json({ message: 'Pagamento PAID não pode ser excluído. Mantenha o histórico financeiro.' });
    }
    if (payment.externalRef) {
      return res.status(409).json({ message: 'Pagamento com referência externa deve ser cancelado, não excluído.' });
    }
    if (!['PENDING', 'CANCELLED', 'FAILED'].includes(payment.status)) {
      return res.status(409).json({ message: 'Este pagamento deve permanecer no histórico financeiro.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    await recordActivityEvent(_prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      leadId: payment.contract?.leadId ?? payment.contract?.quote?.leadId ?? null,
      clientId: payment.contract?.clientId ?? payment.contract?.quote?.clientId ?? payment.order?.clientId ?? null,
      data: { entity: 'Payment', id: payment.id, contractId: payment.contractId ?? null, orderId: payment.orderId ?? null },
    });
    await _prisma.payment.delete({ where: { id } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete payment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
