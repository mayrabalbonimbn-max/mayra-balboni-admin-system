import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { recordActivityEvent } from '../services/workflow.js';
import { createAutomationTaskIfEnabled } from '../services/automation.js';
import { commercialSnapshot, listCommercialPackages, packageSnapshot } from '../services/commercial.js';
import { notifyQuoteGenerated } from '../services/emailNotifications.js';

const router = express.Router();

const asInt = (value: any) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const computeTotals = (items: Array<{ quantity: number; unitPriceCents: number; isSelected?: boolean }>, discountCents: number) => {
  const subtotalCents = items.reduce((sum, item) => {
    const qty = Number.isFinite(item.quantity) ? item.quantity : 0;
    const price = Number.isFinite(item.unitPriceCents) ? item.unitPriceCents : 0;
    const selected = item.isSelected !== false;
    if (!selected) return sum;
    return sum + Math.max(0, qty) * Math.max(0, price);
  }, 0);

  const safeDiscount = Math.max(0, discountCents || 0);
  const totalCents = Math.max(0, subtotalCents - safeDiscount);
  return { subtotalCents, discountCents: safeDiscount, totalCents };
};

router.get('/', authenticateToken, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : undefined;
  const leadId = asInt(req.query.leadId);
  const clientId = asInt(req.query.clientId);
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';

  try {
    const quotes = await prisma.quote.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!status && !includeArchived ? { status: { not: 'CANCELLED' } } : {}),
        ...(leadId ? { leadId } : {}),
        ...(clientId ? { clientId } : {}),
        ...(q
          ? {
              OR: [
                { notes: { contains: q, mode: 'insensitive' } },
                { lead: { name: { contains: q, mode: 'insensitive' } } },
                { client: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      } as any,
      include: { lead: true, client: true, items: true, contract: true } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });

    res.json({ quotes });
  } catch (error) {
    console.error('List quotes error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const { leadId, clientId, currency, discountCents, notes, expiresAt, items } = req.body ?? {};

  const parsedItems = Array.isArray(items) ? items : [];
  const normalizedItems = parsedItems
    .map((i: any) => ({
      name: typeof i?.name === 'string' ? i.name.trim() : '',
      description: typeof i?.description === 'string' ? i.description.trim() : null,
      kind: typeof i?.kind === 'string' ? i.kind.trim() : null,
      quantity: Number.isFinite(Number(i?.quantity)) ? Math.max(1, Number(i.quantity)) : 1,
      unitPriceCents: Number.isFinite(Number(i?.unitPriceCents)) ? Math.max(0, Number(i.unitPriceCents)) : 0,
      isOptional: Boolean(i?.isOptional),
      isSelected: i?.isSelected === false ? false : true,
    }))
    .filter((i: any) => i.name);

  const totals = computeTotals(normalizedItems, Number.isFinite(Number(discountCents)) ? Number(discountCents) : 0);

  try {
    const quote = await prisma.quote.create({
      data: {
        leadId: typeof leadId === 'number' ? leadId : null,
        clientId: typeof clientId === 'number' ? clientId : null,
        currency: typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'BRL',
        notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        ...totals,
        items: {
          create: normalizedItems,
        },
      } as any,
      include: { lead: true, client: true, items: true } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'QUOTE_CREATED',
        leadId: quote.leadId ?? null,
        clientId: quote.clientId ?? null,
        data: { quoteId: quote.id, totalCents: quote.totalCents, currency: quote.currency },
      } as any,
    });

    await notifyQuoteGenerated(prisma, quote);

    res.json({ quote });
  } catch (error) {
    console.error('Create quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/from-lead/:leadId', authenticateToken, async (req, res) => {
  const leadId = Number(req.params.leadId);
  if (!Number.isFinite(leadId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.findUnique({ where: { id: leadId }, include: { client: true } } as any);
    if (!lead) return res.status(404).json({ message: 'Lead não encontrado.' });

    let clientId: number | null = lead.clientId ?? null;
    if (!clientId && (lead.email || lead.phone)) {
      const existing = await prisma.client.findFirst({
        where: {
          OR: [
            ...(lead.email ? [{ email: lead.email }] : []),
            ...(lead.phone ? [{ phone: lead.phone }] : []),
          ],
        },
      } as any);
      if (existing) {
        clientId = existing.id;
        await prisma.lead.update({ where: { id: lead.id }, data: { clientId } } as any);
      }
    }
    if (!clientId) {
      const client = await prisma.client.create({
        data: {
          name: lead.name,
          email: lead.email ?? null,
          phone: lead.phone ?? null,
          notes: lead.message ?? null,
        } as any,
      });
      clientId = client.id;
      await prisma.lead.update({ where: { id: lead.id }, data: { clientId } } as any);
    }

    const leadPackageSnapshot = lead.data?.recommendedPackageSnapshot ?? lead.data?.selectedPackageSnapshot ?? null;
    const packages = await listCommercialPackages(prisma);
    const fallbackPackage = packages[0] ?? null;
    const selectedSnapshot = leadPackageSnapshot ?? (fallbackPackage ? packageSnapshot(fallbackPackage) : null);
    const packageTotal = Number(selectedSnapshot?.priceCents ?? 0);
    const settingsSnapshot = await commercialSnapshot(prisma);
    const quoteValidityDays = Number((settingsSnapshot.conditions as any)?.quoteValidityDays || 15);

    const baseItems = selectedSnapshot
      ? [
          {
            name: selectedSnapshot.packageName ?? selectedSnapshot.name,
            description: selectedSnapshot.description ?? 'Pacote base recomendado para este lead.',
            kind: 'PACKAGE',
            quantity: 1,
            unitPriceCents: packageTotal,
            isOptional: false,
            isSelected: true,
          },
          ...(Array.isArray(settingsSnapshot.extras)
            ? settingsSnapshot.extras.map((extra: any) => ({
                name: extra.name,
                description: `Extra comercial configurado: ${extra.unit || 'unidade'}.`,
                kind: 'EXTRA',
                quantity: 1,
                unitPriceCents: Number(extra.priceCents || 0),
                isOptional: true,
                isSelected: false,
              }))
            : []),
        ]
      : [
      {
        name: 'Pacote principal',
        description: 'Pacote base do ensaio (ajuste os valores e detalhes conforme necessário).',
        kind: 'PACKAGE',
        quantity: 1,
        unitPriceCents: 0,
        isOptional: false,
        isSelected: true,
      },
      {
        name: 'Fotos extras',
        description: 'Upsell sugerido: número extra de fotos tratadas.',
        kind: 'EXTRA',
        quantity: 1,
        unitPriceCents: 0,
        isOptional: true,
        isSelected: false,
      },
      {
        name: 'Álbum impresso',
        description: 'Upsell sugerido: álbum ou fineart.',
        kind: 'EXTRA',
        quantity: 1,
        unitPriceCents: 0,
        isOptional: true,
        isSelected: false,
      },
      {
        name: 'Desconto à vista',
        description: 'Sugestão: aplicar desconto em pagamento à vista.',
        kind: 'DISCOUNT_HINT',
        quantity: 1,
        unitPriceCents: 0,
        isOptional: true,
        isSelected: false,
      },
    ];

    const totals = computeTotals(baseItems, 0);
    const quote = await prisma.quote.create({
      data: {
        leadId: lead.id,
        clientId,
        currency: 'BRL',
        notes: lead.message ?? null,
        expiresAt: new Date(Date.now() + quoteValidityDays * 24 * 60 * 60 * 1000),
        selectedPackageSnapshot: selectedSnapshot,
        commercialSnapshot: settingsSnapshot,
        ...totals,
        items: { create: baseItems },
      } as any,
      include: { lead: true, client: true, items: true } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'QUOTE_CREATED_FROM_LEAD',
        leadId: lead.id,
        clientId,
        data: { quoteId: quote.id },
      } as any,
    });

    await notifyQuoteGenerated(prisma, quote);

    res.json({ quote });
  } catch (error) {
    console.error('Create quote from lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const quote = await prisma.quote.findUnique({
      where: { id },
      include: { lead: true, client: true, items: true, contract: true } as any,
    });
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });
    res.json({ quote });
  } catch (error) {
    console.error('Get quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { status, currency, discountCents, notes, expiresAt } = req.body ?? {};

  try {
    const quote = await prisma.quote.findUnique({ where: { id }, include: { items: true } } as any);
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });

    const nextDiscount = Number.isFinite(Number(discountCents)) ? Number(discountCents) : quote.discountCents;
    const totals = computeTotals(quote.items ?? [], nextDiscount);

    const updated = await prisma.quote.update({
      where: { id },
      data: {
        ...(typeof status === 'string' ? { status: status.trim().toUpperCase() } : {}),
        ...(typeof currency === 'string' && currency.trim() ? { currency: currency.trim().toUpperCase() } : {}),
        ...(discountCents !== undefined ? { ...totals } : {}),
        ...(typeof notes === 'string' ? { notes: notes.trim() || null } : {}),
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      } as any,
      include: { lead: true, client: true, items: true, contract: true } as any,
    });

    const changedToAccepted = quote.status !== 'ACCEPTED' && updated.status === 'ACCEPTED';
    if (changedToAccepted) {
      await createAutomationTaskIfEnabled(prisma, 'QUOTE_APPROVED_RELEASE_CONTRACT', {
        kind: 'FOLLOW_UP',
        dueAt: new Date(),
        title: `Liberar contrato do orçamento #${updated.id}`,
        body: 'Conferir dados e enviar formulário/contrato privado somente se o orçamento foi aprovado.',
        leadId: updated.leadId ?? null,
        clientId: updated.clientId ?? null,
        metadata: { quoteId: updated.id },
      });
    }

    res.json({ quote: updated });
  } catch (error) {
    console.error('Update quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.put('/:id/items', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { items, discountCents } = req.body ?? {};
  const parsedItems = Array.isArray(items) ? items : [];
  const normalizedItems = parsedItems
    .map((i: any) => ({
      name: typeof i?.name === 'string' ? i.name.trim() : '',
      description: typeof i?.description === 'string' ? i.description.trim() : null,
      kind: typeof i?.kind === 'string' ? i.kind.trim() : null,
      quantity: Number.isFinite(Number(i?.quantity)) ? Math.max(1, Number(i.quantity)) : 1,
      unitPriceCents: Number.isFinite(Number(i?.unitPriceCents)) ? Math.max(0, Number(i.unitPriceCents)) : 0,
      isOptional: Boolean(i?.isOptional),
      isSelected: i?.isSelected === false ? false : true,
    }))
    .filter((i: any) => i.name);

  try {
    const quote = await prisma.quote.findUnique({ where: { id } } as any);
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });

    const nextDiscount = Number.isFinite(Number(discountCents)) ? Number(discountCents) : quote.discountCents;
    const totals = computeTotals(normalizedItems, nextDiscount);

    const updated = await prisma.$transaction(async (tx: any) => {
      await tx.quoteItem.deleteMany({ where: { quoteId: id } });
      if (normalizedItems.length) {
        await tx.quoteItem.createMany({ data: normalizedItems.map((i: any) => ({ ...i, quoteId: id })) });
      }
      return tx.quote.update({
        where: { id },
        data: { ...totals },
        include: { lead: true, client: true, items: true, contract: true } as any,
      });
    });

    await prisma.activityEvent.create({
      data: {
        type: 'QUOTE_UPDATED_ITEMS',
        leadId: updated.leadId ?? null,
        clientId: updated.clientId ?? null,
        data: { quoteId: updated.id, totalCents: updated.totalCents, currency: updated.currency },
      } as any,
    });

    res.json({ quote: updated });
  } catch (error) {
    console.error('Update quote items error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/duplicate', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const original = await prisma.quote.findUnique({
      where: { id },
      include: { items: true } as any,
    });
    if (!original) return res.status(404).json({ message: 'Orçamento não encontrado.' });

    const items = (original.items ?? []).map((i: any) => ({
      name: i.name,
      description: i.description ?? null,
      kind: i.kind ?? null,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      isOptional: i.isOptional,
      isSelected: i.isSelected,
    }));

    const totals = computeTotals(items, original.discountCents ?? 0);

    const copy = await prisma.quote.create({
      data: {
        leadId: original.leadId ?? null,
        clientId: original.clientId ?? null,
        currency: original.currency,
        notes: original.notes ? `[Cópia] ${original.notes}` : null,
        expiresAt: null,
        status: 'DRAFT',
        ...totals,
        items: { create: items },
      } as any,
      include: { lead: true, client: true, items: true, contract: true } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'QUOTE_DUPLICATED',
        leadId: copy.leadId ?? null,
        clientId: copy.clientId ?? null,
        data: { originalQuoteId: id, newQuoteId: copy.id },
      } as any,
    });

    res.json({ quote: copy });
  } catch (error) {
    console.error('Duplicate quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const quote = await prisma.quote.findUnique({ where: { id }, include: { contract: true } } as any);
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });
    if (quote.contract?.status === 'SIGNED' || quote.contract?.signedAt) {
      return res.status(409).json({ message: 'Orçamento já virou contrato assinado. Mantenha o histórico e cancele/arquive o contrato.' });
    }
    const updated = await prisma.quote.update({
      where: { id },
      data: { status: 'CANCELLED' } as any,
      include: { lead: true, client: true, items: true, contract: true } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'QUOTE_ARCHIVED',
      leadId: updated.leadId ?? null,
      clientId: updated.clientId ?? null,
      data: { quoteId: updated.id },
    });
    res.json({ quote: updated });
  } catch (error) {
    console.error('Archive quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const updated = await prisma.quote.update({
      where: { id },
      data: { status: 'DRAFT' } as any,
      include: { lead: true, client: true, items: true, contract: true } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'QUOTE_RESTORED',
      leadId: updated.leadId ?? null,
      clientId: updated.clientId ?? null,
      data: { quoteId: updated.id },
    });
    res.json({ quote: updated });
  } catch (error) {
    console.error('Restore quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const quote = await prisma.quote.findUnique({ where: { id }, include: { contract: true } } as any);
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });
    if (quote.status !== 'DRAFT' || quote.contract) {
      return res.status(409).json({ message: 'Apenas orçamento rascunho sem contrato pode ser excluído. Arquive/cancele este orçamento.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    await recordActivityEvent(prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      leadId: quote.leadId ?? null,
      clientId: quote.clientId ?? null,
      data: { entity: 'Quote', id: quote.id },
    });
    await prisma.quote.delete({ where: { id } } as any);
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete quote error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
