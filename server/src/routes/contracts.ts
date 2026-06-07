import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import crypto from 'crypto';
import fs from 'fs/promises';
import multer from 'multer';
import { rateLimit } from '../middleware/rateLimit.js';
import { prisma } from '../lib/prisma.js';
import { cleanString, optionalString, cleanToken } from '../lib/validation.js';
import { recordActivityEvent, tryConfirmAppointmentForContract } from '../services/workflow.js';
import { getActiveCommercialPackageByIdOrKey, packageSnapshot as commercialPackageSnapshot } from '../services/commercial.js';
import { officialContacts } from '../config/officialContacts.js';
import { createAutomationTaskIfEnabled, isAutomationEnabled, logAutomation } from '../services/automation.js';
import {
  notifyContractApproved,
  notifyContractApprovedToAdmin,
  notifyContractGeneratedForReview,
  notifyClientSignedUploadReceived,
  notifyForm2Submitted,
  notifyPortfolioContractAdmin,
  notifyPortfolioFormSubmitted,
  notifySignatureValidated,
  notifyStudioSignedUploadSaved,
} from '../services/emailNotifications.js';
import {
  buildContractFormResponseSnapshot,
  documentRecordNamingInclude,
  findPreferredContractPdf,
  generateContractApprovedPdf,
  generateContractFormResponsePdf,
  getDocumentDownloadFileName,
  publicDocument,
  registerSignedContractDocument,
  resolveDocumentPath,
  saveContractFormResponseDocument,
  storeStudioSignedContractUpload,
} from '../services/documents.js';
import { createZapSignDocumentForContract, getZapSignConfig, getZapSignDocumentStatus, handleZapSignWebhook } from '../services/zapSign.js';
import {
  isPortfolioSessionContract as isPortfolioSessionContractShared,
  isPortfolioSessionQuote as isPortfolioSessionQuoteShared,
} from '../services/portfolioSession.js';
import {
  CONTRACT_TEMPLATE_PORTFOLIO,
  CONTRACT_TEMPLATE_SERVICE,
  CONTRACT_TEMPLATE_SERVICE_MINOR,
  renderTemplateForContract,
} from '../services/contractTemplates.js';
import { normalizeCpf as normalizeBrazilianCpf, normalizePhone } from '../lib/brDocuments.js';

const router = express.Router();
const publicContractLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'contract-public' });
const publicContractSignLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, keyPrefix: 'contract-sign' });
const publicContractFormLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, keyPrefix: 'contract-form' });
const signedPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
});

const token = () => crypto.randomUUID().replace(/-/g, '');
const baseUrlFrom = (req: express.Request) => `${req.protocol}://${req.get('host')}`;
const zapSignActionsEnabled = () =>
  process.env.SIGNATURE_MODE === 'zapsign' || process.env.ZAPSIGN_ACTIONS_ENABLED === 'true';

const renderContractHtmlFromTemplate = async (contractOrQuote: any, type?: 'SERVICE_CONTRACT' | 'SERVICE_CONTRACT_MINOR' | 'PORTFOLIO_SESSION_CONTRACT') => {
  const quote = contractOrQuote?.quote ?? contractOrQuote;
  const templateType = type ?? (isPortfolioSessionQuote(quote) || isPortfolioSessionContract(contractOrQuote) ? CONTRACT_TEMPLATE_PORTFOLIO : CONTRACT_TEMPLATE_SERVICE);
  const rendered = await renderTemplateForContract(prisma, templateType, quote, contractOrQuote?.quote ? contractOrQuote : null);
  return rendered.html;
};

const recordContractTemplateSnapshot = async (contract: any, rendered: any) => {
  await recordActivityEvent(prisma, {
    type: 'CONTRACT_TEMPLATE_SNAPSHOT_RENDERED',
    leadId: contract?.leadId ?? null,
    clientId: contract?.clientId ?? null,
    data: {
      contractId: contract?.id ?? null,
      quoteId: contract?.quoteId ?? null,
      templateType: rendered.templateSnapshot?.type ?? null,
      templateVersion: rendered.templateSnapshot?.version ?? null,
      unresolvedPlaceholders: rendered.templateSnapshot?.unresolvedPlaceholders ?? [],
    },
  });
};

const eventData = (value: any) => {
  const data = value?.data ?? value;
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
};

const isPdfUpload = (file: Express.Multer.File | undefined) =>
  Boolean(
    file?.buffer?.length &&
      file.buffer.subarray(0, 5).toString('utf8') === '%PDF-' &&
      /\.pdf$/i.test(file.originalname || '') &&
      ['application/pdf', 'application/octet-stream', 'binary/octet-stream'].includes(String(file.mimetype || '').toLowerCase()),
  );

const validDocumentStatusWhere = { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] };
const finalSignedWhere = [
  { kind: 'CONTRACT_SIGNED_PDF', metadata: { path: ['provider'], equals: 'govbr-manual' } },
  { kind: 'CONTRACT_SIGNED_PDF', status: { in: ['FULLY_SIGNED_PENDING_ADMIN_REVIEW', 'SIGNED_VALIDATED'] } },
  { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING' },
  { kind: 'CONTRACT_SIGNED_UPLOAD_REJECTED' },
];

const serializeManualSignatureDocuments = (studioDocument: any, clientDocument: any, witnessDocument: any = null, finalDocument: any = null) => {
  const studioMetadata = eventData(studioDocument?.metadata);
  const clientMetadata = eventData(clientDocument?.metadata);
  const witnessMetadata = eventData(witnessDocument?.metadata);
  const finalMetadata = eventData(finalDocument?.metadata);
  const reviewMetadata = finalDocument ? finalMetadata : clientDocument ? clientMetadata : witnessMetadata;
  const status =
    finalDocument?.status === 'SIGNED_VALIDATED' || finalDocument?.status === 'SIGNED'
      ? 'SIGNED_VALIDATED'
      : finalDocument?.status === 'REJECTED' || finalDocument?.kind === 'CONTRACT_SIGNED_UPLOAD_REJECTED'
        ? 'SIGNATURE_REJECTED'
        : finalDocument
          ? 'FULLY_SIGNED_PENDING_ADMIN_REVIEW'
          : clientDocument
            ? 'CLIENT_SIGNED_PENDING_WITNESS'
            : witnessDocument
              ? 'WITNESS_SIGNED_PENDING_CLIENT'
              : studioDocument
                ? 'STUDIO_SIGNED'
                : 'STUDIO_SIGNATURE_PENDING';
  return {
    status,
    documentId: finalDocument?.id ?? clientDocument?.id ?? witnessDocument?.id ?? null,
    fileName: finalMetadata.originalName || finalDocument?.fileName || null,
    uploadedAt: finalMetadata.uploadedAt || finalDocument?.createdAt || null,
    reviewedAt: reviewMetadata.reviewedAt || null,
    reviewNote: reviewMetadata.reviewNote || null,
    reviewedBy: reviewMetadata.reviewedBy || null,
    sizeBytes: finalDocument?.sizeBytes ?? null,
    studioDocumentId: studioDocument?.id ?? null,
    studioFileName: studioMetadata.originalName || studioDocument?.fileName || null,
    studioUploadedAt: studioMetadata.uploadedAt || studioDocument?.createdAt || null,
    studioSizeBytes: studioDocument?.sizeBytes ?? null,
    clientDocumentId: clientDocument?.id ?? null,
    clientFileName: clientMetadata.originalName || clientDocument?.fileName || null,
    clientUploadedAt: clientMetadata.uploadedAt || clientDocument?.createdAt || null,
    clientSizeBytes: clientDocument?.sizeBytes ?? null,
    witnessDocumentId: witnessDocument?.id ?? null,
    witnessFileName: witnessMetadata.originalName || witnessDocument?.fileName || null,
    witnessUploadedAt: witnessMetadata.uploadedAt || witnessDocument?.createdAt || null,
    witnessSizeBytes: witnessDocument?.sizeBytes ?? null,
    finalDocumentId: finalDocument?.id ?? null,
    finalFileName: finalMetadata.originalName || finalDocument?.fileName || null,
    finalUploadedAt: finalMetadata.uploadedAt || finalDocument?.createdAt || null,
    currentBaseDocumentId: finalDocument?.id ?? clientDocument?.id ?? witnessDocument?.id ?? studioDocument?.id ?? null,
    canUpload: Boolean(studioDocument) && !finalDocument,
    canUploadClient: Boolean(studioDocument) && !clientDocument && !finalDocument,
    canUploadWitness: Boolean(studioDocument) && !witnessDocument && !finalDocument,
    canUploadFinal: Boolean(studioDocument) && !finalDocument,
    canUploadStudio: !studioDocument && !clientDocument && !witnessDocument && !finalDocument,
  };
};

const recordBlockedPublicSignature = async (contract: any, reason: string, ip: string | null) => {
  try {
    await recordActivityEvent(prisma, {
      type: 'CONTRACT_PUBLIC_SIGNATURE_BLOCKED',
      leadId: contract?.leadId ?? null,
      clientId: contract?.clientId ?? null,
      data: {
        contractId: contract?.id ?? null,
        quoteId: contract?.quoteId ?? null,
        status: contract?.status ?? null,
        signedAt: contract?.signedAt ?? null,
        reason,
        ip,
      },
    });
  } catch (error) {
    console.error('Error recording blocked public signature attempt:', error);
  }
};

const ensureClientForContractLead = async (tx: any, lead: any) => {
  const OR = [
    ...(lead.email ? [{ email: lead.email }] : []),
    ...(lead.phone ? [{ phone: lead.phone }] : []),
  ];
  const existing = OR.length ? await tx.client.findFirst({ where: { OR } } as any) : null;
  if (existing) {
    await tx.lead.update({ where: { id: lead.id }, data: { clientId: existing.id } } as any);
    return existing.id;
  }
  const client = await tx.client.create({
    data: {
      name: lead.name,
      email: lead.email ?? null,
      phone: lead.phone ?? null,
      notes: lead.message ?? null,
    } as any,
  });
  await tx.lead.update({ where: { id: lead.id }, data: { clientId: client.id } } as any);
  return client.id;
};

const formatMoney = (cents: number, currency: string) => {
  const safe = Number.isFinite(cents) ? cents : 0;
  if (currency === 'BRL') {
    return (safe / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  return `${currency} ${(safe / 100).toFixed(2)}`;
};

const PAYMENT_PIX_CASH = 'PIX à vista — 5% de desconto';
const PAYMENT_PIX_SPLIT = 'PIX parcelado — 50% + 50%';
const PAYMENT_CREDIT_CARD = 'Cartão de crédito — valor total na reserva';
const CONTRACTS_EMAIL = officialContacts.contractsEmail;
const PORTFOLIO_SESSION_CONTRACT_TYPE = 'PORTFOLIO_SESSION_CONTRACT';
const PORTFOLIO_SESSION_LEAD_SOURCE = 'portfolio_session_form';
const PORTFOLIO_SESSION_DEFAULT_INCLUDED_PHOTOS = 5;
const PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS = 3000;

const normalizeSearchText = (value: any) =>
  cleanString(value, 1200).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const normalizeContactEmail = (value: any) => cleanString(value, 180).toLowerCase();
const normalizeContactPhone = (value: any) => normalizePhone(cleanString(value, 40));
const normalizeCpf = (value: any) => normalizeBrazilianCpf(cleanString(value, 32));

const namesLookLikeSamePerson = (left: any, right: any) => {
  const a = normalizeSearchText(left);
  const b = normalizeSearchText(right);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
};

const cpfFromLeadData = (data: any) => {
  if (!data || typeof data !== 'object') return '';
  const direct = normalizeCpf(data?.contractFormResponse?.personalData?.cpf || data?.portfolioSessionFormResponse?.personalData?.cpf);
  if (direct) return direct;
  const contractForms = data.contractForms && typeof data.contractForms === 'object' ? Object.values(data.contractForms) : [];
  for (const form of contractForms) {
    const cpf = normalizeCpf((form as any)?.personalData?.cpf);
    if (cpf) return cpf;
  }
  return '';
};

const clientContactMatchReasons = (client: any, email: string, phoneDigits: string) => [
  email && normalizeContactEmail(client?.email) === email ? 'email' : null,
  phoneDigits && normalizeContactPhone(client?.phone) === phoneDigits ? 'whatsapp' : null,
].filter((value): value is string => Boolean(value));

const buildClientMatchConflict = (client: any, submittedName: string, matchedBy: string[], reason = 'contact_matched_but_name_or_cpf_differs') => ({
  existingClientId: client.id,
  reason,
  submittedName,
  matchedBy,
});

const createPublicContractFormClient = async (tx: any, payload: any, conflicts: any[] = []) => tx.client.create({
  data: {
    name: payload.personalData.fullName,
    email: payload.contactData.email || null,
    phone: payload.contactData.phone || payload.contactData.whatsapp || null,
    notes: conflicts.length
      ? 'Cliente criada a partir do Formulário 2 público. Contato semelhante encontrado em outro cadastro; revisar possível duplicidade.'
      : 'Cliente criada a partir do Formulário 2 público.',
  } as any,
});

const findPublicContractClientByCpf = async (tx: any, cpf: string) => {
  if (!cpf) return null;
  const matches = await tx.$queryRaw`
    SELECT DISTINCT c."id", c."name", c."email", c."phone", c."notes", c."archivedAt", c."createdAt", c."updatedAt"
    FROM "Client" c
    LEFT JOIN "Lead" l ON l."clientId" = c."id"
    WHERE regexp_replace(COALESCE(c."notes", ''), '\\D', '', 'g') LIKE ${`%${cpf}%`}
      OR regexp_replace(COALESCE(l."data" #>> '{contractFormResponse,personalData,cpf}', ''), '\\D', '', 'g') = ${cpf}
      OR regexp_replace(COALESCE(l."data" #>> '{portfolioSessionFormResponse,personalData,cpf}', ''), '\\D', '', 'g') = ${cpf}
      OR EXISTS (
        SELECT 1
        FROM jsonb_each(
          CASE
            WHEN jsonb_typeof(l."data"->'contractForms') = 'object' THEN l."data"->'contractForms'
            ELSE '{}'::jsonb
          END
        ) AS forms(key, value)
        WHERE regexp_replace(COALESCE(forms.value #>> '{personalData,cpf}', ''), '\\D', '', 'g') = ${cpf}
      )
    ORDER BY c."updatedAt" DESC
    LIMIT 5
  `;
  return Array.isArray(matches) ? matches[0] ?? null : null;
};

const resolvePublicContractFormClient = async (tx: any, payload: any) => {
  const submittedName = payload.personalData.fullName;
  const submittedCpf = normalizeCpf(payload.personalData.cpf);
  const email = normalizeContactEmail(payload.contactData.email);
  const phoneDigits = normalizeContactPhone(payload.contactData.phone || payload.contactData.whatsapp);

  const contactCandidates = (email || phoneDigits)
    ? await tx.client.findMany({
        where: {
          OR: [
            ...(email ? [{ email: { equals: payload.contactData.email, mode: 'insensitive' } }] : []),
            ...(phoneDigits.length >= 4 ? [{ phone: { contains: phoneDigits.slice(-4) } }] : []),
          ],
        },
        include: { leads: { orderBy: { createdAt: 'desc' }, take: 20 } },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      } as any)
    : [];

  const sameContactCandidates = contactCandidates
    .map((client: any) => ({ client, matchedBy: clientContactMatchReasons(client, email, phoneDigits) }))
    .filter((candidate: any) => candidate.matchedBy.length);

  if (submittedCpf) {
    const cpfMatchedClient = await findPublicContractClientByCpf(tx, submittedCpf);
    if (cpfMatchedClient) {
      return { client: cpfMatchedClient, matchStatus: 'matched_existing_by_cpf', conflicts: [] };
    }

    const cpfMatchedContact = sameContactCandidates.find(({ client }: any) =>
      (client.leads ?? []).some((lead: any) => cpfFromLeadData(lead.data) === submittedCpf)
    );
    if (cpfMatchedContact) {
      return { client: cpfMatchedContact.client, matchStatus: 'matched_existing_by_cpf', conflicts: [] };
    }

    const conflicts = sameContactCandidates
      .filter(({ client }: any) => !namesLookLikeSamePerson(client.name, submittedName))
      .map(({ client, matchedBy }: any) => buildClientMatchConflict(client, submittedName, matchedBy, 'contact_matched_but_cpf_did_not_match'));
    const client = await createPublicContractFormClient(tx, payload, conflicts);
    return { client, matchStatus: conflicts.length ? 'created_due_cpf_contact_conflict' : 'created_new_by_cpf', conflicts };
  }

  const matchingClient = sameContactCandidates.find(({ client }: any) => namesLookLikeSamePerson(client.name, submittedName));
  if (matchingClient) {
    return { client: matchingClient.client, matchStatus: 'matched_existing_by_contact_and_name', conflicts: [] };
  }

  const conflicts = sameContactCandidates.map(({ client, matchedBy }: any) => buildClientMatchConflict(client, submittedName, matchedBy));
  const client = await createPublicContractFormClient(tx, payload, conflicts);
  return { client, matchStatus: conflicts.length ? 'created_due_contact_name_conflict' : 'created_new', conflicts };
};

const resolvePortfolioSessionClient = async (tx: any, payload: any) => {
  const submittedName = payload.personalData.fullName;
  const submittedCpf = normalizeCpf(payload.personalData.cpf);
  const email = normalizeContactEmail(payload.contactData.email);
  const phoneDigits = normalizeContactPhone(payload.contactData.whatsapp);

  if (submittedCpf) {
    const cpfMatchedClient = await findPublicContractClientByCpf(tx, submittedCpf);
    if (cpfMatchedClient) {
      return { client: cpfMatchedClient, matchStatus: 'matched_existing_by_cpf', conflicts: [] };
    }
  }

  const OR = [
    ...(email ? [{ email: payload.contactData.email }] : []),
    ...(phoneDigits.length >= 4 ? [{ phone: { contains: phoneDigits.slice(-4) } }] : []),
  ];
  const candidates = OR.length
    ? await tx.client.findMany({
        where: { OR },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      } as any)
    : [];

  const matchingClient = candidates.find((client: any) => {
    const clientEmail = normalizeContactEmail(client.email);
    const clientPhone = normalizeContactPhone(client.phone);
    const sameContact = (email && clientEmail === email) || (phoneDigits && clientPhone === phoneDigits);
    return sameContact && namesLookLikeSamePerson(client.name, submittedName);
  });
  if (matchingClient) {
    return { client: matchingClient, matchStatus: 'matched_existing', conflicts: [] };
  }

  const conflicts = candidates
    .filter((client: any) => {
      const clientEmail = normalizeContactEmail(client.email);
      const clientPhone = normalizeContactPhone(client.phone);
      return (email && clientEmail === email) || (phoneDigits && clientPhone === phoneDigits);
    })
    .map((client: any) => ({
      clientId: client.id,
      matchedBy: [
        email && normalizeContactEmail(client.email) === email ? 'email' : null,
        phoneDigits && normalizeContactPhone(client.phone) === phoneDigits ? 'whatsapp' : null,
      ].filter(Boolean),
    }));

  const client = await tx.client.create({
    data: {
      name: submittedName,
      email: payload.contactData.email || null,
      phone: payload.contactData.whatsapp || null,
      notes: conflicts.length
        ? 'Cliente/modelo criada a partir do formulário de Ensaio de Portfólio. Contato semelhante encontrado em outro cadastro; revisar possível duplicidade.'
        : 'Cliente/modelo criada a partir do formulário de Ensaio de Portfólio.',
    } as any,
  });

  return { client, matchStatus: conflicts.length ? 'created_due_contact_conflict' : 'created_new', conflicts };
};

const normalizePaymentMethod = (method: any) => {
  const normalized = normalizeSearchText(method);
  if (!normalized) return '';
  if (normalized.includes('vista')) return PAYMENT_PIX_CASH;
  if (normalized.includes('parcelado') || normalized.includes('50') || normalized.includes('dividido')) return PAYMENT_PIX_SPLIT;
  if (normalized.includes('cartao') || normalized.includes('credito')) return PAYMENT_CREDIT_CARD;
  return '';
};

const paymentConditionText = (method: any) => {
  const normalized = normalizePaymentMethod(method);
  if (normalized === PAYMENT_PIX_CASH) return 'O pagamento via Pix à vista possui 5% de desconto e é realizado integralmente no ato da reserva.';
  if (normalized === PAYMENT_PIX_SPLIT) return 'O pagamento é dividido em 50% de reserva/sinal na assinatura do contrato e 50% restantes até 24h antes do ensaio.';
  if (normalized === PAYMENT_CREDIT_CARD) return 'O pagamento no cartão de crédito é realizado no valor total do serviço no ato da reserva.';
  return '';
};

const parseMoneyCents = (value: any) => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const text = cleanString(value, 80);
  if (!text) return 0;
  const normalized = text
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
};

const inferPaymentMethod = (paymentData: any, serviceData: any = {}) => {
  const method = paymentData?.method || serviceData?.paymentMethod || '';
  const explicitMethod = normalizePaymentMethod(method);
  if (explicitMethod) return explicitMethod;
  const methodText = normalizeSearchText(method);

  const haystack = normalizeSearchText([
    method,
    paymentData?.conditions,
    serviceData?.paymentConditions,
    serviceData?.conditions,
  ].filter(Boolean).join(' '));
  const discountCents = parseMoneyCents(paymentData?.discountValue || serviceData?.discountValue);
  const reservationCents = parseMoneyCents(paymentData?.reservationValue || serviceData?.reservationValue);
  const remainingCents = parseMoneyCents(paymentData?.remainingValue || serviceData?.remainingValue);

  if (methodText.includes('cartao') || methodText.includes('credito')) return PAYMENT_CREDIT_CARD;
  if (methodText.includes('pix') && remainingCents > 0) return PAYMENT_PIX_SPLIT;
  if (haystack.includes('vista') || discountCents > 0) return PAYMENT_PIX_CASH;
  if (haystack.includes('parcelado') || haystack.includes('50') || haystack.includes('dividido')) return PAYMENT_PIX_SPLIT;
  if (haystack.includes('cartao') || haystack.includes('credito')) return PAYMENT_CREDIT_CARD;
  if (remainingCents > 0 || (reservationCents > 0 && haystack.includes('pix'))) return PAYMENT_PIX_SPLIT;

  return '';
};

const buildPaymentPlan = (originalCents: number, method: any, currency = 'BRL') => {
  const normalized = normalizePaymentMethod(method);
  const safeOriginalCents = Math.max(0, Math.round(Number(originalCents || 0)));
  if (!normalized) {
    return {
      method: '',
      originalCents: safeOriginalCents,
      discountCents: 0,
      finalCents: safeOriginalCents,
      reservationCents: 0,
      remainingCents: 0,
      originalValue: formatMoney(safeOriginalCents, currency),
      discountPercent: '',
      discountValue: '',
      totalValue: formatMoney(safeOriginalCents, currency),
      reservationValue: '',
      remainingValue: '',
      conditions: '',
    };
  }
  const discountCents = normalized === PAYMENT_PIX_CASH ? Math.round(safeOriginalCents * 0.05) : 0;
  const finalCents = Math.max(0, safeOriginalCents - discountCents);
  const reservationCents = normalized === PAYMENT_PIX_SPLIT ? Math.round(finalCents / 2) : finalCents;
  const remainingCents = normalized === PAYMENT_PIX_SPLIT ? Math.max(0, finalCents - reservationCents) : 0;
  return {
    method: normalized,
    originalCents: safeOriginalCents,
    discountCents,
    finalCents,
    reservationCents,
    remainingCents,
    originalValue: formatMoney(safeOriginalCents, currency),
    discountPercent: discountCents ? '5%' : '',
    discountValue: discountCents ? formatMoney(discountCents, currency) : '',
    totalValue: formatMoney(finalCents, currency),
    reservationValue: formatMoney(reservationCents, currency),
    remainingValue: formatMoney(remainingCents, currency),
    conditions: paymentConditionText(normalized),
  };
};

const paymentLegalText = (method: any) => {
  const normalized = normalizePaymentMethod(method);
  if (normalized === PAYMENT_PIX_CASH) {
    return 'O pagamento será realizado via Pix à vista, com 5% de desconto sobre o valor original do pacote, no ato da reserva.';
  }
  if (normalized === PAYMENT_PIX_SPLIT) {
    return 'O pagamento será dividido em 50% no ato da assinatura do contrato/reserva e 50% até 24h antes do ensaio.';
  }
  if (normalized === PAYMENT_CREDIT_CARD) {
    return 'O pagamento será realizado no cartão de crédito, no valor total do serviço, no ato da reserva.';
  }
  return 'A forma de pagamento será aquela expressamente aprovada entre as partes e registrada no formulário contratual.';
};

const isStudioContractService = (values: any[]) => {
  const text = normalizeSearchText(values.filter(Boolean).join(' '));
  const externalTerms = ['street', 'externo', 'externa', 'ar livre'];
  if (externalTerms.some((term) => text.includes(normalizeSearchText(term)))) return false;
  return ['studio', 'estudio', 'estúdio', 'goma', 'anhangabau', 'anhangabaú'].some((term) => text.includes(normalizeSearchText(term)));
};

const hasAffirmativeConsent = (value: any) => {
  const text = normalizeSearchText(value);
  return text === 'sim' || text.startsWith('sim ') || text.includes('autorizo') || text.includes('autorizado');
};

const isAffirmativeAnswer = (value: any) => {
  const text = normalizeSearchText(value);
  return text === 'sim' || text.startsWith('sim ');
};

const isGenericStudioText = (value: any) => {
  const text = normalizeSearchText(value);
  return text === 'studio' || text === 'estudio';
};

const STUDIO_TO_CONFIRM_LABEL = 'Estúdio fotográfico a ser confirmado/informado após confirmação da agenda';

const escapeHtml = (value: any) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const cleanText = (value: any, fallback = 'A definir') => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  return text || fallback;
};

const isPlaceholderContractValue = (value: any) => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (!text) return false;
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const digits = text.replace(/\D/g, '');
  return (
    /(^|\s)example\.com\b/i.test(text) ||
    /^testemunha da (cliente|mayra)$/i.test(normalized) ||
    (digits.length >= 5 && /^0+$/.test(digits))
  );
};

