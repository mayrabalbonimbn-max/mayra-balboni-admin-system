import express from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { recordActivityEvent } from '../services/workflow.js';
import { formatCpf, formatPhone, formatRg, normalizeCpf, normalizePhone } from '../lib/brDocuments.js';

const router = express.Router();
const _prisma = prisma as any;

const manualSourceLabels: Record<string, string> = {
  WHATSAPP: 'WhatsApp',
  INSTAGRAM: 'Instagram',
  REFERRAL: 'Indicação',
  RETURNING_CLIENT: 'Cliente antigo',
  SITE: 'Site',
  OTHER: 'Outro',
};

const cleanText = (value: unknown, maxLength = 2000) => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
};

const cleanEmail = (value: unknown) => {
  const email = cleanText(value, 254).toLowerCase();
  return email || '';
};

const digitsOnly = (value: unknown) => cleanText(value, 80).replace(/\D/g, '');

const cleanInstagram = (value: unknown) => {
  const text = cleanText(value, 80).replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '');
  return text.replace(/\/+$/, '').trim();
};

const normalizeSource = (value: unknown) => {
  const source = cleanText(value, 40).toUpperCase();
  return manualSourceLabels[source] ? source : 'OTHER';
};

const extractManualClientInput = (body: any) => {
  const name = cleanText(body?.fullName ?? body?.name, 160);
  const cpf = formatCpf(body?.cpf);
  const rg = formatRg(body?.rg);
  const email = cleanEmail(body?.email);
  const whatsapp = formatPhone(body?.whatsapp ?? body?.phone) || cleanText(body?.whatsapp ?? body?.phone, 80);
  const alternatePhone = formatPhone(body?.alternatePhone ?? body?.phoneAlternative) || cleanText(body?.alternatePhone ?? body?.phoneAlternative, 80);
  const instagram = cleanInstagram(body?.instagram);
  const source = normalizeSource(body?.source);
  const notes = cleanText(body?.notes, 4000);

  return { name, cpf, rg, email, whatsapp, alternatePhone, instagram, source, notes };
};

