import fs from 'fs/promises';
import path from 'path';
import { documentRecordNamingInclude, getDocumentDownloadFileName, resolveDocumentPath, documentsStorageRoot } from './documents.js';
import { maskEmailAddress, type EmailAttachment } from './emailService.js';
import { recordActivityEvent } from './workflow.js';

type PrismaLike = any;

export const MAX_EMAIL_PDF_ATTACHMENT_BYTES = 10 * 1024 * 1024;

type AttachDocumentPdfInput = {
  prisma: PrismaLike;
  documentId: number | null | undefined;
  expectedType: string | string[];
  relatedContractId?: number | null;
  relatedGalleryId?: number | null;
  relatedClientId?: number | null;
  relatedQuoteId?: number | null;
  emailType?: string | null;
  recipient?: string | string[] | null;
  maxBytes?: number;
};

const toNumberOrNull = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const normalizeExpectedTypes = (value: string | string[]) => (Array.isArray(value) ? value : [value]).filter(Boolean);

const safeFileName = (value: unknown, fallback: string) => {
  const raw = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  const clean = path
    .basename(raw)
    .replace(/[^\w.\-() ]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return /\.pdf$/i.test(clean) ? clean : `${clean || fallback}.pdf`;
};

const maskedRecipients = (value: string | string[] | null | undefined) => {
  const recipients = (Array.isArray(value) ? value : value ? [value] : []).map(maskEmailAddress).filter(Boolean);
  return recipients.length === 1 ? recipients[0] : recipients;
};

const auditAttachmentSkip = async (
  prisma: PrismaLike,
  input: AttachDocumentPdfInput,
  document: any,
  status: string,
  reason: string,
) =>
  recordActivityEvent(prisma, {
    type: 'EMAIL_ATTACHMENT_SKIPPED',
    leadId: document?.leadId ?? null,
    clientId: document?.clientId ?? input.relatedClientId ?? null,
    data: {
      emailType: input.emailType ?? null,
      recipientMasked: maskedRecipients(input.recipient),
      documentType: document?.kind ?? normalizeExpectedTypes(input.expectedType)[0] ?? null,
      documentId: document?.id ?? input.documentId ?? null,
      status,
      reason,
    },
  });

export const attachDocumentPdf = async (input: AttachDocumentPdfInput) => {
  const documentId = toNumberOrNull(input.documentId);
  const expectedTypes = normalizeExpectedTypes(input.expectedType);
  if (!documentId || !expectedTypes.length) return { attachments: [] as EmailAttachment[], document: null, skippedReason: 'missing_document_id' };

  const document = await input.prisma.documentRecord.findUnique({ where: { id: documentId }, include: documentRecordNamingInclude } as any);
  if (!document) return { attachments: [] as EmailAttachment[], document: null, skippedReason: 'document_not_found' };

  const fail = async (reason: string, status = 'skipped_invalid_document') => {
    await auditAttachmentSkip(input.prisma, input, document, status, reason);
    return { attachments: [] as EmailAttachment[], document, skippedReason: reason };
  };

  if (!expectedTypes.includes(String(document.kind))) return fail('unexpected_type');
  if (document.mimeType && document.mimeType !== 'application/pdf') return fail('unexpected_mime_type');
  if (input.relatedContractId != null && Number(document.contractId) !== Number(input.relatedContractId)) return fail('contract_mismatch');
  if (input.relatedGalleryId != null && Number(document.galleryId) !== Number(input.relatedGalleryId)) return fail('gallery_mismatch');
  if (input.relatedQuoteId != null && Number(document.quoteId) !== Number(input.relatedQuoteId)) return fail('quote_mismatch');
  if (input.relatedClientId != null && Number(document.clientId) !== Number(input.relatedClientId)) return fail('client_mismatch');

  const fullPath = resolveDocumentPath(document.storagePath);
  if (!fullPath) return fail('missing_private_storage');

  const relativeToRoot = path.relative(documentsStorageRoot, fullPath);
  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) return fail('outside_private_documents');

  let stats;
  try {
    stats = await fs.stat(fullPath);
  } catch {
    return fail('file_not_found');
  }
  if (!stats.isFile()) return fail('not_a_file');
  if (stats.size <= 0) return fail('empty_file');

  const maxBytes = input.maxBytes ?? MAX_EMAIL_PDF_ATTACHMENT_BYTES;
  if (stats.size > maxBytes) return fail('too_large', 'skipped_too_large');

  const filename = safeFileName(getDocumentDownloadFileName(document), `${String(document.kind).toLowerCase()}-${document.id}.pdf`);
  return {
    attachments: [{ filename, path: fullPath, contentType: 'application/pdf' }] as EmailAttachment[],
    document,
    skippedReason: null,
  };
};