const cleanRealText = (value: any, fallback = 'A definir') => {
  const text = cleanText(value, '');
  return text && !isPlaceholderContractValue(text) ? text : fallback;
};

const contractAcceptanceTexts = {
  budgetConsent: {
    packageAware: 'A CONTRATANTE declara estar ciente do pacote contratado aprovado para este contrato.',
    photosAware: 'A CONTRATANTE confirma estar ciente da quantidade de fotos inclusas no pacote contratado.',
    reserveAware: 'A CONTRATANTE confirma estar ciente da condição de pagamento escolhida, incluindo valor pago no ato da reserva e eventual valor restante.',
    dateConfirmationAware: 'A CONTRATANTE confirma estar ciente de que a data somente será oficialmente confirmada após contrato assinado e pagamento confirmado.',
  },
  agendaDeliveryConsent: {
    temporaryReservationAware: 'A CONTRATANTE declara estar ciente de que a data escolhida ficará apenas pré-reservada até a assinatura do contrato e confirmação do pagamento.',
    dateReleaseAware: 'A CONTRATANTE declara estar ciente de que a data poderá ser liberada caso o contrato e/ou pagamento não sejam concluídos dentro do prazo informado.',
    selectionGalleryAware: 'A CONTRATANTE declara estar ciente de que a seleção das fotos será feita em galeria de escolha.',
    deliveryDeadlineAware: 'A CONTRATANTE confirma estar ciente de que o prazo de entrega é de até 5 dias úteis após a seleção das fotos.',
    onlineDeliveryAware: 'A CONTRATANTE declara estar ciente de que as fotos finais serão entregues em galeria online/link privado.',
  },
  finalConsent: {
    truthfulData: 'A CONTRATANTE confirma que os dados informados no formulário são verdadeiros.',
    contractUse: 'A CONTRATANTE autoriza o uso dos dados informados para elaboração do contrato de prestação de serviços fotográficos.',
    dataProcessing: 'A CONTRATANTE autoriza o tratamento dos dados pessoais para fins contratuais.',
    contractGenerationAware: 'A CONTRATANTE declara estar ciente de que o contrato será gerado com base nas informações preenchidas neste formulário.',
    adminApprovalAware: 'A CONTRATANTE declara estar ciente de que o contrato será enviado para revisão/assinatura somente após aprovação da fotógrafa.',
    privacyPolicy: 'A CONTRATANTE declara que leu e aceitou a Política de Privacidade.',
  },
} as const;

const getMarkedContractAcceptances = (source: any) =>
  Object.entries(contractAcceptanceTexts).flatMap(([group, items]) =>
    Object.entries(items).flatMap(([key, text]) =>
      source?.[group]?.[key] ? [{ group, key, text }] : [],
    ),
  );

const getMissingContractAcceptanceLabels = (source: any) =>
  Object.entries(contractAcceptanceTexts).flatMap(([group, items]) =>
    Object.entries(items).flatMap(([key, text]) =>
      source?.[group]?.[key] ? [] : [text.replace(/^A CONTRATANTE\s+(declara|confirma|autoriza)\s+/i, '').replace(/\.$/, '')],
    ),
  );

const requestIpFrom = (req: express.Request) => {
  const forwarded = req.get('x-forwarded-for')?.split(',')[0]?.trim();
  return cleanText(forwarded || req.ip || req.socket.remoteAddress, '');
};

const buildAcceptanceLog = (req: express.Request, payload: any, acceptedAt: string) => ({
  version: 'contract-form-acceptances-v1',
  acceptedAt,
  clientName: cleanText(payload.personalData?.fullName, ''),
  clientEmail: cleanText(payload.contactData?.email, ''),
  ip: requestIpFrom(req),
  userAgent: cleanString(req.get('user-agent'), 240),
  items: getMarkedContractAcceptances(payload),
});

const sanitizedRouteError = (error: any, context: Record<string, any> = {}) => ({
  ...context,
  statusCode: Number(error?.statusCode || error?.status || 500),
  code: typeof error?.code === 'string' ? error.code : undefined,
  name: typeof error?.name === 'string' ? error.name : undefined,
});