const buildManualClientNotes = (input: ReturnType<typeof extractManualClientInput>) => {
  const metadata = [
    `Origem: ${manualSourceLabels[input.source]}`,
    input.cpf ? `CPF: ${input.cpf}` : null,
    input.rg ? `RG: ${input.rg}` : null,
    input.instagram ? `Instagram: @${input.instagram}` : null,
    input.alternatePhone ? `Telefone alternativo: ${input.alternatePhone}` : null,
  ].filter(Boolean);

  return [
    metadata.length ? `[Dados manuais]\n${metadata.join('\n')}\n[/Dados manuais]` : null,
    input.notes ? `Observações internas:\n${input.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n\n') || null;
};

const findDuplicateClient = async (input: ReturnType<typeof extractManualClientInput>, excludeId?: number) => {
  const phoneDigits = digitsOnly(input.whatsapp);
  const cpfDigits = normalizeCpf(input.cpf);
  const duplicateHints = [
    input.email ? { email: { equals: input.email, mode: 'insensitive' } } : null,
    phoneDigits.length >= 4 ? { phone: { contains: phoneDigits.slice(-4) } } : null,
    cpfDigits.length >= 4 ? { notes: { contains: cpfDigits.slice(-4), mode: 'insensitive' } } : null,
    input.instagram ? { notes: { contains: input.instagram, mode: 'insensitive' } } : null,
  ].filter(Boolean);

  if (duplicateHints.length === 0) return null;

  const candidates = await _prisma.client.findMany({
    where: {
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: duplicateHints,
    },
    select: { id: true, name: true, email: true, phone: true, notes: true, archivedAt: true },
    take: 100,
  });

  return (
    candidates.find((client: any) => {
      const sameEmail = input.email && cleanEmail(client.email) === input.email;
      const samePhone = phoneDigits && normalizePhone(client.phone) === phoneDigits;
      const sameCpf = cpfDigits && normalizeCpf(client.notes) === cpfDigits;
      const sameInstagram = input.instagram && cleanText(client.notes).toLowerCase().includes(input.instagram.toLowerCase());
      return sameEmail || samePhone || sameCpf || sameInstagram;
    }) ?? null
  );
};

const sanitizedManualClientEvent = (input: ReturnType<typeof extractManualClientInput>) => ({
  source: input.source,
  hasEmail: Boolean(input.email),
  hasWhatsapp: Boolean(input.whatsapp),
  hasAlternatePhone: Boolean(input.alternatePhone),
  hasCpf: Boolean(input.cpf),
  hasRg: Boolean(input.rg),
  hasInstagram: Boolean(input.instagram),
  createdFrom: 'admin_clients',
});

router.get('/', authenticateToken, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const archived = req.query.archived === 'true';
  const includeArchived = req.query.includeArchived === 'true';

  try {
    const clients = await _prisma.client.findMany({
      where: {
        ...(archived ? { archivedAt: { not: null } } : includeArchived ? {} : { archivedAt: null }),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { notes: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });

    res.json({ clients });
  } catch (error) {
    console.error('List clients error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const input = extractManualClientInput(req.body ?? {});
  if (!input.name) {
    return res.status(400).json({ message: 'Nome é obrigatório.' });
  }
  if (!input.email && !input.whatsapp) {
    return res.status(400).json({ message: 'Informe WhatsApp ou e-mail para criar o cliente.' });
  }

  try {
    const duplicate = await findDuplicateClient(input);
    if (duplicate) {
      return res.status(409).json({
        message: 'Já existe um cliente com este e-mail, WhatsApp ou Instagram.',
        duplicate: { id: duplicate.id, name: duplicate.name, archived: Boolean(duplicate.archivedAt) },
      });
    }

    const client = await _prisma.client.create({
      data: {
        name: input.name,
        email: input.email || null,
        phone: input.whatsapp || null,
        notes: buildManualClientNotes(input),
      },
    });

    await recordActivityEvent(_prisma, {
      type: 'CLIENT_CREATED_MANUALLY',
      clientId: client.id,
      data: { clientId: client.id, ...sanitizedManualClientEvent(input) },
    });

    res.json({ client });
  } catch (error) {
    console.error('Create client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const client = await _prisma.client.findUnique({
      where: { id },
      include: {
        leads: { orderBy: { createdAt: 'desc' } },
        appointments: { orderBy: { startAt: 'desc' } },
        quotes: { orderBy: { createdAt: 'desc' }, include: { items: true, lead: true, contract: true } },
        contracts: { orderBy: { createdAt: 'desc' }, include: { quote: true, payments: true, gallery: true } },
        galleries: { orderBy: { createdAt: 'desc' }, include: { _count: { select: { photos: true, orders: true } } } },
        orders: { orderBy: { createdAt: 'desc' }, include: { items: true, payments: true, gallery: true } },
        tasks: { where: { status: 'PENDING' }, orderBy: { dueAt: 'asc' }, take: 50 },
        events: { orderBy: { createdAt: 'desc' }, take: 100 },
      } as any,
    });

    if (!client) return res.status(404).json({ message: 'Cliente não encontrado.' });
    res.json({ client });
  } catch (error) {
    console.error('Get client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const existing = await _prisma.client.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ message: 'Cliente não encontrado.' });

    const input = extractManualClientInput({
      name: req.body?.fullName ?? req.body?.name ?? existing.name,
      email: req.body?.email ?? existing.email,
      whatsapp: req.body?.whatsapp ?? req.body?.phone ?? existing.phone,
      alternatePhone: req.body?.alternatePhone,
      instagram: req.body?.instagram,
      source: req.body?.source,
      notes: req.body?.notes ?? '',
    });

    if (!input.name) {
      return res.status(400).json({ message: 'Nome é obrigatório.' });
    }
    if (!input.email && !input.whatsapp) {
      return res.status(400).json({ message: 'Informe WhatsApp ou e-mail para salvar o cliente.' });
    }

    const duplicate = await findDuplicateClient(input, id);
    if (duplicate) {
      return res.status(409).json({
        message: 'Já existe outro cliente com este e-mail, WhatsApp ou Instagram.',
        duplicate: { id: duplicate.id, name: duplicate.name, archived: Boolean(duplicate.archivedAt) },
      });
    }

    const client = await _prisma.client.update({
      where: { id },
      data: {
        name: input.name,
        email: input.email || null,
        phone: input.whatsapp || null,
        notes: buildManualClientNotes(input),
      },
    });

    await recordActivityEvent(_prisma, {
      type: 'CLIENT_UPDATED_MANUALLY',
      clientId: client.id,
      data: { clientId: client.id, ...sanitizedManualClientEvent(input) },
    });

    res.json({ client });
  } catch (error) {
    console.error('Update client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const client = await _prisma.client.update({ where: { id }, data: { archivedAt: new Date() } });
    await recordActivityEvent(_prisma, {
      type: 'CLIENT_ARCHIVED',
      clientId: client.id,
      data: { clientId: client.id },
    });
    res.json({ client });
  } catch (error) {
    console.error('Archive client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const client = await _prisma.client.update({ where: { id }, data: { archivedAt: null } });
    await recordActivityEvent(_prisma, {
      type: 'CLIENT_RESTORED',
      clientId: client.id,
      data: { clientId: client.id },
    });
    res.json({ client });
  } catch (error) {
    console.error('Restore client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const client = await _prisma.client.findUnique({
      where: { id },
      include: {
        contracts: { include: { payments: true } },
        appointments: true,
        galleries: true,
        orders: { include: { payments: true } },
      } as any,
    });
    if (!client) return res.status(404).json({ message: 'Cliente não encontrado.' });

    const hasCriticalLinks =
      (client.contracts ?? []).length > 0 ||
      (client.appointments ?? []).length > 0 ||
      (client.galleries ?? []).length > 0 ||
      (client.orders ?? []).length > 0 ||
      (client.contracts ?? []).some((contract: any) => (contract.payments ?? []).length > 0) ||
      (client.orders ?? []).some((order: any) => (order.payments ?? []).length > 0);
    if (hasCriticalLinks) {
      return res.status(409).json({ message: 'Cliente possui contratos, pagamentos, agendamentos ou galerias. Arquive em vez de excluir.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }

    await recordActivityEvent(_prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      clientId: client.id,
      data: { entity: 'Client', id: client.id },
    });
    await _prisma.client.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    console.error('Delete client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
