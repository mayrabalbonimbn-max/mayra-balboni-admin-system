import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  ensureCommercialDefaults,
  getCommercialSettings,
  listCommercialPackages,
  normalizeCommercialPackageInput,
  publicPackagePayload,
} from '../services/commercial.js';
import { recordActivityEvent } from '../services/workflow.js';

const router = express.Router();

router.get('/public/packages', async (req, res) => {
  try {
    const packages = await listCommercialPackages(prisma, false);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ packages: packages.map(publicPackagePayload) });
  } catch (error) {
    console.error('Get public commercial packages error:', error);
    res.status(500).json({ message: 'Não foi possível carregar os pacotes comerciais.' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    await ensureCommercialDefaults(prisma);
    const [packages, settings] = await Promise.all([
      listCommercialPackages(prisma, true),
      getCommercialSettings(prisma),
    ]);
    res.json({ packages, settings });
  } catch (error) {
    console.error('Get commercial settings error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/packages', authenticateToken, async (req, res) => {
  const input = normalizeCommercialPackageInput(req.body ?? {});
  if (!input.packageKey || !input.name) return res.status(400).json({ message: 'Informe chave e nome do pacote.' });

  try {
    const pkg = await prisma.commercialPackage.create({ data: input } as any);
    await recordActivityEvent(prisma, { type: 'COMMERCIAL_PACKAGE_CREATED', data: { packageKey: pkg.packageKey, packageId: pkg.id } });
    res.status(201).json({ package: pkg });
  } catch (error) {
    console.error('Create commercial package error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.put('/packages/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const current = await prisma.commercialPackage.findUnique({ where: { id } } as any);
    if (!current) return res.status(404).json({ message: 'Pacote não encontrado.' });
    const input = normalizeCommercialPackageInput(req.body ?? {}, current);
    const pkg = await prisma.commercialPackage.update({ where: { id }, data: input } as any);
    await recordActivityEvent(prisma, { type: 'COMMERCIAL_PACKAGE_UPDATED', data: { packageKey: pkg.packageKey, packageId: pkg.id } });
    res.json({ package: pkg });
  } catch (error) {
    console.error('Update commercial package error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/packages/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const pkg = await prisma.commercialPackage.update({ where: { id }, data: { active: false } } as any);
    await recordActivityEvent(prisma, { type: 'COMMERCIAL_PACKAGE_ARCHIVED', data: { packageKey: pkg.packageKey, packageId: pkg.id } });
    res.json({ package: pkg });
  } catch (error) {
    console.error('Archive commercial package error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.put('/settings', authenticateToken, async (req, res) => {
  const extras = Array.isArray(req.body?.extras)
    ? req.body.extras.map((item: any) => ({
        key: String(item.key || item.name || '').trim(),
        name: String(item.name || '').trim(),
        priceCents: Math.max(0, Math.round(Number(item.priceCents || 0))),
        unit: String(item.unit || '').trim(),
      })).filter((item: any) => item.key && item.name)
    : undefined;
  const conditions = req.body?.conditions && typeof req.body.conditions === 'object' ? req.body.conditions : undefined;

  try {
    if (extras) await prisma.commercialSetting.upsert({ where: { key: 'extras' }, create: { key: 'extras', value: extras }, update: { value: extras } } as any);
    if (conditions) await prisma.commercialSetting.upsert({ where: { key: 'conditions' }, create: { key: 'conditions', value: conditions }, update: { value: conditions } } as any);
    const settings = await getCommercialSettings(prisma);
    await recordActivityEvent(prisma, { type: 'COMMERCIAL_SETTINGS_UPDATED', data: { extrasCount: Array.isArray(settings.extras) ? settings.extras.length : 0 } });
    res.json({ settings });
  } catch (error) {
    console.error('Update commercial settings error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