const formatDatePt = (value: any) => {
  const text = cleanText(value, '');
  if (!text) return 'A definir';
  const date = new Date(`${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleDateString('pt-BR');
};

const formatDateTimePt = (value: any) => {
  const text = cleanText(value, '');
  if (!text) return 'Não registrado';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

const fullAddressFrom = (address: any) =>
  [
    address?.street,
    address?.number,
    address?.complement,
    address?.neighborhood,
    address?.city,
    address?.state,
    address?.zipCode ? `CEP ${address.zipCode}` : '',
  ].filter(Boolean).join(', ');

const getContractFormResponse = (leadData: any, quoteId: number) => {
  const byQuote = leadData?.contractForms?.[String(quoteId)];
  return byQuote || leadData?.contractFormResponse || null;
};

const getContractFormStatus = (contract: any) => {
  const response = getContractFormResponse(contract?.quote?.lead?.data ?? {}, contract?.quoteId);
  if (contract?.status === 'SENT') return 'approved';
  if (response?.status === 'waiting_admin_review') return 'waiting_admin_review';
  if (response?.status === 'contract_generated') return 'contract_generated';
  if (response?.status === 'opened') return 'opened';
  if (response?.submittedAt) return 'filled';
  if (contract) return 'sent';
  return 'not_started';
};

const extractPhotosIncluded = (quote: any, selectedPackage: any, mainItem: any) => {
  if (selectedPackage?.photosIncluded) return String(selectedPackage.photosIncluded);
  const text = [quote?.notes, mainItem?.name, mainItem?.description].filter(Boolean).join(' ');
  const match = text.match(/(\d{1,3})\s*fotos?/i);
  return match?.[1] ?? '';
};

const inferServiceType = (quote: any, selectedPackage: any) => {
  const leadService = quote?.lead?.data?.service;
  if (leadService?.serviceType) return String(leadService.serviceType);
  if (selectedPackage?.category) return String(selectedPackage.category);
  return 'Ensaio';
};

const buildPackageSnapshot = (sourcePackage: any, quote: any, mainItem: any) => {
  const currency = quote?.currency || 'BRL';
  const totalCents = Number(quote?.totalCents || 0);
  const packageId = sourcePackage?.packageId ?? sourcePackage?.packageKey ?? sourcePackage?.id ?? quote?.lead?.data?.selectedPackageId ?? quote?.lead?.data?.recommendedPackageId ?? null;
  const packageName = sourcePackage?.packageName ?? sourcePackage?.name ?? mainItem?.name ?? `Orçamento #${quote?.id}`;
  const priceCents = Number(sourcePackage?.priceCents ?? (sourcePackage?.price ? Number(sourcePackage.price) * 100 : totalCents));
  const price = Number(sourcePackage?.price ?? (priceCents ? priceCents / 100 : totalCents ? totalCents / 100 : 0));
  const photosIncluded = sourcePackage?.photosIncluded ?? extractPhotosIncluded(quote, sourcePackage, mainItem);
  const includedItems = sourcePackage?.includedItems ?? sourcePackage?.includes ?? (mainItem ? [mainItem.name] : []);
  const conditions = sourcePackage?.conditions ?? [
    'Reserva/sinal: 50% no ato da assinatura do contrato',
    'Valor restante: 50% até 24h antes do ensaio',
    'Pagamento: Pix, transferência ou cartão',
    'Entrega: até 5 dias úteis após seleção',
    'Fotos entregues em alta qualidade via galeria online/link',
  ];
  const extras = sourcePackage?.extras ?? [];

  return {
    packageId,
    id: packageId,
    packageName,
    name: packageName,
    price,
    priceCents: priceCents || (price ? Math.round(price * 100) : totalCents),
    currency,
    photosIncluded,
    duration: sourcePackage?.duration ?? '',
    category: sourcePackage?.category ?? '',
    description: sourcePackage?.description ?? mainItem?.description ?? '',
    installments: sourcePackage?.installments ?? null,
    includedItems,
    conditions,
    extras,
  };
};

const buildApprovedQuoteSummary = (quote: any) => {
  const selectedItems = (quote?.items ?? []).filter((item: any) => item.isSelected !== false);
  const mainItem = selectedItems[0] ?? null;
  const leadData = quote?.lead?.data ?? {};
  const response = getContractFormResponse(leadData, quote?.id);
  const responseService = response?.serviceConfirmation ?? {};
  const selectedPackage =
    quote?.selectedPackageSnapshot ??
    response?.packageSnapshot ??
    leadData?.selectedPackageSnapshot ??
    leadData?.recommendedPackageSnapshot ??
    null;
  const packageSnapshot = buildPackageSnapshot(selectedPackage, quote, mainItem);
  const currency = quote?.currency || 'BRL';
  const totalCents = Number(quote?.totalCents || 0);
  const leadService = leadData?.service ?? {};
  const paymentMethod = inferPaymentMethod(response?.paymentData ?? {}, response?.serviceConfirmation ?? {});
  const plan = buildPaymentPlan(totalCents, paymentMethod, currency);

  return {
    selectedPackageId: packageSnapshot.packageId ?? `quote-${quote?.id ?? 'approved'}`,
    serviceType: inferServiceType(quote, selectedPackage),
    packageName: packageSnapshot.packageName,
    photosIncluded: packageSnapshot.photosIncluded ? String(packageSnapshot.photosIncluded) : '',
    originalValue: totalCents ? plan.originalValue : '',
    approvedValue: totalCents ? plan.totalValue : '',
    discountPercent: plan.discountPercent,
    discountValue: plan.discountValue,
    paymentMethod: plan.method,
    reservationValue: totalCents ? plan.reservationValue : '',
    remainingValue: totalCents ? plan.remainingValue : '',
    paymentConditions: plan.conditions,
    packageSnapshot,
    desiredDate: leadService.desiredDate || '',
    desiredPeriod: '',
    desiredTime: '',
    location: leadService.location || '',
    locationAddress: '',
    peopleCount: leadService.peopleCount || '',
    photographedNames: quote?.client?.name || quote?.lead?.name || '',
  };
};

const mergeContractPayloadWithApprovedQuote = (payload: any, quote: any) => {
  const approved = buildApprovedQuoteSummary(quote);
  const method = inferPaymentMethod(payload.paymentData ?? {}, payload.serviceConfirmation ?? {}) || approved.paymentMethod;
  const originalCents = Number(quote?.totalCents || parseMoneyCents(approved.originalValue || approved.approvedValue));
  const plan = buildPaymentPlan(originalCents, method, quote?.currency || 'BRL');
  return {
    ...payload,
    packageSnapshot: approved.packageSnapshot,
    serviceConfirmation: {
      ...payload.serviceConfirmation,
      selectedPackageId: approved.selectedPackageId,
      serviceType: payload.serviceConfirmation.serviceType || approved.serviceType,
      packageName: approved.packageName,
      photosIncluded: approved.photosIncluded,
      originalValue: plan.originalValue,
      approvedValue: plan.totalValue,
      discountPercent: plan.discountPercent,
      discountValue: plan.discountValue,
      paymentMethod: plan.method,
      reservationValue: plan.reservationValue,
      remainingValue: plan.remainingValue,
      packageSnapshot: approved.packageSnapshot,
    },
    paymentData: {
      ...payload.paymentData,
      method: plan.method,
      originalValue: plan.originalValue,
      totalValue: plan.totalValue,
      discountPercent: plan.discountPercent,
      discountValue: plan.discountValue,
      reservationValue: plan.reservationValue,
      remainingValue: plan.remainingValue,
      conditions: plan.conditions,
    },
  };
};

const cleanNestedContractMap = (source: any, spec: Record<string, number>) => {
  const result: Record<string, string> = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return result;
  for (const [key, max] of Object.entries(spec)) {
    const value = cleanString(source[key], max);
    if (value) result[key] = value;
  }
  return result;
};

const cleanContractFormPayload = (body: any) => {
  const personalData = cleanNestedContractMap(body?.personalData, {
    fullName: 140,
    cpf: 32,
    rg: 32,
    birthDate: 24,
    civilStatus: 80,
    profession: 120,
    nationality: 80,
  });
  const contactData = cleanNestedContractMap(body?.contactData, {
    phone: 40,
    alternatePhone: 40,
    email: 180,
    instagram: 80,
  });
  const addressData = cleanNestedContractMap(body?.addressData, {
    zipCode: 16,
    street: 160,
    number: 32,
    complement: 100,
    neighborhood: 120,
    city: 120,
    state: 2,
  });
  const serviceConfirmation = cleanNestedContractMap(body?.serviceConfirmation, {
    serviceType: 100,
    selectedPackageId: 120,
    packageName: 160,
    photosIncluded: 40,
    originalValue: 80,
    approvedValue: 80,
    discountPercent: 20,
    discountValue: 80,
    paymentMethod: 120,
    reservationValue: 80,
    remainingValue: 80,
    extraPhotos: 20,
    extraHours: 20,
    desiredDate: 40,
    desiredPeriod: 120,
    desiredTime: 40,
    location: 180,
    locationAddress: 240,
    peopleCount: 20,
    photographedNames: 600,
    objective: 600,
    observations: 1200,
  });
  const paymentData = cleanNestedContractMap(body?.paymentData, {
    method: 120,
    originalValue: 80,
    totalValue: 80,
    discountPercent: 20,
    discountValue: 80,
    reservationValue: 80,
    reservationDueDate: 40,
    remainingValue: 80,
    remainingDueDate: 40,
    conditions: 1200,
  });
  const imageUseConsent = cleanNestedContractMap(body?.imageUseConsent, {
    authorization: 40,
    instagramTag: 40,
    tagInstagram: 80,
  });
  const minorData = cleanNestedContractMap(body?.minorData, {
    hasMinors: 20,
    minorName: 160,
    minorBirthDate: 40,
    minorRg: 32,
    legalGuardianName: 160,
    legalGuardianCpf: 32,
    legalGuardianRg: 32,
    legalGuardianPhone: 40,
    legalGuardianEmail: 180,
    relationship: 80,
    minorImageAuthorization: 40,
    guardianAttendanceAware: 80,
  });
  const witnessData = cleanNestedContractMap(body?.witnessData, {
    fullName: 140,
    cpf: 32,
    email: 180,
    phone: 40,
  });
  const booleanMap = (source: any, keys: string[]) =>
    keys.reduce<Record<string, boolean>>((acc, key) => {
      acc[key] = Boolean(source?.[key]);
      return acc;
    }, {});
  const budgetConsent = booleanMap(body?.budgetConsent, [
    'packageAware',
    'photosAware',
    'reserveAware',
    'dateConfirmationAware',
  ]);
  const agendaDeliveryConsent = booleanMap(body?.agendaDeliveryConsent, [
    'temporaryReservationAware',
    'dateReleaseAware',
    'selectionGalleryAware',
    'deliveryDeadlineAware',
    'onlineDeliveryAware',
  ]);
  const finalConsent = booleanMap(body?.finalConsent ?? body?.consentData, [
    'truthfulData',
    'contractUse',
    'dataProcessing',
    'contractGenerationAware',
    'adminApprovalAware',
    'privacyPolicy',
  ]);
  const consentData = {
    truthfulData: finalConsent.truthfulData,
    contractUse: finalConsent.contractUse,
    dataProcessing: finalConsent.dataProcessing,
    paymentReserve: Boolean(body?.consentData?.paymentReserve) || budgetConsent.reserveAware,
    imageUse: imageUseConsent.authorization === 'Sim',
  };
  const clientNotes = cleanString(body?.clientNotes, 1200);

  return { personalData, contactData, addressData, serviceConfirmation, paymentData, imageUseConsent, minorData, witnessData, budgetConsent, agendaDeliveryConsent, finalConsent, consentData, clientNotes };
};

const cleanPortfolioSessionPayload = (body: any): any => {
  const personalData = cleanNestedContractMap(body?.personalData ?? body, {
    fullName: 140,
    cpf: 32,
    rg: 32,
    birthDate: 24,
    nationality: 80,
    maritalStatus: 80,
    profession: 120,
  });
  const addressData = cleanNestedContractMap(body?.addressData ?? body, {
    zipCode: 16,
    street: 160,
    number: 32,
    complement: 100,
    neighborhood: 120,
    city: 120,
    state: 2,
    fullAddress: 280,
  });
  const contactData = cleanNestedContractMap(body?.contactData ?? body, {
    whatsapp: 40,
    phone: 40,
    email: 180,
    instagram: 80,
  });
  const serviceData = cleanNestedContractMap(body?.serviceData ?? body, {
    serviceType: 120,
    availability: 240,
    desiredDate: 80,
    desiredTime: 80,
    location: 220,
    local: 220,
    promotionNote: 240,
    observations: 1200,
  });
  const witnessData = cleanNestedContractMap(body?.witnessData ?? body, {
    fullName: 140,
    name: 140,
    cpf: 32,
    email: 180,
    whatsapp: 40,
    phone: 40,
  });
  const consents = {
    truthfulData: Boolean(body?.consents?.truthfulData ?? body?.truthfulData),
    imageUseAuthorization: Boolean(body?.consents?.imageUseAuthorization ?? body?.imageUseAuthorization),
    noCacheAware: Boolean(body?.consents?.noCacheAware ?? body?.noCacheAware),
    portfolioSessionAware: Boolean(body?.consents?.portfolioSessionAware ?? body?.portfolioSessionAware),
    includedPhotosAware: Boolean(body?.consents?.includedPhotosAware ?? body?.includedPhotosAware),
    extrasAware: Boolean(body?.consents?.extrasAware ?? body?.extrasAware),
    dataTreatmentAccepted: Boolean(body?.consents?.dataTreatmentAccepted ?? body?.dataTreatmentAccepted),
	    privateGalleryAware: Boolean(body?.consents?.privateGalleryAware ?? body?.privateGalleryAware),
	    noPreviewDownloadAware: Boolean(body?.consents?.noPreviewDownloadAware ?? body?.noPreviewDownloadAware),
	    privacyAccepted: Boolean(body?.consents?.privacyAccepted ?? body?.privacyAccepted),
	    contractReviewAware: Boolean(body?.consents?.contractReviewAware ?? body?.contractReviewAware),
	    portfolioSessionTermsAccepted: Boolean(body?.consents?.portfolioSessionTermsAccepted ?? body?.portfolioSessionTermsAccepted),
	  };
  const includedPhotosCount = PORTFOLIO_SESSION_DEFAULT_INCLUDED_PHOTOS;
  const extraPhotoPriceCents = PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS;
  return {
    personalData,
    addressData,
    contactData: {
      ...contactData,
      whatsapp: contactData.whatsapp || contactData.phone || '',
    },
    serviceData: {
      ...serviceData,
      location: serviceData.location || serviceData.local || '',
      desiredDate: serviceData.desiredDate || serviceData.availability || '',
    },
    witnessData: {
      ...witnessData,
      fullName: witnessData.fullName || witnessData.name || '',
      whatsapp: witnessData.whatsapp || witnessData.phone || '',
    },
    consents,
    includedPhotosCount,
    extraPhotoPriceCents,
    submittedAt: new Date().toISOString(),
  };
};

const portfolioSessionConsentTexts = {
  truthfulData: 'Confirmo que os dados informados são verdadeiros.',
  privacyAccepted: 'Aceito a Política de Privacidade.',
  dataTreatmentAccepted: 'Autorizo o tratamento dos meus dados para elaboração e execução do contrato.',
  portfolioSessionAware: 'Estou ciente de que este é um Ensaio de Portfólio.',
  noCacheAware: 'Estou ciente de que não há cachê ou remuneração financeira.',
  includedPhotosAware: 'Estou ciente de que receberei a quantidade de fotos editadas prevista no contrato.',
  extrasAware: 'Estou ciente de que fotos extras são opcionais e cobradas à parte.',
  imageUseAuthorization: 'Autorizo o uso de imagem conforme as condições do contrato.',
  privateGalleryAware: 'Estou ciente de que a seleção será feita por galeria privada.',
  noPreviewDownloadAware: 'Estou ciente de que previews/provas da galeria não podem ser baixados, editados, printados ou publicados sem autorização.',
  contractReviewAware: 'Estou ciente de que o contrato será revisado pela Mayra antes da assinatura.',
  portfolioSessionTermsAccepted: 'Aceito as condições do Ensaio de Portfólio.',
} as const;

const portfolioSessionRequiredConsents: Array<[keyof typeof portfolioSessionConsentTexts, string]> = [
  ['truthfulData', 'confirmação de dados verdadeiros'],
  ['privacyAccepted', 'aceite da Política de Privacidade'],
  ['dataTreatmentAccepted', 'autorização de tratamento dos dados'],
  ['portfolioSessionAware', 'ciência de que é um Ensaio de Portfólio'],
  ['noCacheAware', 'ciência de que não há cachê ou remuneração financeira'],
  ['includedPhotosAware', 'ciência da quantidade de fotos inclusas'],
  ['extrasAware', 'ciência de que fotos extras são opcionais e cobradas à parte'],
  ['imageUseAuthorization', 'autorização de uso de imagem'],
  ['privateGalleryAware', 'ciência da galeria privada'],
  ['noPreviewDownloadAware', 'ciência sobre previews/provas'],
  ['contractReviewAware', 'ciência de revisão pela Mayra antes da assinatura'],
  ['portfolioSessionTermsAccepted', 'aceite das condições do Ensaio de Portfólio'],
];

const acceptedPortfolioSessionConsentItems = (consents: Record<string, boolean>) =>
  portfolioSessionRequiredConsents
    .filter(([key]) => consents[key])
    .map(([key]) => ({ key, text: portfolioSessionConsentTexts[key] }));

const getPortfolioSessionMissingFields = (payload: ReturnType<typeof cleanPortfolioSessionPayload>) => {
  const missing: string[] = [];
  if (!payload.personalData.fullName) missing.push('nome completo da modelo');
  if (!payload.personalData.cpf) missing.push('CPF');
  if (!payload.personalData.rg) missing.push('RG');
  if (!payload.personalData.birthDate) missing.push('data de nascimento');
  if (!payload.personalData.nationality) missing.push('nacionalidade');
  if (!payload.personalData.maritalStatus) missing.push('estado civil');
  if (!payload.personalData.profession) missing.push('profissão');
  if (!payload.contactData.whatsapp) missing.push('WhatsApp');
  if (!payload.contactData.email) missing.push('e-mail');
  if (!payload.contactData.instagram) missing.push('Instagram');
  if (!fullAddressFrom(payload.addressData) && !payload.addressData.fullAddress) missing.push('endereço');
  if (!payload.serviceData.serviceType) missing.push('tipo de ensaio');
  if (!payload.serviceData.desiredDate && !payload.serviceData.availability) missing.push('disponibilidade de data');
  if (!payload.serviceData.desiredTime) missing.push('horário desejado');
  if (!payload.serviceData.location) missing.push('local combinado');
  if (!payload.witnessData.fullName) missing.push('nome completo da testemunha');
  if (!payload.witnessData.cpf) missing.push('CPF da testemunha');
  if (!payload.witnessData.email) missing.push('e-mail da testemunha');
  if (!payload.witnessData.whatsapp) missing.push('WhatsApp da testemunha');
  for (const [key, label] of portfolioSessionRequiredConsents) {
    if (!payload.consents[key]) missing.push(label);
  }
  return missing;
};

const cleanSignatureSignerOverrides = (body: any) => {
  const source = body?.signers && typeof body.signers === 'object' && !Array.isArray(body.signers) ? body.signers : {};
  const signer = (key: string) => cleanNestedContractMap(source[key], {
    name: 140,
    email: 180,
    phone: 40,
    cpf: 32,
  });
  return {
    client: signer('client'),
    mayra: signer('mayra'),
    clientWitness: signer('clientWitness'),
    mayraWitness: signer('mayraWitness'),
  };
};

const firstSignerString = (...values: any[]) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || '';

const resolveMayraWitness = (override: any = {}) => ({
  name: cleanRealText(firstSignerString(override.name, override.fullName, process.env.ZAPSIGN_MAYRA_WITNESS_NAME, process.env.MAYRA_WITNESS_NAME), ''),
  email: cleanRealText(firstSignerString(override.email, process.env.ZAPSIGN_MAYRA_WITNESS_EMAIL, process.env.MAYRA_WITNESS_EMAIL), ''),
  cpf: cleanRealText(firstSignerString(override.cpf, process.env.ZAPSIGN_MAYRA_WITNESS_CPF, process.env.MAYRA_WITNESS_CPF), ''),
  whatsapp: cleanRealText(firstSignerString(override.whatsapp, override.phone, process.env.ZAPSIGN_MAYRA_WITNESS_WHATSAPP, process.env.MAYRA_WITNESS_WHATSAPP), ''),
});

const getMayraWitnessMissingFields = (signers: ReturnType<typeof cleanSignatureSignerOverrides>) => {
  const witness = resolveMayraWitness(signers.mayraWitness ?? {});
  const missing: string[] = [];
  if (!witness.name) missing.push('nome');
  if (!witness.email) missing.push('e-mail');
  if (!witness.cpf) missing.push('CPF');
  return missing;
};

const getPortfolioWitnessMissingFields = (quote: any, signers: Partial<ReturnType<typeof cleanSignatureSignerOverrides>> = {}) => {
  const response = portfolioSessionDataFromQuote(quote);
  const modelWitness = response?.witnessData ?? {};
  const photographerWitness = resolveMayraWitness(signers.mayraWitness ?? response?.mayraWitness ?? response?.signers?.mayraWitness ?? {});
  const missing: string[] = [];
  if (!cleanRealText(modelWitness.fullName || modelWitness.name, '')) missing.push('testemunha da modelo: nome');
  if (!cleanRealText(modelWitness.cpf, '')) missing.push('testemunha da modelo: CPF');
  if (!cleanRealText(modelWitness.email, '')) missing.push('testemunha da modelo: e-mail');
  if (!photographerWitness.name) missing.push('testemunha da fotógrafa: nome');
  if (!photographerWitness.cpf) missing.push('testemunha da fotógrafa: CPF');
  if (!photographerWitness.email) missing.push('testemunha da fotógrafa: e-mail');
  return missing;
};

const getContractFormMissingFields = (payload: any) => {
  const missing: string[] = [];
  if (!payload.personalData.fullName) missing.push('nome completo');
  if (!payload.personalData.cpf) missing.push('CPF');
  if (!payload.personalData.rg) missing.push('RG');
  if (!payload.personalData.birthDate) missing.push('data de nascimento');
  if (!payload.personalData.civilStatus) missing.push('estado civil');
  if (!payload.personalData.profession) missing.push('profissão');
  if (!payload.personalData.nationality) missing.push('nacionalidade');
  if (!payload.contactData.phone) missing.push('telefone/WhatsApp');
  if (!payload.contactData.email) missing.push('e-mail');
  if (!payload.addressData.zipCode) missing.push('CEP');
  if (!payload.addressData.street) missing.push('rua');
  if (!payload.addressData.number) missing.push('número');
  if (!payload.addressData.neighborhood) missing.push('bairro');
  if (!payload.addressData.city) missing.push('cidade');
  if (!payload.addressData.state) missing.push('estado');
  if (!payload.serviceConfirmation.packageName) missing.push('pacote aprovado');
  if (!payload.serviceConfirmation.photosIncluded) missing.push('fotos inclusas');
  if (!payload.serviceConfirmation.approvedValue) missing.push('valor aprovado');
  if (!payload.serviceConfirmation.paymentMethod) missing.push('forma de pagamento');
  if (!payload.serviceConfirmation.reservationValue) missing.push('valor da reserva');
  if (!payload.serviceConfirmation.remainingValue) missing.push('valor restante');
  if (!payload.serviceConfirmation.location) missing.push('local do ensaio');
  if (!payload.serviceConfirmation.peopleCount) missing.push('quantidade de pessoas fotografadas');
  if (!payload.serviceConfirmation.photographedNames) missing.push('nomes das pessoas fotografadas');
  if (!payload.serviceConfirmation.objective) missing.push('objetivo do ensaio');
  if (!payload.serviceConfirmation.observations) missing.push('observações importantes');
  if (!payload.paymentData.method) missing.push('forma de pagamento escolhida');
  if (!payload.paymentData.totalValue) missing.push('valor total do serviço');
  if (!payload.paymentData.reservationValue) missing.push('valor da reserva/sinal');
  if (!payload.paymentData.remainingValue) missing.push('valor restante de pagamento');
  if (!payload.paymentData.conditions) missing.push('condições acordadas');
  if (!payload.imageUseConsent.authorization) missing.push('autorização de uso de imagem');
  if (!payload.imageUseConsent.instagramTag) missing.push('autorização de marcação no Instagram');
  if (payload.imageUseConsent.instagramTag === 'Sim' && !payload.imageUseConsent.tagInstagram) missing.push('Instagram para marcação');
  if (!payload.minorData.hasMinors) missing.push('informação sobre menor de idade');
  if (payload.minorData.hasMinors === 'Sim') {
    if (!payload.minorData.minorName) missing.push('nome do menor');
    if (!payload.minorData.minorBirthDate) missing.push('data de nascimento do menor');
    if (!payload.minorData.legalGuardianName) missing.push('responsável legal');
    if (!payload.minorData.legalGuardianCpf) missing.push('CPF do responsável legal');
    if (!payload.minorData.legalGuardianRg) missing.push('RG do responsável legal');
    if (!payload.minorData.relationship) missing.push('grau de parentesco');
    if (!payload.minorData.legalGuardianPhone) missing.push('telefone/e-mail do responsável legal');
    if (!payload.minorData.legalGuardianEmail) missing.push('e-mail do responsável legal');
    if (!payload.minorData.minorImageAuthorization) missing.push('autorização de uso de imagem do menor');
    if (!payload.minorData.guardianAttendanceAware) missing.push('ciência de acompanhamento do responsável no ensaio');
  }
  if (!payload.witnessData.fullName) missing.push('nome completo da testemunha');
  if (!payload.witnessData.cpf) missing.push('CPF da testemunha');
  if (!payload.witnessData.email) missing.push('e-mail da testemunha');
  if (!payload.witnessData.phone) missing.push('WhatsApp da testemunha');
  missing.push(...getMissingContractAcceptanceLabels(payload).map((label) => `aceite obrigatório: ${label}`));
  return missing;
};

const upsertLeadContractForm = async (tx: any, lead: any, quoteId: number, contractId: number, patch: any) => {
  if (!lead?.id) return null;
  const currentData = lead.data && typeof lead.data === 'object' && !Array.isArray(lead.data) ? lead.data : {};
  const currentForms = currentData.contractForms && typeof currentData.contractForms === 'object' ? currentData.contractForms : {};
  const current = currentForms[String(quoteId)] || {};
  const next = {
    ...current,
    ...patch,
    quoteId,
    contractId,
    updatedAt: new Date().toISOString(),
  };
  const data = {
    ...currentData,
    contractForms: {
      ...currentForms,
      [String(quoteId)]: next,
    },
    contractFormResponse: next,
  };
  await tx.lead.update({ where: { id: lead.id }, data: { data } } as any);
  return next;
};

const buildContractVariablesFromClientData = (quote: any) => {
  const selectedItems = (quote.items ?? []).filter((i: any) => i.isSelected !== false);
  const leadData = quote.lead?.data ?? {};
  const formResponse = getContractFormResponse(leadData, quote.id);
  const personalData = formResponse?.personalData ?? {};
  const contactData = formResponse?.contactData ?? {};
  const contractData = {
    ...(leadData?.contractData ?? {}),
    fullName: personalData.fullName,
    cpf: personalData.cpf,
    rg: personalData.rg,
    birthDate: personalData.birthDate,
    profession: personalData.profession,
    civilStatus: personalData.civilStatus,
    nationality: personalData.nationality,
    phone: contactData.phone,
    email: contactData.email,
    instagram: contactData.instagram,
  };
  const contractAddress = formResponse?.addressData ?? {};
  const serviceData = formResponse?.serviceConfirmation ?? {};
  const paymentData = formResponse?.paymentData ?? {};
  const imageUseConsent = formResponse?.imageUseConsent ?? {};
  const minorData = formResponse?.minorData ?? {};
  const witnessData = formResponse?.witnessData ?? {};
  const savedMayraWitness =
    formResponse?.signers?.mayraWitness ??
    formResponse?.mayraWitness ??
    leadData?.signers?.mayraWitness ??
    leadData?.mayraWitness ??
    {};
  const mayraWitness = resolveMayraWitness(savedMayraWitness);
  const savedPackageSnapshot = formResponse?.packageSnapshot ?? serviceData.packageSnapshot ?? quote.selectedPackageSnapshot ?? leadData.approvedPackageSnapshot ?? null;
  const selectedPackage =
    savedPackageSnapshot ??
    leadData.selectedPackageSnapshot ??
    leadData.recommendedPackageSnapshot ??
    null;
  const mainItem = selectedItems[0] ?? null;
  const packageName = serviceData.packageName || selectedPackage?.packageName || selectedPackage?.name || mainItem?.name || `Orçamento #${quote.id}`;
  const packageValueCents = selectedPackage?.priceCents
    ? Number(selectedPackage.priceCents)
    : selectedPackage?.price
      ? Number(selectedPackage.price) * 100
      : Number(quote.totalCents || 0);
  const fullAddress = fullAddressFrom(contractAddress);
  const serviceLocation = serviceData.location || serviceData.desiredLocation || '';
  const serviceAddress = serviceData.locationAddress || serviceLocation || 'A definir';
  const displayServiceLocation = isGenericStudioText(serviceLocation) ? STUDIO_TO_CONFIRM_LABEL : serviceLocation;
  const displayServiceAddress =
    !serviceData.locationAddress && isGenericStudioText(serviceAddress)
      ? STUDIO_TO_CONFIRM_LABEL
      : serviceAddress;
  const extras = [
    serviceData.observations || quote.lead?.data?.budget?.extras || '',
  ].filter(Boolean).join(' · ');
  const rawPaymentPreference = paymentData.method || serviceData.paymentMethod || quote.lead?.data?.budget?.paymentPreference || '';
  const paymentPreference = inferPaymentMethod(paymentData, serviceData) || normalizePaymentMethod(rawPaymentPreference);
  const photosIncluded = serviceData.photosIncluded || selectedPackage?.photosIncluded || mainItem?.quantity || 'A definir';
  const originalPaymentCents = parseMoneyCents(paymentData.originalValue || serviceData.originalValue) || Number(quote.totalCents || packageValueCents || 0);
  const plan = buildPaymentPlan(originalPaymentCents, paymentPreference, quote.currency || 'BRL');
  const effectivePaymentConditions = plan.conditions || paymentData.conditions;
  const isStudioService = isStudioContractService([
    packageName,
    selectedPackage?.category,
    selectedPackage?.packageId,
    serviceData.serviceType,
    serviceLocation,
  ]);
  const imageUseAuthorized = hasAffirmativeConsent(imageUseConsent.authorization);
  const paymentConditionItems = [
    'Entrega: até 5 dias úteis após seleção',
    'Fotos entregues em alta qualidade via galeria online/link',
  ].filter(Boolean);
  const missing: string[] = [];

  if (!contractData.fullName && !quote.client?.name && !quote.lead?.name) missing.push('nome completo');
  if (!contractData.cpf) missing.push('CPF');
  if (!fullAddress) missing.push('endereço do contratante');
  if (!packageName) missing.push('pacote contratado');
  if (!Number(quote.totalCents || packageValueCents)) missing.push('valor do pacote');
  if (!serviceLocation) missing.push('local do ensaio');
  if (!formResponse?.submittedAt) missing.push('formulário de contrato preenchido');
  missing.push(...getMissingContractAcceptanceLabels(formResponse).map((label) => `aceite obrigatório: ${label}`));

  const acceptanceLog = formResponse?.acceptanceLog ?? {};
  const acknowledgements = getMarkedContractAcceptances(formResponse).map((item) => item.text);

  return {
    quoteId: quote.id,
    title: 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS',
    generatedAt: new Date().toLocaleDateString('pt-BR'),
    clientName: cleanText(contractData.fullName || quote.client?.name || quote.lead?.name, 'Não informado'),
    clientEmail: cleanText(contractData.email || quote.client?.email || quote.lead?.email, 'Não informado'),
    clientPhone: cleanText(contractData.phone || quote.client?.phone || quote.lead?.phone, 'Não informado'),
    clientAlternatePhone: cleanText(contactData.alternatePhone, 'Não informado'),
    clientInstagram: cleanText(contractData.instagram, 'Não informado'),
    clientRg: cleanText(contractData.rg, 'Não informado'),
    clientCpf: cleanText(contractData.cpf, 'Não informado'),
    clientBirthDate: formatDatePt(contractData.birthDate),
    clientProfession: cleanText(contractData.profession, 'Não informado'),
    clientCivilStatus: cleanText(contractData.civilStatus, 'Não informado'),
    clientNationality: cleanText(contractData.nationality, 'Não informado'),
    clientAddress: cleanText(fullAddress, 'Não informado'),
    contractsEmail: CONTRACTS_EMAIL,
    packageName: cleanText(packageName),
    packageCategory: cleanText(selectedPackage?.category, 'Não informado'),
    packageDescription: cleanText(selectedPackage?.description || mainItem?.description, 'Não informado'),
    photosIncluded: cleanText(photosIncluded),
    duration: cleanText(selectedPackage?.duration),
    originalValue: cleanText(paymentData.originalValue || serviceData.originalValue || plan.originalValue, 'Não informado'),
    discountValue: cleanText(paymentData.discountValue || serviceData.discountValue || plan.discountValue, ''),
    discountPercent: cleanText(paymentData.discountPercent || serviceData.discountPercent || plan.discountPercent, ''),
    packageValue: cleanText(plan.method ? plan.totalValue : paymentData.totalValue || serviceData.approvedValue || plan.totalValue, formatMoney(packageValueCents, quote.currency || 'BRL')),
    totalValue: cleanText(plan.method ? plan.totalValue : paymentData.totalValue || serviceData.approvedValue || plan.totalValue, formatMoney(quote.totalCents || packageValueCents, quote.currency || 'BRL')),
    reservationValue: cleanText(plan.method ? plan.reservationValue : paymentData.reservationValue || serviceData.reservationValue || plan.reservationValue, 'Não informado'),
    finalValue: cleanText(plan.method ? plan.remainingValue : paymentData.remainingValue || serviceData.remainingValue || plan.remainingValue, 'Não informado'),
    paymentConditions: cleanText(effectivePaymentConditions, 'Não informado'),
    paymentPreference: cleanText(plan.method, 'Não informado'),
    paymentLegalText: paymentLegalText(plan.method),
    isStudioService,
    serviceType: cleanText(serviceData.serviceType, 'Não informado'),
    serviceSchedule: 'Data e horário serão escolhidos posteriormente em link privado enviado pela Mayra, conforme disponibilidade de agenda.',
    serviceLocation: cleanText(displayServiceLocation),
    serviceAddress: cleanText(displayServiceAddress),
    peopleCount: cleanText(serviceData.peopleCount, 'Não informado'),
    photographedNames: cleanText(serviceData.photographedNames, 'Não informado'),
    serviceObjective: cleanText(serviceData.objective, 'Não informado'),
    serviceObservations: cleanText(serviceData.observations, 'Não informado'),
    extras: cleanText(extras, 'Não informado'),
    imageAuthorization: cleanText(imageUseConsent.authorization, 'Não informado'),
    imageUseAuthorized,
    instagramTag: cleanText(imageUseConsent.instagramTag, 'Não informado'),
    tagInstagram: cleanText(imageUseConsent.tagInstagram, 'Não informado'),
    hasMinors: cleanText(minorData.hasMinors, 'Não informado'),
    hasMinorParticipants: isAffirmativeAnswer(minorData.hasMinors),
    minorName: cleanText(minorData.minorName, 'Não informado'),
    minorBirthDate: formatDatePt(minorData.minorBirthDate),
    minorRg: cleanText(minorData.minorRg, 'Não informado'),
    legalGuardianName: cleanText(minorData.legalGuardianName, 'Não informado'),
    legalGuardianCpf: cleanText(minorData.legalGuardianCpf, 'Não informado'),
    legalGuardianRg: cleanText(minorData.legalGuardianRg, 'Não informado'),
    legalGuardianPhone: cleanText(minorData.legalGuardianPhone, 'Não informado'),
    legalGuardianEmail: cleanText(minorData.legalGuardianEmail, 'Não informado'),
    legalGuardianRelationship: cleanText(minorData.relationship, 'Não informado'),
    minorImageAuthorization: cleanText(minorData.minorImageAuthorization, 'Não informado'),
    guardianAttendanceAware: cleanText(minorData.guardianAttendanceAware, 'Não informado'),
    witnessName: cleanText(witnessData.fullName, 'Não informado'),
    witnessCpf: cleanText(witnessData.cpf, 'Não informado'),
    witnessEmail: cleanText(witnessData.email, 'Não informado'),
    witnessPhone: cleanText(witnessData.phone, 'Não informado'),
    mayraWitness,
    clientNotes: cleanText(formResponse?.clientNotes, 'Não informado'),
    acceptanceSubmittedAt: formatDateTimePt(acceptanceLog.acceptedAt || formResponse?.submittedAt),
    acceptanceClientName: cleanText(acceptanceLog.clientName || personalData.fullName || quote.client?.name || quote.lead?.name, 'Não registrado'),
    acceptanceClientEmail: cleanText(acceptanceLog.clientEmail || contactData.email || quote.client?.email || quote.lead?.email, 'Não registrado'),
    acceptanceIp: cleanText(acceptanceLog.ip, 'Não registrado'),
    acceptanceUserAgent: cleanText(acceptanceLog.userAgent, 'Não registrado'),
    includes: selectedPackage?.includedItems ?? selectedPackage?.includes ?? selectedItems.map((item: any) => item.name),
    conditions: paymentConditionItems.length ? paymentConditionItems : (selectedPackage?.conditions ?? [
      'Pagamento a combinar conforme condição aprovada.',
      'Entrega: até 5 dias úteis após seleção',
      'Fotos entregues em alta qualidade via galeria online/link',
    ]),
    acknowledgements,
    missing,
  };
};

export const buildContractHtml = (quote: any, options: { signers?: ReturnType<typeof cleanSignatureSignerOverrides> } = {}) => {
  const vars = buildContractVariablesFromClientData(quote);
  const mayraWitness = resolveMayraWitness(options.signers?.mayraWitness ?? vars.mayraWitness);
  const includeList = vars.includes.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('');
  const conditionList = vars.conditions.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('');
  const isPixSplit = vars.paymentPreference === PAYMENT_PIX_SPLIT;
  const paymentInitialLabel = isPixSplit
    ? 'Reserva/sinal na assinatura do contrato'
    : 'Pagamento no ato da reserva';
  const discountLine = vars.discountValue
    ? `<p>Desconto Pix à vista (${escapeHtml(vars.discountPercent || '5%')}): <strong>${escapeHtml(vars.discountValue)}</strong>.</p>`
    : '';
  const acknowledgementList = vars.acknowledgements.length
    ? vars.acknowledgements.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('')
    : '';
  const studioLocationParagraph = vars.isStudioService
    ? '<p>Quando o pacote aprovado incluir o uso de estúdio, a locação correspondente fica contemplada nas condições comerciais aprovadas. Custos adicionais de locação, troca de espaço, extensão de horário ou regras específicas do estúdio poderão ser cobrados quando aplicáveis e previamente informados.</p>'
    : '';
  const studioLocationObligations = vars.isStudioService
    ? '<p>Em ensaios realizados em estúdio ou locação contratada, eventuais custos adicionais decorrentes de alteração de horário, extensão de permanência, troca de espaço, regras do local ou danos causados ao ambiente serão de responsabilidade da CONTRATANTE quando previamente informados ou quando decorrerem de sua conduta.</p>'
    : '';
  const studioExtraHourClause = vars.isStudioService
    ? '<p>Hora extra do estúdio Goma Oficina - Anhangabaú/SP: R$ 100,00 por hora adicional iniciada. A cobrança da hora extra do estúdio seguirá as regras e disponibilidade do espaço contratado.</p>'
    : '';
  const imageUseClause = vars.imageUseAuthorized
    ? `<p>A CONTRATANTE autoriza, de forma livre e expressa, a utilização de sua imagem captada durante o ensaio fotográfico realizado pela CONTRATADA para portfólio físico e digital, redes sociais, website, materiais de divulgação, anúncios, campanhas publicitárias e uso institucional, promocional e comercial.</p>
    <p>A autorização é concedida a título gratuito, por prazo indeterminado, em território nacional e internacional, sem limitação de quantidade de exibições, comprometendo-se a CONTRATADA a realizar o uso de forma ética e compatível com a finalidade do trabalho fotográfico.</p>`
    : '<p>A CONTRATANTE não autorizou o uso de imagem para portfólio, redes sociais, website, materiais de divulgação, anúncios ou campanhas. Qualquer utilização pública ou comercial dependerá de autorização posterior, livre, expressa e por escrito.</p>';
  const minorInfoSection = vars.hasMinorParticipants
    ? `<p>Há pessoa menor de idade fotografada: <strong>${escapeHtml(vars.hasMinors)}</strong>.</p>
    <p>Nome do menor: ${escapeHtml(vars.minorName)}. Data de nascimento: ${escapeHtml(vars.minorBirthDate)}. Responsável legal: ${escapeHtml(vars.legalGuardianName)}. CPF do responsável: ${escapeHtml(vars.legalGuardianCpf)}. Grau de parentesco: ${escapeHtml(vars.legalGuardianRelationship)}.</p>`
    : '<p>Não há pessoa menor de idade informada para este ensaio.</p>';
  const clientWitnessCpfLine = cleanText(vars.witnessCpf, '') ? `<br/>CPF: ${escapeHtml(vars.witnessCpf)}` : '';
  const clientWitnessEmailLine = cleanText(vars.witnessEmail, '') ? `<br/>E-mail: ${escapeHtml(vars.witnessEmail)}` : '';
  const mayraWitnessCpfLine = cleanText(mayraWitness.cpf, '') ? `<br/>CPF: ${escapeHtml(mayraWitness.cpf)}` : '';
  const mayraWitnessEmailLine = cleanText(mayraWitness.email, '') ? `<br/>E-mail: ${escapeHtml(mayraWitness.email)}` : '';
  const clientWitnessSignature = `<div class="line"><strong>Testemunha da contratante</strong><br/>Nome: ${escapeHtml(vars.witnessName)}${clientWitnessCpfLine}${clientWitnessEmailLine}</div>`;
  const mayraWitnessSignature = cleanText(mayraWitness.name, '')
    ? `<div class="line"><strong>Testemunha da contratada</strong><br/>Nome: ${escapeHtml(mayraWitness.name)}${mayraWitnessCpfLine}${mayraWitnessEmailLine}</div>`
    : '';
  const witnessSignatureGrid = mayraWitnessSignature
    ? `<div class="signatures">${clientWitnessSignature}${mayraWitnessSignature}</div>`
    : `<div class="signatures" style="grid-template-columns:1fr;">${clientWitnessSignature}</div>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${vars.title}</title>
  <style>
    body { font-family: Georgia, 'Times New Roman', serif; color:#151515; background:#f6f3ef; margin:0; padding:0; }
    .page { max-width: 920px; margin: 0 auto; background:#fff; padding: 56px 64px; box-shadow: 0 30px 80px rgba(0,0,0,.08); }
    h1 { margin:0; text-align:center; font-size:24px; line-height:1.25; letter-spacing:.02em; }
    h2 { margin:30px 0 12px; font-size:15px; text-transform:uppercase; letter-spacing:.03em; }
    p, li { font-size:13.5px; line-height:1.75; }
    .meta { margin-top:18px; color:#555; text-align:center; font-size:12px; }
    .box { border:1px solid #ddd; border-radius:14px; padding:16px 18px; margin-top:18px; background:#fbfaf8; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 20px; }
    ol { padding-left: 22px; }
    .acceptance-meta p { margin: 4px 0; font-size: 12.5px; line-height: 1.55; color:#444; }
    .signatures { display:grid; grid-template-columns:1fr 1fr; gap:52px; margin-top:58px; text-align:center; }
    .line { border-top:1px solid #222; padding-top:10px; }
    @media (max-width: 720px) { .page { padding: 36px 24px; } .grid, .signatures { grid-template-columns:1fr; } }
  </style>
</head>
<body>
  <div class="page">
    <h1>${vars.title}</h1>
    <div class="meta">Gerado em ${vars.generatedAt} · Orçamento #${vars.quoteId}</div>

    <p>Pelo presente Instrumento Particular de Prestação de Serviços Fotográficos, de um lado:</p>
    <p><strong>CONTRATANTE:</strong> ${escapeHtml(vars.clientName)}, residente e domiciliado(a) em ${escapeHtml(vars.clientAddress)}, portador(a) do RG nº ${escapeHtml(vars.clientRg)}, inscrito(a) no CPF sob nº ${escapeHtml(vars.clientCpf)}, telefone ${escapeHtml(vars.clientPhone)} e e-mail ${escapeHtml(vars.clientEmail)}.</p>
    <div class="box grid">
      <p><strong>Data de nascimento:</strong> ${escapeHtml(vars.clientBirthDate)}</p>
      <p><strong>Profissão:</strong> ${escapeHtml(vars.clientProfession)}</p>
      <p><strong>Estado civil:</strong> ${escapeHtml(vars.clientCivilStatus)}</p>
      <p><strong>Instagram:</strong> ${escapeHtml(vars.clientInstagram)}</p>
    </div>
    <p><strong>CONTRATADA:</strong> Mayra Balboni Nunes, fotógrafa profissional, CNPJ nº 36.221.785/0001-70, e e-mail ${escapeHtml(vars.contractsEmail)}, residente em São Paulo/SP, doravante denominada CONTRATADA.</p>
    <p>As partes têm entre si, justas e contratadas, as seguintes cláusulas:</p>

    <h2>CLÁUSULA PRIMEIRA - OBJETO</h2>
    <p>O presente contrato tem como objeto a prestação de serviços fotográficos, conforme pacote escolhido pela CONTRATANTE:</p>
    <div class="box">
      <p>I - Pacote contratado: <strong>${escapeHtml(vars.packageName)}</strong></p>
      <p>II - Local: ${escapeHtml(vars.serviceLocation)}</p>
      <p>III - Endereço do local: ${escapeHtml(vars.serviceAddress)}</p>
      <p>IV - Agenda: ${escapeHtml(vars.serviceSchedule)}</p>
      <p>V - Número de fotos: ${escapeHtml(vars.photosIncluded)}</p>
      <p>VI - Quantidade de pessoas fotografadas: ${escapeHtml(vars.peopleCount)}</p>
      <p>VII - Pessoas fotografadas: ${escapeHtml(vars.photographedNames)}</p>
      <p>VIII - Objetivo do ensaio: ${escapeHtml(vars.serviceObjective)}</p>
      <p>IX - Condições adicionais: ${escapeHtml(vars.extras)}</p>
      <p>X - Observações importantes: ${escapeHtml(vars.serviceObservations)}</p>
      <p><strong>Inclusões do pacote:</strong></p>
      <ul>${includeList}</ul>
    </div>

    <h2>CLÁUSULA SEGUNDA - VALORES E CONDIÇÕES DE PAGAMENTO</h2>
    <p>O valor original do pacote contratado é de <strong>${escapeHtml(vars.originalValue)}</strong>.</p>
    ${discountLine}
    <p>O valor final do presente contrato é de <strong>${escapeHtml(vars.totalValue)}</strong>, conforme a forma de pagamento escolhida.</p>
    <p>Forma de pagamento escolhida: <strong>${escapeHtml(vars.paymentPreference)}</strong>.</p>
    <p>${escapeHtml(paymentInitialLabel)}: <strong>${escapeHtml(vars.reservationValue)}</strong>.</p>
    <p>Valor restante: <strong>${escapeHtml(vars.finalValue)}</strong>.</p>
    <p>Condição acordada: ${escapeHtml(vars.paymentConditions)}</p>
    <p>Hora extra da fotógrafa: R$ 200,00 por hora adicional iniciada.</p>
    ${studioExtraHourClause}
    ${studioLocationParagraph}
    <p>A data do ensaio será escolhida posteriormente por link privado enviado pela CONTRATADA, conforme disponibilidade de agenda. A data somente será considerada confirmada após contrato assinado e pagamento confirmado. Caso a assinatura e o pagamento inicial não sejam concluídos, a pré-reserva poderá ser liberada, sem obrigação de reagendamento.</p>
    <div class="box"><p><strong>Condições comerciais aplicáveis:</strong></p><ul>${conditionList}</ul></div>

    <h2>CLÁUSULA TERCEIRA - REAGENDAMENTO E CONDIÇÕES CLIMÁTICAS</h2>
    <p>I - O reagendamento poderá ser realizado uma única vez, mediante aviso prévio mínimo de 10 (dez) dias úteis. II - Cancelamentos fora desse prazo implicam na perda dos valores pagos. III - Em caso de condições climáticas desfavoráveis, a CONTRATADA poderá reagendar o ensaio sem custos adicionais. IV - Caso a CONTRATANTE opte por manter a realização do ensaio mesmo diante de previsão de condições climáticas desfavoráveis, não será possível solicitação de reagendamento posterior com base nessas condições.</p>

    <h2>CLÁUSULA QUARTA - RESPONSABILIDADES DA CONTRATADA</h2>
    <p>A CONTRATADA compromete-se a comparecer no local, data e horário agendados, utilizar equipamentos adequados e executar o serviço com qualidade profissional.</p>
    <p>A CONTRATADA não se responsabiliza por situações alheias à sua atuação direta que possam interferir no resultado final do ensaio, incluindo interferência de terceiros, condições inadequadas do ambiente, atraso ou não comparecimento de profissionais contratados pela CONTRATANTE, falhas relacionadas à produção da CONTRATANTE, restrições ou impedimentos impostos pelo local de realização do ensaio.</p>
    <p>Em caso de falha grave no equipamento da CONTRATADA que impeça a realização do ensaio, será devolvido o valor pago, sem prejuízo das demais disposições deste contrato.</p>

    <h2>CLÁUSULA QUINTA - OBRIGAÇÕES DA CONTRATANTE</h2>
    <p>A CONTRATANTE compromete-se a comparecer no local, data e horário agendados, estar devidamente preparada para o ensaio e seguir as orientações da CONTRATADA durante a realização do ensaio.</p>
    <p>O atraso superior a 15 (quinze) minutos implicará na redução proporcional do tempo total do ensaio, sem extensão do horário, compensação ou reembolso. O não comparecimento será considerado desistência, sem devolução dos valores pagos.</p>
    <p>A CONTRATANTE é responsável por autorizações para realização do ensaio em locais privados e pagamento de taxas, ingressos, locações ou custos adicionais relacionados ao local escolhido.</p>
    ${studioLocationObligations}
    <p>Os prazos serão contados em dias corridos. A solicitação de cancelamento deverá ser realizada por escrito, por meio dos canais oficiais de comunicação da CONTRATADA.</p>

    <h2>CLÁUSULA SEXTA - CONDIÇÕES DE EXECUÇÃO</h2>
    <p>A CONTRATADA poderá interromper ou cancelar o ensaio caso identifique situações que comprometam sua segurança, integridade física ou moral, ou condições adequadas de trabalho. Nestes casos, não haverá devolução dos valores pagos.</p>

    <h2>CLÁUSULA SÉTIMA - PRAZOS DE ENTREGA</h2>
    <p>A entrega seguirá os prazos: envio das fotos prévias em até 1 (um) dia útil após o ensaio; entrega das fotos finais editadas em até 5 (cinco) dias úteis após a seleção realizada pela CONTRATANTE; entrega de fotos adicionais em até 10 (dez) dias úteis após a confirmação do pagamento. Os prazos serão contados em dias úteis, excluindo sábados, domingos e feriados.</p>

    <h2>CLÁUSULA OITAVA - USO DE IMAGEM</h2>
    <p>Autorização informada no formulário contratual: <strong>${escapeHtml(vars.imageAuthorization)}</strong>. Autorização para marcação no Instagram: <strong>${escapeHtml(vars.instagramTag)}</strong>. Instagram para marcação: <strong>${escapeHtml(vars.tagInstagram)}</strong>.</p>
    ${imageUseClause}

    <h2>INFORMAÇÕES SOBRE MENORES DE IDADE</h2>
    ${minorInfoSection}

    <h2>DECLARAÇÕES, CIÊNCIA E ACEITES DA CONTRATANTE</h2>
    <p>A CONTRATANTE declara, para todos os fins, que leu, compreendeu e aceitou as condições abaixo:</p>
    <div class="box">
      <ol>${acknowledgementList}</ol>
      <div class="acceptance-meta">
        <p><strong>Registro dos aceites:</strong> enviados em ${escapeHtml(vars.acceptanceSubmittedAt)}, por ${escapeHtml(vars.acceptanceClientName)}, e-mail ${escapeHtml(vars.acceptanceClientEmail)}.</p>
      </div>
    </div>

    <h2>CLÁUSULA NONA - EXCLUSIVIDADE</h2>
    <p>Durante a realização do ensaio, não será permitida a atuação de outros fotógrafos ou videomakers profissionais que possam interferir na execução do trabalho da CONTRATADA. A participação de outros profissionais de imagem poderá ser autorizada mediante aprovação prévia da CONTRATADA com antecedência mínima de 72 horas.</p>
    <p>Registros informais por dispositivos pessoais, como celular, são permitidos desde que não prejudiquem o andamento, a direção ou a qualidade do ensaio.</p>

    <h2>CLÁUSULA DÉCIMA - LIMITES DE REFAÇÃO DO ENSAIO E PADRÃO ARTÍSTICO</h2>
    <p>A CONTRATADA executará o ensaio com técnica profissional, equipamentos adequados e dentro do padrão estético previamente apresentado em seu portfólio. A CONTRATANTE declara estar ciente do caráter autoral do trabalho.</p>
    <p>A insatisfação baseada em critérios subjetivos não caracteriza falha na prestação do serviço. O ensaio somente será refeito sem custo em caso de comprovada falha técnica grave exclusivamente atribuída à CONTRATADA, como perda total dos arquivos, erro técnico que inviabilize o uso das imagens ou não comparecimento da CONTRATADA.</p>

    <h2>CLÁUSULA DÉCIMA PRIMEIRA - CASO FORTUITO E FORÇA MAIOR</h2>
    <p>A CONTRATADA não será responsabilizada pelo não cumprimento ou cumprimento parcial das obrigações quando decorrentes de caso fortuito ou força maior, nos termos do artigo 393 do Código Civil, incluindo doença, acidente, problemas técnicos inesperados, roubo, furto ou dano aos equipamentos, condições climáticas extremas, situações que comprometam a integridade física ou eventos externos imprevisíveis.</p>
    <p>Nesses casos, a CONTRATADA comunicará o CONTRATANTE com a maior brevidade possível e oferecerá nova data sem custos adicionais. Caso não seja possível o reagendamento em comum acordo, os valores pagos serão devolvidos integralmente, não sendo devida indenização adicional.</p>

    <h2>CLÁUSULA DÉCIMA SEGUNDA - DIREITOS AUTORAIS E USO DAS IMAGENS</h2>
    <p>As imagens produzidas são protegidas pela Lei nº 9.610/98, sendo de titularidade exclusiva da CONTRATADA. O contrato não implica cessão de direitos autorais, mas concessão de licença de uso ampla à CONTRATANTE.</p>
    <p>É vedado à CONTRATANTE editar, alterar, manipular, aplicar filtros, modificar cores, enquadramento, tratamento ou qualquer elemento visual que descaracterize o resultado final entregue pela CONTRATADA, bem como remover créditos, marcas d'água ou identificação de autoria quando houver.</p>
    <p>Caso a CONTRATANTE necessite de adaptações específicas, estas deverão ser solicitadas diretamente à CONTRATADA, podendo haver cobrança adicional.</p>
    <p>A CONTRATADA não se responsabiliza por prejuízos decorrentes do uso comercial das imagens pela CONTRATANTE.</p>

    <h2>CLÁUSULA DÉCIMA TERCEIRA - DO CANCELAMENTO E RESCISÃO CONTRATUAL</h2>
    <p>O cancelamento por iniciativa da CONTRATANTE observará: I - até 10 dias anteriores à data do ensaio, devolução de 70% do valor pago, em até 30 dias; II - antecedência inferior a 10 dias, retenção de 50% do valor total; III - cancelamento com até 72 horas ou não comparecimento, pagamento integral do contrato, sem reembolso; IV - prazos e penalidades não se aplicam em caso fortuito ou força maior comprovado.</p>
    <p>Os prazos serão contados em dias corridos. A solicitação de cancelamento deverá ser realizada por escrito pelos canais oficiais da CONTRATADA.</p>

    <h2>CLÁUSULA DÉCIMA QUARTA - FORO</h2>
    <p>Fica eleito o foro da Comarca de São Paulo/SP para dirimir quaisquer controvérsias.</p>

    <div class="box"><p><strong>Observações finais da CONTRATANTE:</strong> ${escapeHtml(vars.clientNotes)}</p></div>

    <p style="margin-top:34px;">São Paulo, ${escapeHtml(vars.generatedAt)}.</p>

    <div class="signatures">
      <div class="line">CONTRATANTE</div>
      <div class="line">CONTRATADA</div>
    </div>

    <h2 style="margin-top:56px;">Testemunhas</h2>
    ${witnessSignatureGrid}
  </div>
</body>
</html>`;
};

const portfolioSessionDataFromQuote = (quote: any) => {
  const leadData = quote?.lead?.data && typeof quote.lead.data === 'object' ? quote.lead.data : {};
  return leadData.portfolioSessionFormResponse ?? {};
};

const isPortfolioSessionQuote = (quote: any) => {
  return isPortfolioSessionQuoteShared(quote);
};

const isPortfolioSessionContract = (contract: any) => isPortfolioSessionContractShared(contract);

const hasPortfolioSessionContractHtml = (html: any) =>
  /CONTRATO DE (?:AUTORIZAÇÃO DE )?USO DE IMAGEM (?:E|-)\s*ENSAIO DE PORTFÓLIO|CONTRATO DE (?:AUTORIZACAO DE )?USO DE IMAGEM (?:E|-)\s*ENSAIO DE PORTFOLIO/i.test(String(html ?? ''));

const portfolioMoney = (cents: any) => formatMoney(Math.max(0, Math.round(Number(cents) || 0)), 'BRL');

const portfolioLine = (label: string, value: any) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(cleanText(value))}</p>`;

const buildPortfolioSessionContractHtml = (contractOrQuote: any) => {
  const quote = contractOrQuote?.quote ?? contractOrQuote;
  const response = portfolioSessionDataFromQuote(quote);
  const personalData = response.personalData ?? {};
  const contactData = response.contactData ?? {};
  const addressData = response.addressData ?? {};
  const serviceData = response.serviceData ?? {};
  const witnessData = response.witnessData ?? {};
  const snapshot = quote?.selectedPackageSnapshot ?? {};
  const mayraWitness = resolveMayraWitness(response.mayraWitness ?? response.signers?.mayraWitness ?? {});
  const clientName = cleanText(personalData.fullName || quote?.client?.name || quote?.lead?.name);
  const clientAddress = cleanText(addressData.fullAddress || fullAddressFrom(addressData));
  const includedPhotos = Number(snapshot.photosIncluded ?? response.includedPhotosCount ?? PORTFOLIO_SESSION_DEFAULT_INCLUDED_PHOTOS) || PORTFOLIO_SESSION_DEFAULT_INCLUDED_PHOTOS;
  const extraPhotoPriceCents = Number(snapshot.extraPhotoPriceCents ?? response.extraPhotoPriceCents ?? PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS) || PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS;
  const promotionNote = cleanText(snapshot.promotionNote || serviceData.promotionNote, '');
  const selectedDate = cleanText(serviceData.desiredDate || serviceData.availability);
  const selectedTime = cleanText(serviceData.desiredTime || '');
  const generatedAt = formatDateTimePt(new Date().toISOString());
  const modelWitnessName = cleanRealText(witnessData.fullName || witnessData.name);
  const modelWitnessCpf = cleanRealText(witnessData.cpf);
  const modelWitnessEmail = cleanRealText(witnessData.email);
  const photographerWitnessName = cleanRealText(mayraWitness.name);
  const photographerWitnessCpf = cleanRealText(mayraWitness.cpf);
  const photographerWitnessEmail = cleanRealText(mayraWitness.email);

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>CONTRATO DE USO DE IMAGEM E ENSAIO DE PORTFÓLIO</title>
  <style>
    body { margin:0; background:#f6f3ef; color:#151515; font-family: Georgia, 'Times New Roman', serif; }
    .page { max-width:920px; margin:0 auto; background:#fff; padding:56px 64px; box-shadow:0 30px 80px rgba(0,0,0,.08); }
    h1 { margin:0; text-align:center; font-size:22px; line-height:1.3; letter-spacing:.02em; text-transform:uppercase; }
    h2 { margin:30px 0 12px; font-size:15px; text-transform:uppercase; letter-spacing:.03em; }
    p, li { font-size:13.5px; line-height:1.75; }
    .meta { margin-top:18px; color:#555; text-align:center; font-size:12px; }
    .box { border:1px solid #ddd; border-radius:14px; padding:16px 18px; margin-top:18px; background:#fbfaf8; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 20px; }
    .signatures { display:grid; grid-template-columns:1fr 1fr; gap:52px; margin-top:58px; text-align:center; }
    .line { border-top:1px solid #222; padding-top:10px; }
    @media (max-width:720px) { .page { padding:36px 24px; } .grid, .signatures { grid-template-columns:1fr; } }
  </style>
</head>
<body>
  <div class="page">
    <h1>Contrato de uso de imagem e ensaio de portfólio</h1>
    <div class="meta">Gerado em ${escapeHtml(generatedAt)} · Contrato ${escapeHtml(String(contractOrQuote?.id ?? 'rascunho'))} · Ensaio Colaborativo de Portfólio</div>

    <p>Pelo presente Instrumento Particular, de um lado:</p>
    <p><strong>FOTÓGRAFA:</strong> Mayra Balboni Nunes, fotógrafa profissional, inscrita no CNPJ nº 36.221.785/0001-70, residente em São Paulo/SP, telefone (11) 99817-2513, e-mail ${escapeHtml(CONTRACTS_EMAIL)}, doravante denominada FOTÓGRAFA.</p>
    <p><strong>MODELO:</strong> ${escapeHtml(clientName)}, ${escapeHtml(cleanText(personalData.nationality))}, ${escapeHtml(cleanText(personalData.maritalStatus))}, ${escapeHtml(cleanText(personalData.profession))}, portadora do RG nº ${escapeHtml(cleanRealText(personalData.rg))}, inscrita no CPF sob nº ${escapeHtml(cleanRealText(personalData.cpf))}, residente e domiciliada em ${escapeHtml(clientAddress)}, telefone ${escapeHtml(cleanText(contactData.whatsapp || contactData.phone))}, e-mail ${escapeHtml(cleanRealText(contactData.email))}, Instagram ${escapeHtml(cleanText(contactData.instagram))}, doravante denominada MODELO.</p>

    <div class="box grid">
      ${portfolioLine('Data de nascimento', personalData.birthDate)}
      ${portfolioLine('Tipo de ensaio', serviceData.serviceType)}
      ${portfolioLine('Local combinado', serviceData.location)}
      ${portfolioLine('Data/disponibilidade', selectedDate)}
      ${portfolioLine('Horário', selectedTime)}
      ${portfolioLine('Fotos inclusas para a modelo', `${includedPhotos} foto(s) tratada(s) em alta resolução`)}
      ${portfolioLine('Valor da foto adicional', `${portfolioMoney(extraPhotoPriceCents)} por imagem${promotionNote ? ` · ${promotionNote}` : ''}`)}
    </div>

    <p>As partes têm entre si, justas e contratadas, as seguintes cláusulas:</p>

    <h2>CLÁUSULA PRIMEIRA - OBJETO</h2>
    <p>O presente contrato tem como objeto a realização de ensaio fotográfico de portfólio, bem como a autorização de uso de imagem da MODELO em favor da FOTÓGRAFA, para fins de portfólio, divulgação profissional, redes sociais, website e demais meios descritos neste instrumento.</p>

    <h2>CLÁUSULA SEGUNDA - NATUREZA DO ENSAIO DE PORTFÓLIO</h2>
    <p>I - A MODELO declara estar ciente de que o ensaio tem finalidade de portfólio e divulgação profissional da FOTÓGRAFA, não havendo pagamento de cachê ou remuneração financeira. Como contrapartida pela participação no ensaio e pela autorização de uso de imagem prevista neste instrumento, a MODELO receberá a quantidade de fotos tratadas estabelecida neste contrato.</p>
    <p>II - As fotos inclusas serão escolhidas pela própria MODELO na galeria de seleção disponibilizada pela FOTÓGRAFA.</p>
    <p>III - Caso a MODELO deseje adquirir fotos adicionais além da quantidade inclusa, poderá fazê-lo pelo valor informado na galeria de escolha. O valor padrão da foto adicional é de R$ 30,00 por imagem, podendo haver promoções, condições especiais ou valores personalizados definidos pela FOTÓGRAFA para cada galeria.</p>
    <p>IV - A entrega das fotos finais ficará condicionada à seleção da MODELO e, quando houver fotos extras, à confirmação do respectivo pagamento.</p>

    <h2>CLÁUSULA TERCEIRA - CONDIÇÕES DO ENSAIO</h2>
    <p>I - A MODELO compromete-se a comparecer no local, data e horário combinados, devidamente preparada para o ensaio, observando as orientações da FOTÓGRAFA quanto à direção, poses, styling, iluminação, ritmo e execução do trabalho.</p>
    <p>II - A FOTÓGRAFA será responsável pela condução criativa e técnica do ensaio, dentro de seu estilo autoral, portfólio, linguagem visual e critérios profissionais.</p>
    <p>III - O custo de locação de estúdio, quando houver e quando expressamente combinado, será de responsabilidade da FOTÓGRAFA, salvo condição diferente previamente informada e aceita por escrito.</p>
    <p>IV - A MODELO declara estar ciente de que a realização do ensaio não garante contratação comercial futura, publicação obrigatória, resultado específico, promessa de alcance, engajamento, trabalho profissional ou retorno financeiro.</p>

    <h2>CLÁUSULA QUARTA - GALERIA DE ESCOLHA, FOTOS INCLUSAS E FOTOS EXTRAS</h2>
    <p>I - Após o ensaio, a FOTÓGRAFA disponibilizará à MODELO uma galeria de escolha privada, por link ou código de acesso.</p>
    <p>II - A MODELO poderá selecionar, sem custo adicional, até ${escapeHtml(String(includedPhotos))} foto(s) para edição e entrega final em alta resolução.</p>
    <p>III - Caso a MODELO selecione quantidade superior à inclusa, as fotos excedentes serão consideradas fotos extras e terão cobrança adicional.</p>
    <p>IV - O valor padrão da foto extra é de R$ 30,00 por imagem, podendo a FOTÓGRAFA oferecer valor promocional ou condição personalizada na galeria da MODELO.</p>
    <p>V - O valor de fotos extras exibido na galeria da MODELO prevalecerá sobre o valor padrão, quando houver promoção ou condição especial registrada no sistema.</p>
    <p>VI - As fotos da galeria de escolha são provas/previews para seleção, não correspondem à entrega final em alta resolução e não podem ser baixadas, editadas, publicadas, printadas, reutilizadas ou divulgadas sem autorização da FOTÓGRAFA.</p>
    <p>VII - A entrega final ocorrerá somente após a seleção das fotos e, quando houver extras, após a confirmação do pagamento.</p>

    <h2>CLÁUSULA QUINTA - PRAZO DE SELEÇÃO E ENTREGA</h2>
    <p>I - A MODELO deverá realizar a seleção das fotos no prazo informado pela FOTÓGRAFA na galeria de escolha ou por comunicação oficial.</p>
    <p>II - Após a seleção, a FOTÓGRAFA realizará a edição das imagens escolhidas.</p>
    <p>III - O prazo de entrega das fotos finais editadas será informado pela FOTÓGRAFA e poderá variar conforme a quantidade de fotos selecionadas, agenda de edição e existência de fotos extras.</p>
    <p>IV - As fotos finais serão entregues por galeria online, link privado ou outro meio digital definido pela FOTÓGRAFA.</p>

    <h2>CLÁUSULA SEXTA - CANCELAMENTO, ATRASO E NÃO COMPARECIMENTO</h2>
    <p>I - Em caso de cancelamento por parte da MODELO, não haverá qualquer valor a ser devolvido, tendo em vista a natureza não onerosa do ensaio.</p>
    <p>II - Caso a MODELO não compareça no dia e horário agendados, o ensaio será considerado cancelado, sem direito a reagendamento automático.</p>
    <p>III - Atraso superior a 15 minutos poderá implicar redução proporcional do tempo de ensaio ou cancelamento, conforme disponibilidade da FOTÓGRAFA e do local.</p>
    <p>IV - Em caso de cancelamento por parte da FOTÓGRAFA, será oferecida nova data para realização do ensaio.</p>
    <p>V - As condições acima não se aplicam nos casos de caso fortuito ou força maior devidamente comprovados.</p>
    <p>Parágrafo único: toda solicitação de cancelamento ou reagendamento deverá ser feita por escrito, pelos canais oficiais de comunicação da FOTÓGRAFA.</p>

    <h2>CLÁUSULA SÉTIMA - AUTORIZAÇÃO DE USO DE IMAGEM</h2>
    <p>A MODELO autoriza, de forma livre, expressa, informada e consciente, a utilização de sua imagem pela FOTÓGRAFA, referente às fotografias produzidas no ensaio objeto deste contrato.</p>
    <p>I - A autorização é concedida a título gratuito, por prazo indeterminado, em território nacional e internacional, sem limitação de quantidade de exibições.</p>
    <p>II - A FOTÓGRAFA poderá utilizar as imagens para fins institucionais, artísticos, promocionais, editoriais e de divulgação profissional, incluindo portfólio físico e digital, redes sociais, website, materiais institucionais, materiais de divulgação, anúncios próprios, campanhas de divulgação dos serviços, exposições, publicações editoriais, inscrições em projetos, editais, concursos, premiações ou chamadas artísticas e apresentação comercial do trabalho.</p>
    <p>III - A autorização não permite a cessão, venda ou licenciamento das imagens a terceiros para campanhas comerciais de marcas, empresas ou produtos sem autorização prévia e expressa da MODELO.</p>
    <p>IV - A FOTÓGRAFA compromete-se a utilizar as imagens de forma ética, respeitosa e compatível com a finalidade artística, autoral, institucional e profissional do ensaio.</p>
    <p>V - A MODELO declara estar ciente de que o uso das imagens poderá ocorrer em meios digitais e físicos, incluindo internet, redes sociais e materiais de divulgação.</p>
    <p>VI - A autorização concedida neste instrumento é parte essencial das condições do ensaio de portfólio.</p>

    <h2>CLÁUSULA OITAVA - LIMITES DE USO PELA MODELO</h2>
    <p>I - A MODELO poderá utilizar as fotos finais entregues pela FOTÓGRAFA para uso pessoal e divulgação em suas redes sociais, desde que não altere, edite, manipule, aplique filtros, recorte de forma prejudicial, modifique cores ou descaracterize o tratamento final das imagens.</p>
    <p>II - A MODELO não poderá publicar prints, previews, provas, fotos sem edição ou imagens da galeria de escolha, salvo autorização expressa da FOTÓGRAFA.</p>
    <p>III - A MODELO compromete-se a preservar a autoria da FOTÓGRAFA, não removendo créditos, marcas d'água ou identificação de autoria quando houver.</p>
    <p>IV - A MODELO não poderá vender, ceder, licenciar ou utilizar comercialmente as imagens para marcas, campanhas, anúncios, produtos, serviços ou terceiros sem autorização prévia e expressa da FOTÓGRAFA.</p>
    <p>V - Caso a MODELO necessite de adaptação, recorte, versão específica ou autorização para uso comercial, deverá solicitar diretamente à FOTÓGRAFA, podendo haver cobrança adicional.</p>

    <h2>CLÁUSULA NONA - DIREITOS AUTORAIS</h2>
    <p>I - As fotografias produzidas são obras intelectuais protegidas pela Lei nº 9.610/98, sendo de titularidade exclusiva da FOTÓGRAFA.</p>
    <p>II - O presente contrato não implica cessão de direitos autorais à MODELO, mas apenas autorização de uso das imagens finais entregues, dentro dos limites previstos neste contrato.</p>
    <p>III - A FOTÓGRAFA mantém seus direitos morais e patrimoniais sobre as imagens, incluindo direito de autoria, integridade da obra e controle sobre usos não autorizados.</p>
    <p>IV - É vedada à MODELO ou a terceiros qualquer intervenção que descaracterize o resultado final entregue pela FOTÓGRAFA.</p>

    <h2>CLÁUSULA DÉCIMA - PADRÃO ARTÍSTICO E LIMITES DE REFAÇÃO</h2>
    <p>I - A MODELO declara estar ciente de que o ensaio seguirá o estilo autoral da FOTÓGRAFA, incluindo direção criativa, enquadramento, iluminação, poses, edição, cores, contraste, estética e tratamento final.</p>
    <p>II - A insatisfação baseada exclusivamente em critérios subjetivos não caracteriza falha na prestação do trabalho.</p>
    <p>III - O ensaio somente será refeito sem custo em caso de comprovada falha técnica grave exclusivamente atribuída à FOTÓGRAFA, como perda total dos arquivos, erro técnico que inviabilize o uso das imagens ou não comparecimento da FOTÓGRAFA.</p>

    <h2>CLÁUSULA DÉCIMA PRIMEIRA - DECLARAÇÕES DA MODELO</h2>
    <p>A MODELO declara ser maior de 18 anos e plenamente capaz para firmar o presente contrato; que os dados informados são verdadeiros; que compreendeu as condições do ensaio de portfólio; que não receberá remuneração financeira, cachê ou pagamento; que a contrapartida será limitada às fotos tratadas previstas; que fotos extras são opcionais e dependerão de pagamento adicional; que autorizou o uso de imagem; e que leu, compreendeu e aceitou as condições deste instrumento.</p>

    <h2>CLÁUSULA DÉCIMA SEGUNDA - PROTEÇÃO DE DADOS</h2>
    <p>I - Os dados pessoais informados pela MODELO serão utilizados para elaboração, execução e arquivamento deste contrato, comunicação entre as partes, organização do ensaio, entrega das fotos e cumprimento de obrigações legais.</p>
    <p>II - A FOTÓGRAFA compromete-se a tratar os dados pessoais da MODELO de forma adequada, limitada à finalidade do contrato e conforme as regras aplicáveis de proteção de dados.</p>
    <p>III - A MODELO declara estar ciente de que seus dados poderão ser armazenados em sistema administrativo privado da FOTÓGRAFA, com acesso restrito.</p>

    <h2>CLÁUSULA DÉCIMA TERCEIRA - CASO FORTUITO E FORÇA MAIOR</h2>
    <p>A FOTÓGRAFA não será responsabilizada pelo não cumprimento ou cumprimento parcial das obrigações quando decorrentes de caso fortuito ou força maior, incluindo doença, acidente, problemas técnicos inesperados, roubo, furto ou dano aos equipamentos, condições climáticas extremas, situações que comprometam a segurança física ou eventos externos imprevisíveis.</p>
    <p>Nesses casos, a FOTÓGRAFA comunicará a MODELO com a maior brevidade possível e, se viável, oferecerá nova data para realização do ensaio.</p>

    <h2>CLÁUSULA DÉCIMA QUARTA - FORO</h2>
    <p>Fica eleito o foro da Comarca de São Paulo/SP para dirimir quaisquer controvérsias decorrentes deste contrato.</p>

    <div class="box"><p><strong>Observações registradas:</strong> ${escapeHtml(cleanText(serviceData.observations, 'Nenhuma observação adicional informada.'))}</p></div>

    <p style="margin-top:34px;">São Paulo, ____ de __________________ de 2026.</p>

    <h2>CLÁUSULA DÉCIMA QUINTA - ASSINATURAS</h2>
    <p>As partes assinam o presente instrumento, física ou eletronicamente, declarando ter lido, compreendido e aceitado todas as suas condições.</p>

    <div class="signatures">
      <div class="line"><strong>MODELO</strong><br/>${escapeHtml(clientName)}</div>
      <div class="line"><strong>FOTÓGRAFA</strong><br/>Mayra Balboni Nunes</div>
    </div>

    <h2 style="margin-top:56px;">CLÁUSULA DÉCIMA SEXTA - TESTEMUNHAS</h2>
    <p>As testemunhas abaixo identificadas acompanham a formalização do presente contrato.</p>
    <div class="signatures">
      <div class="line"><strong>TESTEMUNHA DA MODELO</strong><br/>Nome: ${escapeHtml(modelWitnessName)}<br/>CPF: ${escapeHtml(modelWitnessCpf)}<br/>E-mail: ${escapeHtml(modelWitnessEmail)}</div>
      <div class="line"><strong>TESTEMUNHA DA FOTÓGRAFA</strong><br/>Nome: ${escapeHtml(photographerWitnessName)}<br/>CPF: ${escapeHtml(photographerWitnessCpf)}<br/>E-mail: ${escapeHtml(photographerWitnessEmail)}</div>
    </div>
  </div>
</body>
</html>`;
};

export const buildContractWarnings = (quote: any) => {
  if (isPortfolioSessionQuote(quote)) return getPortfolioWitnessMissingFields(quote);
  const vars = buildContractVariablesFromClientData(quote);
  const mayraWitnessMissing = getMayraWitnessMissingFields({ mayraWitness: vars.mayraWitness } as any);
  return [
    ...vars.missing,
    ...mayraWitnessMissing.map((field) => `testemunha da fotógrafa: ${field}`),
  ];
};

const withOfficialContractHtml = (contract: any) => {
  if (!contract?.quote) return contract;
  if (isPortfolioSessionContract(contract)) {
    const response = portfolioSessionDataFromQuote(contract.quote);
    const contentHtml = String(contract.contentHtml || '').trim()
      ? contract.contentHtml
      : buildPortfolioSessionContractHtml(contract);
    return {
      ...contract,
      contentHtml,
      contractWarnings: [],
      contractFormStatus: response?.submittedAt ? 'contract_generated' : 'sent',
      contractFormResponse: response,
      contractType: PORTFOLIO_SESSION_CONTRACT_TYPE,
    };
  }
  return {
    ...contract,
    contentHtml: String(contract.contentHtml || '').trim() ? contract.contentHtml : buildContractHtml(contract.quote),
    contractWarnings: buildContractWarnings(contract.quote),
    contractFormStatus: getContractFormStatus(contract),
    contractFormResponse: getContractFormResponse(contract.quote?.lead?.data ?? {}, contract.quoteId),
    contractType: isAffirmativeAnswer(getContractFormResponse(contract.quote?.lead?.data ?? {}, contract.quoteId)?.minorData?.hasMinors)
      ? CONTRACT_TEMPLATE_SERVICE_MINOR
      : CONTRACT_TEMPLATE_SERVICE,
  };
};

const withPortalStatus = async (contract: any) => {
  const base = withOfficialContractHtml(contract);
  const portfolioSession = isPortfolioSessionContract(base);
  const leadId = base.leadId ?? base.quote?.leadId ?? null;
  const clientId = base.clientId ?? base.quote?.clientId ?? null;
  const OR = [];
  if (typeof leadId === 'number') OR.push({ leadId });
  if (typeof clientId === 'number') OR.push({ clientId });
  const appointments = OR.length
    ? await prisma.appointment.findMany({ where: { OR } as any, orderBy: { startAt: 'desc' }, take: 20 } as any)
    : [];
  const tentative = appointments.find((appointment: any) => appointment.status === 'TENTATIVE') ?? null;
  const confirmed = appointments.find((appointment: any) => appointment.status === 'CONFIRMED') ?? null;
  const paid = (base.payments ?? []).some((payment: any) => payment.status === 'PAID');
  const pending = (base.payments ?? []).some((payment: any) => payment.status === 'PENDING');
  const events = OR.length
    ? await prisma.activityEvent.findMany({
        where: {
          OR,
      type: { in: ['SIGNATURE_REQUEST_CREATED', 'SIGNATURE_PARTIAL_STATUS_UPDATED', 'CONTRACT_SIGNED_BY_ZAPSIGN', 'SIGNED_PDF_SAVED'] },
        } as any,
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
    : [];
  const signatureRequest = events.find((event: any) => event.type === 'SIGNATURE_REQUEST_CREATED' && event.data?.contractId === base.id)?.data ?? null;
  const signaturePartial = events.find((event: any) => event.type === 'SIGNATURE_PARTIAL_STATUS_UPDATED' && event.data?.contractId === base.id)?.data ?? null;
  const signatureSigned = events.find((event: any) => event.type === 'CONTRACT_SIGNED_BY_ZAPSIGN' && event.data?.contractId === base.id)?.data ?? null;
  const signedPdf = events.find((event: any) => event.type === 'SIGNED_PDF_SAVED' && event.data?.contractId === base.id)?.data ?? null;
  const studioSignatureDocument = await prisma.documentRecord.findFirst({
    where: { contractId: base.id, kind: 'CONTRACT_STUDIO_SIGNED_PDF', status: validDocumentStatusWhere, storagePath: { not: null } } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const clientSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: base.id,
      kind: 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF',
      status: validDocumentStatusWhere,
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const witnessSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: base.id,
      kind: 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF',
      status: validDocumentStatusWhere,
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const finalSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: base.id,
      OR: finalSignedWhere,
      status: validDocumentStatusWhere,
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  return {
    ...base,
    signature: {
      provider: signatureRequest?.provider ?? signatureSigned?.provider ?? 'zapsign',
      environment: signatureRequest?.environment ?? signatureSigned?.environment ?? getZapSignConfig().environment,
      sandbox: Boolean(signatureRequest?.sandbox ?? signatureSigned?.sandbox ?? getZapSignConfig().sandbox),
      legalValidity: signatureRequest?.legalValidity ?? signatureSigned?.legalValidity ?? (getZapSignConfig().sandbox ? 'sandbox_test_only' : 'production'),
      providerDocumentId: signatureRequest?.providerDocumentId ?? signatureSigned?.providerDocumentId ?? null,
      providerDocumentIdSuffix: signatureRequest?.providerDocumentIdSuffix ?? signatureSigned?.providerDocumentIdSuffix ?? null,
      providerSignUrl: signatureRequest?.providerSignUrl ?? null,
      providerSignUrlSuffix: signatureRequest?.providerSignUrlSuffix ?? null,
      status: base.signedAt ? 'signed' : signatureRequest?.status || 'not_started',
      message: signatureRequest?.message ?? null,
      requestedAt: signatureRequest?.requestedAt ?? null,
      signedPdfDocumentId: signedPdf?.documentId ?? null,
      signers: signatureRequest?.signers ?? null,
      signerStatuses: signatureRequest?.signerStatuses ?? null,
      requiredSigners: signatureSigned?.requiredSigners ?? signaturePartial?.requiredSigners ?? null,
    },
    manualSignature: serializeManualSignatureDocuments(studioSignatureDocument, clientSignatureDocument, witnessSignatureDocument, finalSignatureDocument),
    portalStatus: {
      appointmentStatus: confirmed ? 'CONFIRMED' : tentative ? 'TENTATIVE' : 'MISSING',
      appointmentId: confirmed?.id ?? tentative?.id ?? null,
      appointmentStartAt: confirmed?.startAt ?? tentative?.startAt ?? null,
      signatureStatus: base.signedAt ? 'SIGNED' : 'PENDING',
      paymentStatus: portfolioSession ? 'NOT_APPLICABLE' : paid ? 'PAID' : pending ? 'PENDING' : 'MISSING',
      paymentNotApplicable: portfolioSession,
      finalStatus: confirmed ? 'CONFIRMED' : (portfolioSession ? base.signedAt && tentative : paid && base.signedAt && tentative) ? 'READY_FOR_WORKFLOW' : 'IN_PROGRESS',
    },
  };
};

const refreshContractOfficialHtml = async (contractId: number) => {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: { quote: { include: { client: true, lead: true, items: true } } } as any,
  });
  if (!contract?.quote || contract.signedAt || contract.status === 'SIGNED' || contract.status === 'LOCKED') return contract;
  if (String(contract.contentHtml || '').trim()) return contract;
  const rendered = await renderTemplateForContract(
    prisma,
    isPortfolioSessionContract(contract) ? CONTRACT_TEMPLATE_PORTFOLIO : CONTRACT_TEMPLATE_SERVICE,
    contract.quote,
    contract,
  );
  return prisma.contract.update({
    where: { id: contract.id },
    data: { contentHtml: rendered.html } as any,
    include: { quote: { include: { client: true, lead: true, items: true } } } as any,
  });
};

const contractFormResponseInclude = {
  quote: { include: { client: true, lead: true, items: true } },
  client: true,
  lead: true,
} as any;

const latestContractFormResponseDocument = (contractId: number) =>
  prisma.documentRecord.findFirst({
    where: { contractId, kind: 'CONTRACT_FORM_RESPONSE_JSON', storagePath: { not: null } } as any,
    orderBy: { createdAt: 'desc' },
  });

const createPortfolioSessionGalleryAccessCode = async (tx: any) => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 8; i += 1) {
    const code = `MB-${Array.from(crypto.randomBytes(6)).map((byte) => alphabet[byte % alphabet.length]).join('')}`;
    const existing = await tx.clientGallery.findUnique({ where: { accessCode: code } } as any);
    if (!existing) return code;
  }
  return `MB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
};

const getContractFormResponseContext = async (contractId: number) => {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: contractFormResponseInclude,
  } as any);
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });
  const response = getContractFormResponse(contract.quote?.lead?.data ?? {}, contract.quoteId);
  if (!response?.submittedAt) throw Object.assign(new Error('Respostas do Formulário 2 ainda não foram enviadas.'), { statusCode: 404 });
  const document = await latestContractFormResponseDocument(contractId);
  return { contract, response, document };
};

router.post('/portfolio-session', publicContractFormLimiter, async (req, res) => {
  if (cleanString(req.body?.website, 200)) return res.status(204).send();

  const payload = cleanPortfolioSessionPayload(req.body ?? {});
  const missingFields = getPortfolioSessionMissingFields(payload);
  if (missingFields.length) {
    return res.status(400).json({ message: `Campos obrigatórios pendentes: ${missingFields.join(', ')}.`, missingFields });
  }

  try {
    if (!(await isAutomationEnabled(prisma, 'PORTFOLIO_FORM_TO_CLIENT_CONTRACT'))) {
      await logAutomation(prisma, {
        key: 'PORTFOLIO_FORM_TO_CLIENT_CONTRACT',
        status: 'SKIPPED',
        message: 'Criação automática de contrato de Ensaio de Portfólio desligada pela admin.',
        data: { submittedAt: payload.submittedAt },
      });
      return res.status(409).json({ message: 'Automação de criação do Ensaio de Portfólio está desligada. Fale com a Mayra.' });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const clientResolution = await resolvePortfolioSessionClient(tx, payload);
      const client = clientResolution.client;

      const portfolioSessionResponse = {
        contractType: PORTFOLIO_SESSION_CONTRACT_TYPE,
        status: 'contract_generated',
        submittedAt: payload.submittedAt,
        personalData: payload.personalData,
        contactData: payload.contactData,
        addressData: payload.addressData,
        serviceData: payload.serviceData,
        witnessData: payload.witnessData,
        consents: payload.consents,
        includedPhotosCount: payload.includedPhotosCount,
        extraPhotoPriceCents: payload.extraPhotoPriceCents,
        pricingSource: 'system_default',
	        acceptanceLog: {
	          acceptedAt: payload.submittedAt,
	          clientName: payload.personalData.fullName,
	          clientEmail: payload.contactData.email,
	          ip: requestIpFrom(req),
	          userAgent: cleanString(req.get('user-agent'), 240),
	          version: 'portfolio-session-acceptances-v2',
	          items: acceptedPortfolioSessionConsentItems(payload.consents),
	        },
	      };

      const lead = await tx.lead.create({
        data: {
          name: payload.personalData.fullName,
          email: payload.contactData.email || null,
          phone: payload.contactData.whatsapp || null,
          source: PORTFOLIO_SESSION_LEAD_SOURCE,
          status: 'QUALIFIED',
          message: `Solicitação de Ensaio de Portfólio: ${payload.serviceData.serviceType}`,
          clientId: client.id,
          data: {
            contractType: PORTFOLIO_SESSION_CONTRACT_TYPE,
            clientMatchStatus: clientResolution.matchStatus,
            clientMatchConflicts: clientResolution.conflicts,
            portfolioSessionFormResponse: portfolioSessionResponse,
          },
        } as any,
      });

      const packageSnapshot = {
        contractType: PORTFOLIO_SESSION_CONTRACT_TYPE,
        packageName: 'Ensaio de Portfólio',
        name: 'Ensaio de Portfólio',
        category: payload.serviceData.serviceType,
        currency: 'BRL',
        price: 0,
        priceCents: 0,
        photosIncluded: payload.includedPhotosCount,
        extraPhotoPriceCents: payload.extraPhotoPriceCents,
        defaultExtraPhotoPriceCents: PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS,
        pricingSource: 'system_default',
        promotionNote: payload.serviceData.promotionNote || null,
        includedItems: [
          `${payload.includedPhotosCount} foto(s) tratada(s) em alta resolução`,
          'Galeria privada de escolha',
          'Autorização de uso de imagem conforme condições do ensaio de portfólio',
        ],
        conditions: [
          'Ensaio colaborativo de portfólio, sem cachê/remuneração financeira.',
          'Fotos extras opcionais cobradas conforme valor exibido na galeria vinculada.',
          'Entrega final condicionada à seleção e ao pagamento de extras, quando houver.',
        ],
      };

      const quote = await tx.quote.create({
        data: {
          status: 'DRAFT',
          currency: 'BRL',
          subtotalCents: 0,
          discountCents: 0,
          totalCents: 0,
          notes: `Tipo: ${PORTFOLIO_SESSION_CONTRACT_TYPE}`,
          selectedPackageSnapshot: packageSnapshot,
          commercialSnapshot: { contractType: PORTFOLIO_SESSION_CONTRACT_TYPE, source: PORTFOLIO_SESSION_LEAD_SOURCE },
          leadId: lead.id,
          clientId: client.id,
          items: {
            create: [
              {
                name: 'Ensaio de Portfólio',
                description: `${payload.includedPhotosCount} foto(s) inclusa(s). Extra: ${portfolioMoney(payload.extraPhotoPriceCents)} por foto.`,
                kind: PORTFOLIO_SESSION_CONTRACT_TYPE,
                quantity: 1,
                unitPriceCents: 0,
                isOptional: false,
                isSelected: true,
              },
            ],
          },
        } as any,
      });

      const contract = await tx.contract.create({
        data: {
          accessToken: token(),
          quoteId: quote.id,
          leadId: lead.id,
          clientId: client.id,
          contentHtml: '',
          status: 'DRAFT',
        } as any,
      });

      await recordActivityEvent(tx, {
        type: 'PORTFOLIO_SESSION_FORM_SUBMITTED',
        leadId: lead.id,
        clientId: client.id,
        data: {
          contractId: contract.id,
          quoteId: quote.id,
          includedPhotosCount: payload.includedPhotosCount,
          extraPhotoPriceCents: payload.extraPhotoPriceCents,
          pricingSource: 'system_default',
          clientMatchStatus: clientResolution.matchStatus,
          clientMatchConflicts: clientResolution.conflicts,
        },
      });
      await recordActivityEvent(tx, {
        type: 'PORTFOLIO_SESSION_CONTRACT_DRAFT_CREATED',
        leadId: lead.id,
        clientId: client.id,
        data: { contractId: contract.id, quoteId: quote.id },
      });
      await logAutomation(tx, {
        key: 'PORTFOLIO_FORM_TO_CLIENT_CONTRACT',
        status: 'RUN',
        message: 'Formulário de Ensaio de Portfólio criou cliente, lead, quote zero e contrato DRAFT.',
        leadId: lead.id,
        clientId: client.id,
        data: { contractId: contract.id, quoteId: quote.id, paymentCreated: false },
      });

      return { contractId: contract.id, quoteId: quote.id, leadId: lead.id, clientId: client.id };
    });

    const contract = await prisma.contract.findUnique({
      where: { id: result.contractId },
      include: { client: true, lead: true, quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (contract) {
      const rendered = await renderTemplateForContract(prisma, CONTRACT_TEMPLATE_PORTFOLIO, contract.quote, contract);
      const updatedContract = await prisma.contract.update({
        where: { id: contract.id },
        data: { contentHtml: rendered.html } as any,
        include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
      });
      await recordContractTemplateSnapshot(contract, rendered);
      await notifyPortfolioFormSubmitted(prisma, updatedContract);
      await notifyPortfolioContractAdmin(prisma, updatedContract, 'created');
    }

    res.status(201).json({
      ok: true,
      message: 'Dados recebidos. A Mayra irá revisar as informações e preparar o contrato de Ensaio de Portfólio.',
      contractId: result.contractId,
      quoteId: result.quoteId,
      leadId: result.leadId,
      clientId: result.clientId,
    });
  } catch (error) {
    console.error('Submit portfolio session form error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/public-formulario', publicContractFormLimiter, async (req, res) => {
  if (cleanString(req.body?.website, 200)) {
    return res.status(204).send();
  }

  const payload = cleanContractFormPayload(req.body ?? {});
  payload.serviceConfirmation.serviceType = 'Ensaio';
  const missingFields = getContractFormMissingFields(payload);
  if (missingFields.length) {
    return res.status(400).json({ message: `Campos obrigatórios pendentes: ${missingFields.join(', ')}.`, missingFields });
  }

  try {
    const selectedPackage = await getActiveCommercialPackageByIdOrKey(prisma, payload.serviceConfirmation.selectedPackageId);
    if (!selectedPackage) {
      return res.status(409).json({ message: 'Pacote comercial indisponível ou inativo. Reabra o formulário e selecione um pacote ativo.' });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const originalCents =
        parseMoneyCents(payload.paymentData.originalValue || payload.serviceConfirmation.originalValue || payload.serviceConfirmation.approvedValue) ||
        Number(selectedPackage.priceCents || 0);
      const totalCents =
        parseMoneyCents(payload.paymentData.totalValue || payload.serviceConfirmation.approvedValue) ||
        originalCents;
      const discountCents =
        parseMoneyCents(payload.paymentData.discountValue || payload.serviceConfirmation.discountValue) ||
        Math.max(0, originalCents - totalCents);
      const packageName = selectedPackage.name;
      const packageSource = selectedPackage;
      const packageSnapshot = buildPackageSnapshot(
        packageSource,
        { id: 'public-formulario', currency: 'BRL', totalCents: originalCents, lead: { data: { selectedPackageId: packageSource.id } } },
        { name: packageName, description: packageSource.description }
      );
      const submittedAt = new Date().toISOString();
      const contractType = isAffirmativeAnswer(payload.minorData.hasMinors) ? CONTRACT_TEMPLATE_SERVICE_MINOR : CONTRACT_TEMPLATE_SERVICE;
      const responseBase = {
        status: 'waiting_admin_review',
        contractType,
        packageSnapshot,
        personalData: payload.personalData,
        contactData: payload.contactData,
        addressData: payload.addressData,
        serviceConfirmation: {
          ...payload.serviceConfirmation,
          selectedPackageId: packageSnapshot.packageId || payload.serviceConfirmation.selectedPackageId,
          packageName,
          photosIncluded: String(packageSnapshot.photosIncluded || payload.serviceConfirmation.photosIncluded),
          originalValue: payload.serviceConfirmation.originalValue || payload.paymentData.originalValue || formatMoney(originalCents, 'BRL'),
          approvedValue: payload.serviceConfirmation.approvedValue || payload.paymentData.totalValue || formatMoney(totalCents, 'BRL'),
          reservationValue: payload.serviceConfirmation.reservationValue || payload.paymentData.reservationValue,
          remainingValue: payload.serviceConfirmation.remainingValue || payload.paymentData.remainingValue,
          packageSnapshot,
        },
        paymentData: {
          ...payload.paymentData,
          originalValue: payload.paymentData.originalValue || payload.serviceConfirmation.originalValue || formatMoney(originalCents, 'BRL'),
          totalValue: payload.paymentData.totalValue || payload.serviceConfirmation.approvedValue || formatMoney(totalCents, 'BRL'),
          reservationValue: payload.paymentData.reservationValue || payload.serviceConfirmation.reservationValue,
          remainingValue: payload.paymentData.remainingValue || payload.serviceConfirmation.remainingValue,
        },
        imageUseConsent: payload.imageUseConsent,
        minorData: payload.minorData,
        witnessData: payload.witnessData,
        budgetConsent: payload.budgetConsent,
        agendaDeliveryConsent: payload.agendaDeliveryConsent,
        finalConsent: payload.finalConsent,
        consentData: payload.consentData,
        clientNotes: payload.clientNotes,
        missingFields: [],
        submittedAt,
        acceptanceLog: buildAcceptanceLog(req, payload, submittedAt),
      };

      const message = [
        'Formulário de contrato Mayra Balboni',
        'Origem: Formulário contratual público',
        `Pacote informado: ${packageName}`,
        `Valor informado: ${formatMoney(totalCents, 'BRL')}`,
        'Agenda: data e horário serão escolhidos depois por link privado enviado pela Mayra',
        `Local: ${payload.serviceConfirmation.location}`,
        `Pessoas fotografadas: ${payload.serviceConfirmation.photographedNames}`,
      ].join('\n');

      const clientResolution = await resolvePublicContractFormClient(tx, payload);
      const client = clientResolution.client;

      const lead = await tx.lead.create({
        data: {
          name: payload.personalData.fullName,
          email: payload.contactData.email,
          phone: payload.contactData.phone,
          source: 'formulario_contrato_publico',
          status: 'QUALIFIED',
          message,
          clientId: client.id,
          data: {
            source: 'formulario_contrato_publico',
            sourceLabel: 'Formulário contratual público',
            selectedPackageId: packageSnapshot.packageId,
            selectedPackageName: packageName,
            selectedPackageSnapshot: commercialPackageSnapshot(packageSource),
            approvedPackageSnapshot: packageSnapshot,
            clientMatchStatus: clientResolution.matchStatus,
            clientMatchConflict: clientResolution.conflicts[0] ?? null,
            clientMatchConflicts: clientResolution.conflicts,
          },
        } as any,
      });

      const clientId = client.id;
      const quote = await tx.quote.create({
        data: {
          leadId: lead.id,
          clientId,
          status: 'DRAFT',
          currency: 'BRL',
          subtotalCents: originalCents,
          discountCents,
          totalCents,
          selectedPackageSnapshot: packageSnapshot,
          commercialSnapshot: {
            source: 'public_contract_form',
            contractType,
            packageSnapshot,
            snapshotAt: submittedAt,
          },
          notes: [
            'Origem: Formulário contratual público. Revisar antes de liberar assinatura, pagamento ou agenda.',
            `Pacote informado: ${packageName}`,
            `Valor informado: ${formatMoney(totalCents, 'BRL')}`,
            `Reserva: ${responseBase.paymentData.reservationValue}`,
            `Restante: ${responseBase.paymentData.remainingValue}`,
            `Condições: ${payload.paymentData.conditions}`,
          ].join('\n'),
          items: {
            create: [
              {
                name: packageName,
                description: packageSnapshot.description || packageSource.description,
                kind: 'PACKAGE',
                quantity: 1,
                unitPriceCents: originalCents,
                isOptional: false,
                isSelected: true,
              },
            ],
          },
        } as any,
      });

      const contract = await tx.contract.create({
        data: {
          accessToken: token(),
          quoteId: quote.id,
          clientId,
          leadId: lead.id,
          status: 'DRAFT',
          contentHtml: 'Rascunho em geração para revisão administrativa.',
        } as any,
      });

      await upsertLeadContractForm(tx, lead, quote.id, contract.id, {
        ...responseBase,
        quoteId: quote.id,
        contractId: contract.id,
        clientId,
        createdAt: new Date().toISOString(),
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_FORM_FILLED',
        leadId: lead.id,
        clientId,
        data: { contractId: contract.id, quoteId: quote.id, source: 'formulario_publico' },
      });
      await recordActivityEvent(tx, {
        type: 'CONTRACT_DRAFT_GENERATED_FROM_FORM',
        leadId: lead.id,
        clientId,
        data: { contractId: contract.id, quoteId: quote.id, source: 'formulario_publico' },
      });

      return { leadId: lead.id, clientId, quoteId: quote.id, contractId: contract.id };
    });

    const contract = await prisma.contract.findUnique({
      where: { id: result.contractId },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (contract?.quote) {
      const response = getContractFormResponse(contract.quote.lead?.data ?? {}, contract.quoteId);
      const rendered = await renderTemplateForContract(
        prisma,
        isAffirmativeAnswer(response?.minorData?.hasMinors) ? CONTRACT_TEMPLATE_SERVICE_MINOR : CONTRACT_TEMPLATE_SERVICE,
        contract.quote,
        contract,
      );
      await prisma.contract.update({
        where: { id: contract.id },
        data: { contentHtml: rendered.html } as any,
      });
      await recordContractTemplateSnapshot(contract, rendered);
      if (response?.submittedAt) {
        await saveContractFormResponseDocument(prisma, contract, response);
      }
      await notifyForm2Submitted(prisma, contract);
    }

    res.json({
      ok: true,
      message: 'Dados recebidos. A Mayra vai revisar as informações contratuais antes de liberar o contrato oficial para assinatura.',
      lead: { id: result.leadId, clientId: result.clientId },
      quote: { id: result.quoteId, status: 'DRAFT' },
      contract: { id: result.contractId, status: 'DRAFT' },
    });
  } catch (error) {
    console.error('Create public contract form error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/form-link/from-quote/:quoteId', authenticateToken, async (req, res) => {
  const quoteId = Number(req.params.quoteId);
  if (!Number.isFinite(quoteId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      include: { client: true, lead: true, items: true, contract: true } as any,
    });
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });
    if (quote.status !== 'ACCEPTED') return res.status(409).json({ message: 'O formulário de contrato deve partir de um orçamento aceito/aprovado.' });
    if (!quote.leadId || !quote.lead) return res.status(409).json({ message: 'Orçamento precisa estar vinculado a um lead para salvar a resposta contratual.' });

    const contract = await prisma.$transaction(async (tx: any) => {
      const existing = quote.contract
        ? await tx.contract.findUnique({
            where: { id: quote.contract.id },
            include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
          })
        : null;
      const next =
        existing ||
        (await tx.contract.create({
          data: {
            accessToken: token(),
            quoteId: quote.id,
            clientId: quote.clientId ?? null,
            leadId: quote.leadId ?? null,
            contentHtml: await renderContractHtmlFromTemplate(quote, CONTRACT_TEMPLATE_SERVICE),
            status: 'DRAFT',
          } as any,
          include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
        }));

      await upsertLeadContractForm(tx, quote.lead, quote.id, next.id, {
        status: 'sent',
        linkCreatedAt: new Date().toISOString(),
        missingFields: [],
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_FORM_LINK_CREATED',
        leadId: quote.leadId ?? null,
        clientId: quote.clientId ?? null,
        data: { quoteId: quote.id, contractId: next.id },
      });
      await recordActivityEvent(tx, {
        type: 'CONTRACT_FORM_SENT',
        leadId: quote.leadId ?? null,
        clientId: quote.clientId ?? null,
        data: { quoteId: quote.id, contractId: next.id },
      });

      return tx.contract.findUnique({
        where: { id: next.id },
        include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
      });
    });

    const origin = baseUrlFrom(req);
    res.json({
      contract: withOfficialContractHtml(contract),
      formUrl: `${origin}/formulario`,
      legacyFormUrl: `${origin}/contrato/formulario/${contract.accessToken}`,
      token: contract.accessToken,
    });
  } catch (error) {
    console.error('Create contract form link error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/form/:accessToken', publicContractLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { accessToken },
      include: { quote: { include: { client: true, lead: true, items: true } } } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Token de Formulário 2 inválido ou expirado.' });
    if (!contract.quote?.lead) return res.status(404).json({ message: 'Formulário 2 indisponível para este orçamento.' });
    if (contract.quote.status !== 'ACCEPTED') {
      return res.status(403).json({ message: 'Formulário disponível somente para orçamento aprovado.' });
    }

    const response = getContractFormResponse(contract.quote.lead.data ?? {}, contract.quoteId);
    await prisma.$transaction(async (tx: any) => {
      if (!response?.submittedAt) {
        await upsertLeadContractForm(tx, contract.quote.lead, contract.quoteId, contract.id, {
          status: 'opened',
          openedAt: response?.openedAt ?? new Date().toISOString(),
          missingFields: response?.missingFields ?? [],
        });
      }
      await recordActivityEvent(tx, {
        type: 'CONTRACT_FORM_OPENED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId },
      });
    });
    const selectedItems = (contract.quote.items ?? []).filter((item: any) => item.isSelected !== false);
    const mainItem = selectedItems[0] ?? null;
    const selectedPackage =
      contract.quote.selectedPackageSnapshot ??
      response?.packageSnapshot ??
      contract.quote.lead?.data?.approvedPackageSnapshot ??
      contract.quote.lead?.data?.selectedPackageSnapshot ??
      contract.quote.lead?.data?.recommendedPackageSnapshot ??
      null;
    const approved = buildApprovedQuoteSummary(contract.quote);
    res.json({
      form: {
        status: response?.submittedAt ? 'filled' : response?.status === 'opened' ? 'opened' : 'sent',
        submittedAt: response?.submittedAt ?? null,
        client: {
          name: contract.quote.client?.name || contract.quote.lead?.name || '',
          email: contract.quote.client?.email || contract.quote.lead?.email || '',
          phone: contract.quote.client?.phone || contract.quote.lead?.phone || '',
        },
        quote: {
          id: contract.quote.id,
          totalCents: contract.quote.totalCents,
          currency: contract.quote.currency,
          selectedPackageId: selectedPackage?.packageId ?? selectedPackage?.id ?? null,
          packageName: selectedPackage?.packageName ?? selectedPackage?.name ?? mainItem?.name ?? 'Pacote aprovado',
          photosIncluded: selectedPackage?.photosIncluded ?? null,
          approved,
          items: selectedItems.map((item: any) => ({
            name: item.name,
            description: item.description,
            quantity: item.quantity,
            unitPriceCents: item.unitPriceCents,
          })),
        },
        currentResponse: response ?? null,
      },
    });
  } catch (error) {
    console.error('Get contract form error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/form/:accessToken', publicContractFormLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { accessToken },
      include: { quote: { include: { client: true, lead: true, items: true } } } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Token de Formulário 2 inválido ou expirado.' });
    if (!contract.quote?.lead) return res.status(404).json({ message: 'Formulário 2 indisponível para este orçamento.' });
    if (contract.quote.status !== 'ACCEPTED') {
      return res.status(403).json({ message: 'Formulário disponível somente para orçamento aprovado.' });
    }
    if (contract.status === 'SIGNED' || contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });
    if (!(await isAutomationEnabled(prisma, 'CONTRACT_FORM_TO_DRAFT'))) {
      await logAutomation(prisma, {
        key: 'CONTRACT_FORM_TO_DRAFT',
        status: 'SKIPPED',
        message: 'Geração automática de Contract DRAFT desligada pela admin.',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId },
      });
      return res.status(409).json({ message: 'Geração automática do contrato está desativada. Fale com a Mayra.' });
    }

    const payload = mergeContractPayloadWithApprovedQuote(cleanContractFormPayload(req.body ?? {}), contract.quote);
    payload.serviceConfirmation.serviceType = payload.serviceConfirmation.serviceType || 'Ensaio';
    const missingFields = getContractFormMissingFields(payload);
    if (missingFields.length) {
      return res.status(400).json({ message: `Campos obrigatórios pendentes: ${missingFields.join(', ')}.`, missingFields });
    }

    const submittedAt = new Date().toISOString();
    const contractType = isAffirmativeAnswer(payload.minorData.hasMinors) ? CONTRACT_TEMPLATE_SERVICE_MINOR : CONTRACT_TEMPLATE_SERVICE;
    const saved = await prisma.$transaction(async (tx: any) => {
      const response = await upsertLeadContractForm(tx, contract.quote.lead, contract.quoteId, contract.id, {
        status: 'contract_generated',
        contractType,
        packageSnapshot: payload.packageSnapshot,
        personalData: payload.personalData,
        contactData: payload.contactData,
        addressData: payload.addressData,
        serviceConfirmation: payload.serviceConfirmation,
        paymentData: payload.paymentData,
        imageUseConsent: payload.imageUseConsent,
        minorData: payload.minorData,
        witnessData: payload.witnessData,
        budgetConsent: payload.budgetConsent,
        agendaDeliveryConsent: payload.agendaDeliveryConsent,
        finalConsent: payload.finalConsent,
        consentData: payload.consentData,
        clientNotes: payload.clientNotes,
        missingFields: [],
        submittedAt,
        acceptanceLog: buildAcceptanceLog(req, payload, submittedAt),
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_FORM_FILLED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId },
      });

      return response;
    });

    const updatedContract = await prisma.contract.findUnique({
      where: { id: contract.id },
      include: { quote: { include: { client: true, lead: true, items: true } } } as any,
    });
      if (updatedContract?.quote) {
        const rendered = await renderTemplateForContract(prisma, contractType, updatedContract.quote, updatedContract);
        await prisma.$transaction(async (tx: any) => {
          await tx.contract.update({
            where: { id: contract.id },
            data: {
              status: 'DRAFT',
              contentHtml: rendered.html,
            } as any,
          });
        await recordActivityEvent(tx, {
          type: 'CONTRACT_DRAFT_GENERATED_FROM_FORM',
          leadId: contract.leadId ?? null,
          clientId: contract.clientId ?? null,
          data: { contractId: contract.id, quoteId: contract.quoteId },
        });
        await logAutomation(tx, {
          key: 'CONTRACT_FORM_TO_DRAFT',
          status: 'RUN',
          message: 'Formulário de contrato preenchido e Contract DRAFT atualizado.',
          leadId: contract.leadId ?? null,
          clientId: contract.clientId ?? null,
          data: { contractId: contract.id, quoteId: contract.quoteId },
        });
      });
      const finalContract = await prisma.contract.findUnique({
        where: { id: contract.id },
        include: contractFormResponseInclude,
      } as any);
      if (finalContract?.quote) {
        await recordContractTemplateSnapshot(finalContract, rendered);
        await saveContractFormResponseDocument(prisma, finalContract, saved);
        await notifyForm2Submitted(prisma, finalContract);
      }
    }

    res.json({ ok: true, status: saved.status, submittedAt: saved.submittedAt });
  } catch (error) {
    console.error('Submit contract form error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/portfolio-session/list', authenticateToken, async (req, res) => {
  try {
    const contracts = await prisma.contract.findMany({
      where: {
        OR: [
          { lead: { source: PORTFOLIO_SESSION_LEAD_SOURCE } },
          { quote: { lead: { source: PORTFOLIO_SESSION_LEAD_SOURCE } } },
          { quote: { notes: { contains: PORTFOLIO_SESSION_CONTRACT_TYPE } } },
        ],
      } as any,
      include: {
        client: true,
        lead: true,
        quote: { include: { client: true, lead: true, items: true } },
        payments: true,
        gallery: true,
      } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });
    const clientIds = Array.from(new Set(contracts
      .map((contract: any) => contract.clientId ?? contract.quote?.clientId ?? null)
      .filter((clientId: any) => typeof clientId === 'number')));
    const galleries = clientIds.length
      ? await prisma.clientGallery.findMany({
          where: { clientId: { in: clientIds }, status: { not: 'ARCHIVED' } } as any,
          select: {
            id: true,
            clientId: true,
            title: true,
            accessToken: true,
            phase: true,
            status: true,
            includedPhotosCount: true,
            extraPhotoPriceCents: true,
            promotionalText: true,
            contractId: true,
            createdAt: true,
          } as any,
          orderBy: { createdAt: 'desc' } as any,
          take: 500,
        })
      : [];
    const galleriesByClient = galleries.reduce((map: Map<number, any[]>, gallery: any) => {
      const current = map.get(gallery.clientId) ?? [];
      current.push(gallery);
      map.set(gallery.clientId, current);
      return map;
    }, new Map<number, any[]>());
    const contractsWithGalleries = contracts.map((contract: any) => {
      const clientId = contract.clientId ?? contract.quote?.clientId ?? null;
      return {
        ...contract,
        existingClientGalleries: typeof clientId === 'number' ? galleriesByClient.get(clientId) ?? [] : [],
      };
    });
    res.json({ contracts: await Promise.all(contractsWithGalleries.map(withPortalStatus)) });
  } catch (error) {
    console.error('List portfolio session contracts error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/portfolio-session/gallery', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (!isPortfolioSessionContract(contract)) {
      return res.status(409).json({ message: 'Este contrato não é de Ensaio de Portfólio.' });
    }
    const clientId = contract.clientId ?? contract.quote?.clientId ?? null;
    if (!clientId) return res.status(409).json({ message: 'Contrato precisa estar vinculado a uma cliente/modelo.' });
    const duplicateMessage = 'Já existe uma galeria para este ensaio. Use a galeria existente ou vincule outra manualmente.';
    const requestedGalleryId = Number(req.body?.galleryId);

    if (Number.isFinite(requestedGalleryId)) {
      if (contract.gallery && contract.gallery.id !== requestedGalleryId) {
        return res.status(409).json({ message: duplicateMessage, gallery: contract.gallery });
      }
      if (contract.gallery?.id === requestedGalleryId) {
        return res.json({ gallery: contract.gallery, alreadyExists: true });
      }

      const linked = await prisma.$transaction(async (tx: any) => {
        const existingForContract = await tx.clientGallery.findFirst({ where: { contractId: contract.id } as any });
        if (existingForContract) return { existingForContract };

        const gallery = await tx.clientGallery.findUnique({ where: { id: requestedGalleryId } as any });
        if (!gallery) return { missing: true };
        if (gallery.clientId !== clientId) return { wrongClient: true };
        if (gallery.contractId && gallery.contractId !== contract.id) return { linkedElsewhere: true, gallery };

        const updated = await tx.clientGallery.update({
          where: { id: requestedGalleryId } as any,
          data: {
            contractId: contract.id,
            leadId: gallery.leadId ?? contract.leadId ?? contract.quote?.leadId ?? null,
          } as any,
        });
        await recordActivityEvent(tx, {
          type: 'PORTFOLIO_SESSION_GALLERY_LINKED',
          leadId: contract.leadId ?? contract.quote?.leadId ?? null,
          clientId,
          data: {
            contractId: contract.id,
            quoteId: contract.quoteId,
            galleryId: updated.id,
          },
        });
        return { gallery: updated };
      });

      if (linked.existingForContract) {
        return res.status(409).json({ message: duplicateMessage, gallery: linked.existingForContract });
      }
      if (linked.missing) return res.status(404).json({ message: 'Galeria não encontrada.' });
      if (linked.wrongClient) return res.status(409).json({ message: 'Esta galeria pertence a outra cliente.' });
      if (linked.linkedElsewhere) return res.status(409).json({ message: 'Esta galeria já está vinculada a outro contrato.' });
      return res.json({ gallery: linked.gallery });
    }

    if (contract.gallery) return res.status(409).json({ message: duplicateMessage, gallery: contract.gallery });
    const existingForContract = await prisma.clientGallery.findFirst({ where: { contractId: contract.id } as any });
    if (existingForContract) return res.status(409).json({ message: duplicateMessage, gallery: existingForContract });

    const portfolioSessionResponse = portfolioSessionDataFromQuote(contract.quote);
    const includedPhotosCount = Math.max(
      1,
      Math.min(200, Math.round(Number(req.body?.includedPhotosCount ?? portfolioSessionResponse?.includedPhotosCount) || PORTFOLIO_SESSION_DEFAULT_INCLUDED_PHOTOS)),
    );
    const extraPhotoPriceCents = Math.max(
      0,
      Math.round(Number(req.body?.extraPhotoPriceCents ?? portfolioSessionResponse?.extraPhotoPriceCents) || PORTFOLIO_SESSION_DEFAULT_EXTRA_PHOTO_PRICE_CENTS),
    );
    const promotionalText = cleanString(req.body?.promotionalText ?? portfolioSessionResponse?.serviceData?.promotionNote, 500);
    const title = cleanString(req.body?.title, 180) || `Ensaio de Portfólio - ${contract.quote?.client?.name || contract.quote?.lead?.name || `Contrato ${contract.id}`}`;

    const result = await prisma.$transaction(async (tx: any) => {
      const existing = await tx.clientGallery.findFirst({ where: { contractId: contract.id } as any });
      if (existing) return { gallery: existing, alreadyExists: true };

      const created = await tx.clientGallery.create({
        data: {
          title,
          accessToken: token(),
          accessCode: await createPortfolioSessionGalleryAccessCode(tx),
          clientId,
          leadId: contract.leadId ?? contract.quote?.leadId ?? null,
          contractId: contract.id,
          phase: 'SELECTION',
          status: 'DRAFT',
          isUnlocked: false,
          downloadEnabled: false,
          includedPhotosCount,
          extraPhotoPriceCents,
          promotionalText: promotionalText || null,
        } as any,
      });
      await recordActivityEvent(tx, {
        type: 'PORTFOLIO_SESSION_GALLERY_CREATED',
        leadId: contract.leadId ?? contract.quote?.leadId ?? null,
        clientId,
        data: {
          contractId: contract.id,
          quoteId: contract.quoteId,
          galleryId: created.id,
          includedPhotosCount,
          extraPhotoPriceCents,
        },
      });
      return { gallery: created, alreadyExists: false };
    });

    if (result.alreadyExists) {
      return res.status(409).json({ message: duplicateMessage, gallery: result.gallery });
    }

    res.status(201).json({ gallery: result.gallery });
  } catch (error) {
    if ((error as any)?.code === 'P2002') {
      return res.status(409).json({ message: 'Já existe uma galeria para este ensaio. Use a galeria existente ou vincule outra manualmente.' });
    }
    console.error('Create portfolio session gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';

  try {
    const contracts = await prisma.contract.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!status && !includeArchived ? { status: { not: 'CANCELLED' } } : {}),
        ...(q
          ? {
              OR: [
                { quote: { client: { name: { contains: q, mode: 'insensitive' } } } },
                { quote: { lead: { name: { contains: q, mode: 'insensitive' } } } },
              ],
            }
          : {}),
      } as any,
      include: {
        client: true,
        lead: true,
        quote: { include: { client: true, lead: true, items: true } },
        payments: true,
        gallery: true,
      } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });
    res.json({ contracts: await Promise.all(contracts.map(withPortalStatus)) });
  } catch (error) {
    console.error('List contracts error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/from-quote/:quoteId', authenticateToken, async (req, res) => {
  const quoteId = Number(req.params.quoteId);
  if (!Number.isFinite(quoteId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      include: { client: true, lead: true, items: true, contract: true } as any,
    });
    if (!quote) return res.status(404).json({ message: 'Orçamento não encontrado.' });
    if (quote.contract) return res.status(409).json({ message: 'Este orçamento já possui contrato.' });

    const rendered = await renderTemplateForContract(prisma, CONTRACT_TEMPLATE_SERVICE, quote, null);
    const contract = await prisma.contract.create({
      data: {
        accessToken: token(),
        quoteId: quote.id,
        clientId: quote.clientId ?? null,
        leadId: quote.leadId ?? null,
        contentHtml: rendered.html,
        status: 'DRAFT',
      } as any,
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'CONTRACT_CREATED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId },
      } as any,
    });
    await recordContractTemplateSnapshot(contract, rendered);
    await notifyContractGeneratedForReview(prisma, contract);

    res.json({ contract: await withPortalStatus(contract) });
  } catch (error) {
    console.error('Create contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/public/:accessToken', publicContractLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { accessToken },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'DRAFT') {
      return res.status(403).json({ message: 'Contrato ainda não foi liberado pela Mayra para assinatura.' });
    }
    if (contract.status === 'CANCELLED') {
      return res.status(409).json({ message: 'Contrato cancelado. Entre em contato com a Mayra para um novo link.' });
    }

    const paid = (contract.payments ?? []).some((p: any) => p.status === 'PAID');
    const canSign = contract.status === 'SENT' && !contract.signedAt;

    const official = withOfficialContractHtml(contract);
    res.json({
      contract: {
        id: official.id,
        status: official.status,
        contentHtml: official.contentHtml,
        signedAt: official.signedAt,
        signatureName: official.signatureName,
        signatureEmail: official.signatureEmail,
        quote: official.quote,
        paid,
        canSign,
        galleryAccessToken: official.gallery?.accessToken ?? null,
      },
    });
  } catch (error) {
    console.error('Get public contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/public/:accessToken/sign', publicContractSignLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  return res.status(410).json({
    message: 'A assinatura direta no site foi desativada. Use o portal do cliente e o provedor externo de assinatura.',
  });

  const { name, email } = req.body ?? {};
  const signatureName = cleanString(name, 160);
  const signatureEmail = optionalString(email, 180);
  if (!signatureName) return res.status(400).json({ message: 'Nome é obrigatório.' });

  const ip = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || req.socket.remoteAddress || null;

  try {
    const contract = await prisma.contract.findUnique({
      where: { accessToken },
      include: { payments: true, quote: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'CANCELLED') {
      await recordBlockedPublicSignature(contract, 'CONTRACT_CANCELLED', ip);
      return res.status(409).json({ message: 'Contrato cancelado. Entre em contato com a Mayra para um novo link.' });
    }
    if (contract.signedAt || contract.status === 'SIGNED' || contract.status === 'LOCKED') {
      await recordBlockedPublicSignature(contract, 'CONTRACT_ALREADY_SIGNED_OR_LOCKED', ip);
      return res.status(409).json({ message: 'Este contrato já foi assinado ou está travado para nova assinatura.' });
    }
    if (contract.status === 'DRAFT') {
      await recordBlockedPublicSignature(contract, 'CONTRACT_DRAFT_NOT_RELEASED', ip);
      return res.status(403).json({ message: 'Contrato ainda não foi liberado pela Mayra para assinatura.' });
    }
    if (contract.status !== 'SENT') {
      await recordBlockedPublicSignature(contract, 'CONTRACT_STATUS_NOT_SIGNABLE', ip);
      return res.status(409).json({ message: 'Contrato não está disponível para assinatura neste momento.' });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const paid = (contract.payments ?? []).some((p: any) => p.status === 'PAID');
      const nextStatus = paid ? 'SIGNED' : 'LOCKED';

      const write = await tx.contract.updateMany({
        where: { id: contract.id, status: 'SENT', signedAt: null },
        data: {
          status: nextStatus,
          signedAt: new Date(),
          signatureName,
          signatureEmail,
          // Dado de auditoria/prova da assinatura digital; deve seguir política de retenção.
          signatureIp: ip,
          validatedAt: new Date(),
          lockedAt: paid ? null : new Date(),
        } as any,
      });
      if (write.count !== 1) {
        await recordActivityEvent(tx, {
          type: 'CONTRACT_PUBLIC_SIGNATURE_BLOCKED',
          leadId: contract.leadId ?? null,
          clientId: contract.clientId ?? null,
          data: {
            contractId: contract.id,
            quoteId: contract.quoteId,
            status: contract.status,
            signedAt: contract.signedAt,
            reason: 'CONTRACT_SIGN_RACE_OR_ALREADY_CHANGED',
            ip,
          },
        });
        const error: any = new Error('Contrato já foi assinado ou não está mais disponível para assinatura.');
        error.statusCode = 409;
        throw error;
      }

      const updated = await tx.contract.findUnique({
        where: { id: contract.id },
      });
      if (!updated?.signedAt) {
        const error: any = new Error('Não foi possível confirmar a assinatura.');
        error.statusCode = 500;
        throw error;
      }

      await recordActivityEvent(tx, {
        type: 'CONTRACT_SIGNED',
        leadId: updated.leadId ?? null,
        clientId: updated.clientId ?? null,
        data: { contractId: updated.id, paid },
      });

      const workflow = await tryConfirmAppointmentForContract(tx, updated.id, 'contract_signed');
      return { updated, workflow };
    });

    const updated = result.updated;

    try {
      await createAutomationTaskIfEnabled(prisma, 'CONTRACT_SIGNED_FOLLOW_UP', {
        kind: 'FOLLOW_UP',
        dueAt: new Date(),
        title: `Contrato Assinado: ${updated.signatureName}`,
        body: `Confirmar recebimento e alinhar próximos passos com o cliente.`,
        leadId: updated.leadId,
        clientId: updated.clientId,
        metadata: { contractId: updated.id },
      });
    } catch (e) {
      console.error('Error creating automation task for contract signing:', e);
    }

    await notifySignatureValidated(prisma, updated.id);
    res.json({ contract: { id: updated.id, status: updated.status }, workflow: result.workflow });
  } catch (error) {
    console.error('Sign contract error:', error);
    const statusCode = Number((error as any)?.statusCode || 500);
    res.status(statusCode).json({ message: (error as any)?.message || 'Erro interno no servidor.' });
  }
});

router.post('/:id/signature/manual-confirm', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const providerDocumentId = optionalString(req.body?.providerDocumentId, 180);
  const auditTrail = req.body?.auditTrail ?? null;
  const signedPdfPath = optionalString(req.body?.signedPdfPath, 300);

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { payments: true, quote: { include: { client: true, lead: true } } } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'DRAFT') return res.status(403).json({ message: 'Aprove/envie o contrato antes de confirmar assinatura.' });
    if (contract.status === 'CANCELLED') return res.status(409).json({ message: 'Contrato cancelado.' });
    if (contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });

    const result = await prisma.$transaction(async (tx: any) => {
      const paid = (contract.payments ?? []).some((payment: any) => payment.status === 'PAID');
      const contractPaymentResolved = paid || isPortfolioSessionContract(contract);
      const updated = await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: contractPaymentResolved ? 'SIGNED' : 'LOCKED',
          signedAt: new Date(),
          signatureName: contract.quote?.client?.name || contract.quote?.lead?.name || 'Assinatura confirmada externamente',
          signatureEmail: contract.quote?.client?.email || contract.quote?.lead?.email || null,
          validatedAt: new Date(),
          lockedAt: contractPaymentResolved ? null : new Date(),
        } as any,
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_SIGNED_BY_PROVIDER',
        leadId: updated.leadId ?? contract.quote?.leadId ?? null,
        clientId: updated.clientId ?? contract.quote?.clientId ?? null,
        data: {
          contractId: updated.id,
          provider: 'manual-admin',
          providerDocumentId,
          auditTrail,
          signedPdfPath,
          manual: true,
          paymentRequirement: isPortfolioSessionContract(contract) ? 'NOT_APPLICABLE' : 'PAID',
        },
      });

      await registerSignedContractDocument(tx, updated.id, {
        provider: 'manual-admin',
        providerDocumentId,
        signedPdfPath,
      });

      const workflow = await tryConfirmAppointmentForContract(tx, updated.id, 'contract_signed');
      return { updated, workflow };
    });

    await notifySignatureValidated(prisma, result.updated.id);
    await notifyClientSignedUploadReceived(prisma, result.updated);
    res.json({ contract: withOfficialContractHtml(result.updated), workflow: result.workflow });
  } catch (error) {
    console.error('Manual signature confirmation error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/signature/start', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  if (!zapSignActionsEnabled()) {
    return res.status(409).json({ message: 'ZapSign API desativado no momento. Use o fluxo manual gov.br.' });
  }

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    const signers = cleanSignatureSignerOverrides(req.body ?? {});
    const witnessMissing = isPortfolioSessionContract(contract)
      ? getPortfolioWitnessMissingFields(contract.quote, signers)
      : getMayraWitnessMissingFields(signers).map((field) => `testemunha da fotógrafa: ${field}`);
    if (witnessMissing.length) {
      return res.status(409).json({
        message: 'Revise as testemunhas obrigatórias antes de enviar o contrato para assinatura.',
        missingFields: witnessMissing,
      });
    }
    if (contract.quote && !String(contract.contentHtml || '').trim()) {
      const rendered = await renderTemplateForContract(
        prisma,
        isPortfolioSessionContract(contract) ? CONTRACT_TEMPLATE_PORTFOLIO : CONTRACT_TEMPLATE_SERVICE,
        contract.quote,
        contract,
      );
      await prisma.contract.update({
        where: { id },
        data: { contentHtml: rendered.html } as any,
      });
      await recordContractTemplateSnapshot(contract, rendered);
    }

    const signature = await createZapSignDocumentForContract(prisma, id, {
      returnUrl: `${baseUrlFrom(req)}/contrato/${contract.accessToken}`,
      webhookUrl: `${baseUrlFrom(req)}/api/webhooks/zapsign`,
      signers,
    });

    if (!signature.reused) {
      await recordActivityEvent(prisma, {
        type: 'SIGNATURE_REQUEST_CREATED',
        leadId: contract.leadId ?? contract.quote?.leadId ?? null,
        clientId: contract.clientId ?? contract.quote?.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId, ...signature },
      });
      await recordActivityEvent(prisma, {
        type: 'SIGNATURE_LINK_CREATED',
        leadId: contract.leadId ?? contract.quote?.leadId ?? null,
        clientId: contract.clientId ?? contract.quote?.clientId ?? null,
        data: { contractId: contract.id, quoteId: contract.quoteId, provider: signature.provider, providerDocumentId: signature.providerDocumentId },
      });
    }

    const updated = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    res.json({ signature, contract: updated ? await withPortalStatus(updated) : null });
  } catch (error: any) {
    console.error('Start ZapSign signature error:', error);
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.get('/:id/approved-pdf/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({ where: { id }, select: { status: true, signedAt: true } } as any);
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'DRAFT' || contract.status === 'CANCELLED') return res.status(403).json({ message: 'Contrato ainda não aprovado para assinatura.' });

    let document = await prisma.documentRecord.findFirst({
      where: { contractId: id, kind: { in: ['PORTFOLIO_CONTRACT_APPROVED_PDF', 'CONTRACT_APPROVED_PDF'] }, storagePath: { not: null } } as any,
      include: documentRecordNamingInclude,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!document && !contract.signedAt) document = await generateContractApprovedPdf(prisma, id);
    if (!document) return res.status(404).json({ message: 'PDF aprovado do contrato indisponível.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'Arquivo privado indisponível.' });
    await fs.access(fullPath);

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_APPROVED_PDF_DOWNLOADED_BY_ADMIN',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, contractId: id, kind: document.kind, quoteId: document.quoteId ?? null },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download approved contract PDF error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_APPROVED_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar PDF aprovado.' });
  }
});

router.post('/:id/manual-signature/studio-upload', authenticateToken, signedPdfUpload.single('file'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'DRAFT') return res.status(403).json({ message: 'Aprove/envie o contrato antes de enviar a versão assinada pela Mayra.' });
    if (contract.status === 'CANCELLED') return res.status(409).json({ message: 'Contrato cancelado.' });
    if (contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });
    if (!isPdfUpload(req.file)) return res.status(400).json({ message: 'Envie um arquivo PDF válido.' });

    const existingSequentialUpload = await prisma.documentRecord.findFirst({
      where: {
        contractId: id,
        OR: [
          { kind: 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF' },
          { kind: 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF' },
          { kind: 'CONTRACT_SIGNED_PDF', status: { in: ['FULLY_SIGNED_PENDING_ADMIN_REVIEW', 'SIGNED_VALIDATED'] } },
          { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING' },
        ],
        status: validDocumentStatusWhere,
        storagePath: { not: null },
      } as any,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (existingSequentialUpload) return res.status(409).json({ message: 'Já existe uma versão da cadeia de assinatura. Não substitua o PDF assinado pela Mayra.' });

    const user = (req as any).user;
    const document = await storeStudioSignedContractUpload(prisma, id, {
      pdf: req.file!.buffer,
      originalName: req.file!.originalname,
      uploadedBy: user?.displayName || user?.username || `user:${user?.id ?? 'admin'}`,
      ip: req.ip,
    });
    const updated = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    await notifyStudioSignedUploadSaved(prisma, updated ?? contract, document);
    res.status(201).json({ contract: updated ? await withPortalStatus(updated) : null, document: publicDocument(document) });
  } catch (error: any) {
    console.error('Studio signed upload error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_STUDIO_SIGNED_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao enviar PDF assinado pela Mayra.' });
  }
});

router.get('/:id/manual-signature/studio-signed/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const document = await prisma.documentRecord.findFirst({
      where: { contractId: id, kind: 'CONTRACT_STUDIO_SIGNED_PDF', storagePath: { not: null } } as any,
      include: documentRecordNamingInclude,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!document) return res.status(404).json({ message: 'Nenhum PDF assinado pela Mayra foi enviado.' });
    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'Arquivo privado indisponível.' });
    await fs.access(fullPath);

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_STUDIO_SIGNED_PDF_DOWNLOADED_BY_ADMIN',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, contractId: id, kind: document.kind },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download studio signed PDF error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_STUDIO_SIGNED_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar PDF assinado pela Mayra.' });
  }
});

router.get('/:id/signed-upload', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const document = await prisma.documentRecord.findFirst({
      where: {
        contractId: id,
        OR: [
          { kind: 'CONTRACT_SIGNED_PDF', status: { in: ['FULLY_SIGNED_PENDING_ADMIN_REVIEW', 'SIGNED_VALIDATED'] } },
          { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING' },
          { kind: 'CONTRACT_SIGNED_UPLOAD_REJECTED' },
          { kind: 'CONTRACT_SIGNED_PDF', metadata: { path: ['provider'], equals: 'govbr-manual' } },
        ],
        status: validDocumentStatusWhere,
      } as any,
      include: documentRecordNamingInclude,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!document) return res.status(404).json({ message: 'Nenhum PDF final assinado enviado pela cliente.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'Arquivo privado indisponível.' });
    await fs.access(fullPath);

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_SIGNED_UPLOAD_DOWNLOADED_BY_ADMIN',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, contractId: id, kind: document.kind },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download signed upload error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_SIGNED_UPLOAD' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar PDF assinado.' });
  }
});

router.post('/:id/manual-signature/approve', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const note = cleanString(req.body?.note ?? req.body?.reason ?? req.body?.observation, 1200);
  if (!note) return res.status(400).json({ message: 'Informe uma observação/motivo para validar a assinatura.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'DRAFT') return res.status(403).json({ message: 'Aprove/envie o contrato antes de validar assinatura.' });
    if (contract.status === 'CANCELLED') return res.status(409).json({ message: 'Contrato cancelado.' });
    if (contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });

    const upload = await prisma.documentRecord.findFirst({
      where: {
        contractId: id,
        OR: [
          { kind: 'CONTRACT_SIGNED_PDF', status: 'FULLY_SIGNED_PENDING_ADMIN_REVIEW' },
          { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING', status: 'PENDING_ADMIN_VALIDATION' },
        ],
        storagePath: { not: null },
      } as any,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!upload) return res.status(409).json({ message: 'Nenhum PDF assinado pendente para validar.' });

    const user = (req as any).user;
    const now = new Date();
    const result = await prisma.$transaction(async (tx: any) => {
      const paid = (contract.payments ?? []).some((payment: any) => payment.status === 'PAID');
      const contractPaymentResolved = paid || isPortfolioSessionContract(contract);
      const signedDocument = await tx.documentRecord.update({
        where: { id: upload.id },
        data: {
          kind: 'CONTRACT_SIGNED_PDF',
          status: 'SIGNED_VALIDATED',
          title: `PDF assinado validado manualmente - contrato #${contract.id}`,
          metadata: {
            ...(upload.metadata ?? {}),
            source: upload.metadata?.source || 'manual-govbr-sequential-final-upload',
            provider: 'govbr-manual',
            legalValidity: 'manual_admin_validated',
            chainStatus: 'SIGNED_VALIDATED',
            reviewedAt: now.toISOString(),
            reviewNote: note,
            reviewedBy: user?.displayName || user?.username || `user:${user?.id ?? 'unknown'}`,
            reviewedByUserId: user?.id ?? null,
          },
        } as any,
      });
      const updated = await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: contractPaymentResolved ? 'SIGNED' : 'LOCKED',
          signedAt: now,
          signatureName: contract.quote?.client?.name || contract.quote?.lead?.name || 'Assinatura gov.br validada',
          signatureEmail: contract.quote?.client?.email || contract.quote?.lead?.email || null,
          validatedAt: now,
          lockedAt: contractPaymentResolved ? null : now,
        } as any,
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_SIGNED_MANUALLY_VALIDATED',
        leadId: updated.leadId ?? contract.quote?.leadId ?? null,
        clientId: updated.clientId ?? contract.quote?.clientId ?? null,
        data: {
          contractId: updated.id,
          quoteId: updated.quoteId,
          documentId: signedDocument.id,
          provider: 'govbr-manual',
          actorUserId: user?.id ?? null,
          actorName: user?.displayName || user?.username || null,
          note,
          paymentAlreadyPaid: paid,
          paymentRequirement: isPortfolioSessionContract(contract) ? 'NOT_APPLICABLE' : 'PAID',
        },
      });

      const workflow = await tryConfirmAppointmentForContract(tx, updated.id, 'contract_signed');
      return { updated, signedDocument, workflow };
    });

    const updated = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    await notifySignatureValidated(prisma, updated ?? result.updated.id);
    await notifyClientSignedUploadReceived(prisma, updated ?? result.updated);
    res.json({ contract: updated ? await withPortalStatus(updated) : await withPortalStatus(result.updated), document: publicDocument(result.signedDocument), workflow: result.workflow });
  } catch (error: any) {
    console.error('Manual signature approve error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_SIGNED_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao validar assinatura manual.' });
  }
});

router.post('/:id/manual-signature/reject', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const note = cleanString(req.body?.note ?? req.body?.reason ?? req.body?.observation, 1200);
  if (!note) return res.status(400).json({ message: 'Informe o motivo da recusa.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });
    const upload = await prisma.documentRecord.findFirst({
      where: {
        contractId: id,
        OR: [
          { kind: 'CONTRACT_SIGNED_PDF', status: 'FULLY_SIGNED_PENDING_ADMIN_REVIEW' },
          { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING', status: 'PENDING_ADMIN_VALIDATION' },
          { kind: 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF', status: 'CLIENT_SIGNED_PENDING_WITNESS' },
          { kind: 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF', status: 'WITNESS_SIGNED_PENDING_CLIENT' },
        ],
        storagePath: { not: null },
      } as any,
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!upload) return res.status(409).json({ message: 'Nenhum PDF assinado pendente para recusar.' });

    const user = (req as any).user;
    const now = new Date();
    const document = await prisma.documentRecord.update({
      where: { id: upload.id },
      data: {
        status: 'REJECTED',
        title: `PDF assinado recusado - contrato #${contract.id}`,
        metadata: {
          ...(upload.metadata ?? {}),
          source: upload.metadata?.source || 'manual-govbr-sequential-upload',
          provider: 'govbr-manual',
          deprecatedAt: now.toISOString(),
          chainStatus: 'REJECTED',
          reviewedAt: now.toISOString(),
          reviewNote: note,
          reviewedBy: user?.displayName || user?.username || `user:${user?.id ?? 'unknown'}`,
          reviewedByUserId: user?.id ?? null,
        },
      } as any,
    });

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_SIGNED_MANUAL_REJECTED',
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      data: {
        contractId: contract.id,
        quoteId: contract.quoteId,
        documentId: document.id,
        provider: 'govbr-manual',
        actorUserId: user?.id ?? null,
        actorName: user?.displayName || user?.username || null,
        note,
      },
    });

    const updated = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    res.json({ contract: updated ? await withPortalStatus(updated) : null, document: publicDocument(document) });
  } catch (error: any) {
    console.error('Manual signature reject error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_SIGNED_UPLOAD_REJECTED' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao recusar assinatura manual.' });
  }
});

router.post('/:id/pdf', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    await refreshContractOfficialHtml(id);
    const document = await generateContractApprovedPdf(prisma, id);
    res.status(201).json({ document: publicDocument(document) });
  } catch (error: any) {
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao gerar PDF do contrato.' });
  }
});

router.get('/:id/pdf/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({ where: { id }, select: { status: true, signedAt: true } } as any);
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    const document = await findPreferredContractPdf(prisma, id, documentRecordNamingInclude);
    if (!document) return res.status(404).json({ message: 'Nenhum PDF de contrato disponível para download.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'PDF registrado sem arquivo local para download protegido.' });
    await fs.access(fullPath);

    await recordActivityEvent(prisma, {
      type: 'DOCUMENT_DOWNLOADED',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, kind: document.kind, quoteId: document.quoteId ?? null, contractId: id },
    });

    res.setHeader('Content-Type', document.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download contract PDF error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar PDF do contrato.' });
  }
});

router.get('/:id/form-response', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const { contract, response, document } = await getContractFormResponseContext(id);
    let snapshot = buildContractFormResponseSnapshot(contract, response);
    let source = 'lead-data';

    if (document?.storagePath) {
      const fullPath = resolveDocumentPath(document.storagePath);
      if (fullPath) {
        try {
          const raw = await fs.readFile(fullPath, 'utf8');
          snapshot = JSON.parse(raw);
          source = 'private-document';
        } catch {
          source = 'lead-data';
        }
      }
    }

    res.setHeader('Cache-Control', 'no-store, private');
    res.json({
      response: snapshot,
      source,
      document: document ? publicDocument(document) : null,
    });
  } catch (error: any) {
    console.error('Get contract form response error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_FORM_RESPONSE_JSON' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.get('/:id/form-response/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const { contract, response, document: currentDocument } = await getContractFormResponseContext(id);
    let document = currentDocument;
    let fullPath = document?.storagePath ? resolveDocumentPath(document.storagePath) : null;
    if (fullPath) {
      try {
        await fs.access(fullPath);
      } catch {
        fullPath = null;
      }
    }

    if (!document || !fullPath) {
      const saved = await saveContractFormResponseDocument(prisma, contract, response);
      document = saved.document;
      fullPath = resolveDocumentPath(document.storagePath);
    }

    if (!document || !fullPath) return res.status(409).json({ message: 'Arquivo privado das respostas indisponível.' });

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_FORM_RESPONSE_DOWNLOADED',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, contractId: id, quoteId: document.quoteId ?? null },
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download contract form response error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_FORM_RESPONSE_JSON' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.get('/:id/signature/status', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    const richContract = await withPortalStatus(contract);
    if (!zapSignActionsEnabled()) {
      return res.json({ contract: richContract, signature: null, message: 'ZapSign API desativado no momento. Use o fluxo manual gov.br.' });
    }
    const providerDocumentId = richContract.signature?.providerDocumentId;

    if (providerDocumentId && !contract.signedAt && richContract.signature?.provider === 'zapsign') {
      const status = await getZapSignDocumentStatus(providerDocumentId);
      const secret = getZapSignConfig().webhookSecret;
      await handleZapSignWebhook(
        prisma,
        {
          event_type: status.status === 'SIGNED' ? 'doc_signed' : 'status_check',
          token: providerDocumentId,
          status: status.rawStatus || status.status,
        },
        secret ? { 'x-zapsign-webhook-secret': secret } : req.headers,
      );
    }

    const updated = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    res.json({ contract: updated ? await withPortalStatus(updated) : null });
  } catch (error: any) {
    console.error('Get ZapSign signature status error:', error);
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    res.json({ contract: withOfficialContractHtml(contract) });
  } catch (error) {
    console.error('Get contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id/form-response/pdf', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const { contract, response } = await getContractFormResponseContext(id);
    const { document } = await generateContractFormResponsePdf(prisma, contract, response);
    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'PDF privado das respostas indisponível.' });
    await fs.access(fullPath);

    await recordActivityEvent(prisma, {
      type: 'CONTRACT_FORM_RESPONSE_PDF_DOWNLOADED',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: { documentId: document.id, contractId: id, quoteId: document.quoteId ?? null, kind: document.kind },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Download contract form response PDF error:', sanitizedRouteError(error, { contractId: id, documentKind: 'CONTRACT_FORM_RESPONSE_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao gerar PDF das respostas.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { status, contentHtml } = req.body ?? {};
  try {
    const current = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } } },
    } as any);
    if (!current) return res.status(404).json({ message: 'Contrato não encontrado.' });

    const nextStatus = typeof status === 'string' ? status.trim().toUpperCase() : undefined;
    const isSignedOrLocked = Boolean(current.signedAt) || current.status === 'SIGNED' || current.status === 'LOCKED';
    const wantsContentChange = typeof contentHtml === 'string' && contentHtml !== current.contentHtml;
    const wantsStatusChange = Boolean(nextStatus && nextStatus !== current.status);
    if (isSignedOrLocked && (wantsContentChange || wantsStatusChange)) {
      return res.status(409).json({ message: 'Contrato assinado não pode ser alterado.' });
    }
    if (wantsContentChange && current.status !== 'DRAFT') {
      const signatureRequest = await prisma.activityEvent.findFirst({
        where: {
          type: 'SIGNATURE_REQUEST_CREATED',
          data: { path: ['contractId'], equals: current.id },
        } as any,
        select: { id: true },
      } as any);
      if (signatureRequest) {
        return res.status(409).json({ message: 'Contrato enviado para assinatura não pode ter conteúdo alterado.' });
      }
    }
    if (nextStatus === 'SIGNED' && !current.signedAt) {
      return res.status(409).json({ message: 'Contrato só pode ser marcado como assinado pelo fluxo de assinatura.' });
    }
    const releaseAutomationKey = isPortfolioSessionContract(current) ? 'PORTFOLIO_CONTRACT_APPROVED_RELEASE_PORTAL' : 'CONTRACT_APPROVED_RELEASE_PORTAL';
    if (nextStatus === 'SENT') {
      if (!(await isAutomationEnabled(prisma, releaseAutomationKey))) {
        await logAutomation(prisma, {
          key: releaseAutomationKey,
          status: 'SKIPPED',
          message: isPortfolioSessionContract(current)
            ? 'Liberação automática do portal de Ensaio de Portfólio desligada pela admin.'
            : 'Liberação automática do portal privado desligada pela admin.',
          leadId: current.leadId ?? null,
          clientId: current.clientId ?? null,
          data: { contractId: current.id, quoteId: current.quoteId },
        });
        return res.status(409).json({ message: 'Automação de liberação do portal privado está desligada.' });
      }
      const warnings = buildContractWarnings(current.quote);
      if (warnings.length) {
        return res.status(409).json({
          message: `Contrato incompleto para envio. Revise: ${warnings.join(', ')}.`,
          missingFields: warnings,
        });
      }
    }

    const renderedForSend = nextStatus === 'SENT' && typeof contentHtml !== 'string'
      ? await renderTemplateForContract(
          prisma,
          isPortfolioSessionContract(current) ? CONTRACT_TEMPLATE_PORTFOLIO : CONTRACT_TEMPLATE_SERVICE,
          current.quote,
          current,
        )
      : null;
    const updated = await prisma.contract.update({
      where: { id },
      data: {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(nextStatus === 'SENT'
          ? { contentHtml: typeof contentHtml === 'string' ? contentHtml : renderedForSend?.html ?? current.contentHtml }
          : typeof contentHtml === 'string'
            ? { contentHtml }
            : {}),
      } as any,
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    if (nextStatus === 'CANCELLED') {
      await recordActivityEvent(prisma, {
        type: 'CONTRACT_CANCELLED',
        leadId: updated.leadId ?? null,
        clientId: updated.clientId ?? null,
        data: { contractId: updated.id, quoteId: updated.quoteId },
      });
    }
    if (nextStatus === 'SENT') {
      await prisma.$transaction(async (tx: any) => {
        if (updated.quote?.lead) {
          await upsertLeadContractForm(tx, updated.quote.lead, updated.quoteId, updated.id, {
            status: 'contract_generated',
            reviewedAt: new Date().toISOString(),
            missingFields: [],
          });
        }
        await recordActivityEvent(tx, {
          type: 'CONTRACT_FORM_REVIEWED',
          leadId: updated.leadId ?? null,
          clientId: updated.clientId ?? null,
          data: { contractId: updated.id, quoteId: updated.quoteId },
        });
        await recordActivityEvent(tx, {
          type: 'CONTRACT_DRAFT_GENERATED_FROM_FORM',
          leadId: updated.leadId ?? null,
          clientId: updated.clientId ?? null,
          data: { contractId: updated.id, quoteId: updated.quoteId },
        });
        await recordActivityEvent(tx, {
          type: 'CONTRACT_APPROVED_BY_ADMIN',
          leadId: updated.leadId ?? null,
          clientId: updated.clientId ?? null,
          data: { contractId: updated.id, quoteId: updated.quoteId },
        });
        await logAutomation(tx, {
          key: isPortfolioSessionContract(updated) ? 'PORTFOLIO_CONTRACT_APPROVED_RELEASE_PORTAL' : 'CONTRACT_APPROVED_RELEASE_PORTAL',
          status: 'RUN',
          message: isPortfolioSessionContract(updated)
            ? 'Contrato de Ensaio de Portfólio aprovado e portal liberado sem pagamento contratual.'
            : 'Contrato aprovado e portal privado liberado.',
          leadId: updated.leadId ?? null,
          clientId: updated.clientId ?? null,
          data: { contractId: updated.id, quoteId: updated.quoteId },
        });
      });
      if (renderedForSend) await recordContractTemplateSnapshot(updated, renderedForSend);
      await createAutomationTaskIfEnabled(prisma, releaseAutomationKey, {
        kind: 'FOLLOW_UP',
        dueAt: new Date(),
        title: `Portal privado liberado: contrato #${updated.id}`,
        body: isPortfolioSessionContract(updated)
          ? 'Acompanhar assinatura, pré-reserva e galeria de escolha. Pagamento contratual não se aplica.'
          : 'Acompanhar assinatura, pagamento e pré-reserva pelo portal privado.',
        leadId: updated.leadId ?? null,
        clientId: updated.clientId ?? null,
        metadata: { contractId: updated.id, quoteId: updated.quoteId },
      });
      if (isPortfolioSessionContract(updated)) {
        await notifyPortfolioContractAdmin(prisma, updated, 'approved');
      } else {
        await notifyContractApprovedToAdmin(prisma, updated);
      }
      await notifyContractApproved(prisma, updated);
    }
    res.json({ contract: await withPortalStatus(updated) });
  } catch (error) {
    console.error('Update contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const current = await prisma.contract.findUnique({ where: { id } } as any);
    if (!current) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (current.signedAt || current.status === 'SIGNED' || current.status === 'LOCKED') {
      return res.status(409).json({ message: 'Contrato assinado não pode ser alterado.' });
    }

    const contract = await prisma.contract.update({
      where: { id },
      data: { status: 'CANCELLED' } as any,
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'CONTRACT_CANCELLED',
      leadId: contract.leadId ?? null,
      clientId: contract.clientId ?? null,
      data: { contractId: contract.id, quoteId: contract.quoteId, reason: 'admin_archive' },
    });
    res.json({ contract: await withPortalStatus(contract) });
  } catch (error) {
    console.error('Archive contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const current = await prisma.contract.findUnique({ where: { id } } as any);
    if (!current) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (current.signedAt || current.status === 'SIGNED' || current.status === 'LOCKED') {
      return res.status(409).json({ message: 'Contrato assinado/travado não pode voltar para rascunho.' });
    }
    const contract = await prisma.contract.update({
      where: { id },
      data: { status: 'DRAFT' } as any,
      include: { quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'CONTRACT_RESTORED',
      leadId: contract.leadId ?? null,
      clientId: contract.clientId ?? null,
      data: { contractId: contract.id, quoteId: contract.quoteId },
    });
    res.json({ contract: await withPortalStatus(contract) });
  } catch (error) {
    console.error('Restore contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const contract = await prisma.contract.findUnique({ where: { id }, include: { payments: true, gallery: true } } as any);
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.signedAt || contract.status === 'SIGNED' || contract.status === 'LOCKED') {
      return res.status(409).json({ message: 'Contrato assinado/travado deve ser mantido por obrigação operacional/legal.' });
    }
    if (contract.status !== 'DRAFT' || (contract.payments ?? []).length > 0 || contract.gallery) {
      return res.status(409).json({ message: 'Apenas contrato DRAFT sem pagamento e sem galeria pode ser excluído. Cancele/arquive este contrato.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    await recordActivityEvent(prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      leadId: contract.leadId ?? null,
      clientId: contract.clientId ?? null,
      data: { entity: 'Contract', id: contract.id, quoteId: contract.quoteId },
    });
    await prisma.contract.delete({ where: { id } } as any);
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/duplicate', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const original = await prisma.contract.findUnique({
      where: { id },
      include: { quote: { include: { client: true, lead: true, items: true } } } as any,
    });
    if (!original) return res.status(404).json({ message: 'Contrato não encontrado.' });

    // Need a fresh quote to attach the duplicate contract to (contracts require unique quoteId)
    const originalQuote = original.quote as any;
    const items = (originalQuote.items ?? []).map((i: any) => ({
      name: i.name,
      description: i.description ?? null,
      kind: i.kind ?? null,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      isOptional: i.isOptional,
      isSelected: i.isSelected,
    }));

    const subtotalCents = originalQuote.subtotalCents ?? 0;
    const discountCents = originalQuote.discountCents ?? 0;
    const totalCents = originalQuote.totalCents ?? 0;

    const newQuote = await prisma.quote.create({
      data: {
        leadId: originalQuote.leadId ?? null,
        clientId: originalQuote.clientId ?? null,
        currency: originalQuote.currency ?? 'BRL',
        notes: originalQuote.notes ? `[Cópia] ${originalQuote.notes}` : null,
        status: 'DRAFT',
        subtotalCents,
        discountCents,
        totalCents,
        items: { create: items },
      } as any,
    });

    const copy = await prisma.contract.create({
      data: {
        accessToken: token(),
        quoteId: newQuote.id,
        clientId: original.clientId ?? null,
        leadId: original.leadId ?? null,
        contentHtml: original.contentHtml,
        status: 'DRAFT',
      } as any,
      include: {
        quote: { include: { client: true, lead: true, items: true } },
        payments: true,
        gallery: true,
      } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'CONTRACT_DUPLICATED',
        leadId: copy.leadId ?? null,
        clientId: copy.clientId ?? null,
        data: { originalContractId: id, newContractId: copy.id },
      } as any,
    });

    res.json({ contract: withOfficialContractHtml(copy) });
  } catch (error) {
    console.error('Duplicate contract error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
