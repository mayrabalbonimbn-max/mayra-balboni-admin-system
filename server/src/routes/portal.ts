import express from 'express';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import multer from 'multer';
import { createRequire } from 'module';
import { privateUploadsDir } from './galleries.js';
import { prisma } from '../lib/prisma.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { cleanString, cleanToken } from '../lib/validation.js';
import { hasLocalUpload } from '../lib/media.js';
import { createSignatureRequest } from '../services/signatureProvider.js';
import { getZapSignConfig, getZapSignDocumentStatus, handleZapSignWebhook } from '../services/zapSign.js';
import { buildOrderNsu, checkPaymentStatus, createInfinitePayCheckout, getInfinitePayConfig } from '../services/paymentProvider.js';
import { applyInfinitePayPaymentUpdate } from '../services/paymentSettlement.js';
import { recordActivityEvent } from '../services/workflow.js';
import { createAutomationTaskIfEnabled, isAutomationEnabled, logAutomation } from '../services/automation.js';
import { addDateKeyDays, dateTimeInSaoPaulo, defaultEndFor, generateAvailabilitySlots, hasScheduleConflict, isTimeAvailable, normalizeRange, saoPauloDateKey } from '../services/scheduling.js';
import { documentRecordNamingInclude, ensureAppointmentPdf, findPreferredContractPdf, getDocumentDownloadFileName, publicDocument, resolveDocumentPath, storeSequentialManualContractUpload } from '../services/documents.js';
import { isPortfolioSessionContract } from '../services/portfolioSession.js';
import { notifyAppointmentDate, notifyClientSignedUploadReceived, notifyGallerySelectionSubmitted } from '../services/emailNotifications.js';

const router = express.Router();
const require = createRequire(import.meta.url);
const { ZipArchive } = require('archiver') as any;
const portalTokenBucketKey = (req: express.Request) => {
  const forwardedFor = req.headers['x-forwarded-for'];
  const ip = typeof forwardedFor === 'string' && forwardedFor.trim() ? forwardedFor.split(',')[0].trim() : req.socket.remoteAddress || 'unknown';
  const accessToken = cleanToken(req.params.accessToken) || 'unknown-token';
  return `${ip}:${accessToken}`;
};
const portalLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, keyPrefix: 'portal-public' });
const portalImageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  keyPrefix: 'portal-preview',
  keyGenerator: portalTokenBucketKey,
});
const portalDownloadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'portal-download', keyGenerator: portalTokenBucketKey });
const portalMutationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'portal-mutation' });
const privateUploadsRoot = path.resolve(privateUploadsDir);
const sanitizedRouteError = (error: any, context: Record<string, any> = {}) => ({
  ...context,
  statusCode: Number(error?.statusCode || error?.status || 500),
  code: typeof error?.code === 'string' ? error.code : undefined,
  name: typeof error?.name === 'string' ? error.name : undefined,
});
const zapSignActionsEnabled = () =>
  process.env.SIGNATURE_MODE === 'zapsign' || process.env.ZAPSIGN_ACTIONS_ENABLED === 'true';
const signedPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
});

const isPdfUpload = (file: Express.Multer.File | undefined) =>
  Boolean(
    file?.buffer?.length &&
      file.buffer.subarray(0, 5).toString('utf8') === '%PDF-' &&
      /\.pdf$/i.test(file.originalname || '') &&
      ['application/pdf', 'application/octet-stream', 'binary/octet-stream'].includes(String(file.mimetype || '').toLowerCase()),
  );

const ensurePdfFileName = (value: any, fallback = 'contrato.pdf') => {
  const clean = String(value || fallback)
    .trim()
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ') || fallback;
  return /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`;
};

const parseDate = (value: any) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
};

const portalAvailabilityRange = (startValue: any, endValue: any) => {
  if (startValue || endValue) return normalizeRange(startValue, endValue, 75);
  const startKey = addDateKeyDays(saoPauloDateKey(new Date()), 1);
  const endKey = addDateKeyDays(startKey, 75);
  return {
    start: dateTimeInSaoPaulo(startKey, '00:00'),
    end: dateTimeInSaoPaulo(endKey, '24:00'),
  };
};

const baseUrlFrom = (req: express.Request) => `${req.protocol}://${req.get('host')}`;

const DEFAULT_PUBLIC_ORIGIN = 'https://mayrabalboni.com.br';

const httpsOriginFrom = (value?: string | null) => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
};

const httpsUrlFrom = (value?: string | null) => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

const infinitePayPublicOrigin = () => {
  const config = getInfinitePayConfig();
  return httpsOriginFrom(config.redirectUrl) || httpsOriginFrom(config.webhookUrl) || DEFAULT_PUBLIC_ORIGIN;
};

const infinitePayRedirectUrl = (accessToken: string) => `${infinitePayPublicOrigin()}/contrato/${encodeURIComponent(accessToken)}`;

const infinitePayWebhookUrl = () => {
  const config = getInfinitePayConfig();
  return httpsUrlFrom(config.webhookUrl) || `${infinitePayPublicOrigin()}/api/webhooks/infinitepay`;
};

const firstQueryString = (...values: any[]) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const found = value.find((item) => typeof item === 'string' && item.trim());
      if (found) return found.trim();
    }
  }
  return null;
};

const eventData = (event: any) => {
  const data = event?.data;
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
};

const validDocumentStatusWhere = { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] };
const finalSignedWhere = [
  { kind: 'CONTRACT_SIGNED_PDF', metadata: { path: ['provider'], equals: 'govbr-manual' } },
  { kind: 'CONTRACT_SIGNED_PDF', status: { in: ['FULLY_SIGNED_PENDING_ADMIN_REVIEW', 'SIGNED_VALIDATED'] } },
  { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING' },
  { kind: 'CONTRACT_SIGNED_UPLOAD_REJECTED' },
];

const serializeManualSignatureDocuments = (studioDocument: any, clientDocument: any, witnessDocument: any = null, finalDocument: any = null) => {
  const studioMetadata = eventData({ data: studioDocument?.metadata });
  const clientMetadata = eventData({ data: clientDocument?.metadata });
  const witnessMetadata = eventData({ data: witnessDocument?.metadata });
  const finalMetadata = eventData({ data: finalDocument?.metadata });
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
    fileName: finalDocument ? ensurePdfFileName(finalMetadata.originalName || finalDocument?.fileName, 'contrato-assinado.pdf') : null,
    uploadedAt: finalMetadata.uploadedAt || finalDocument?.createdAt || null,
    reviewedAt: reviewMetadata.reviewedAt || null,
    reviewNote: reviewMetadata.reviewNote || null,
    studioDocumentId: studioDocument?.id ?? null,
    studioFileName: studioDocument ? ensurePdfFileName(studioMetadata.originalName || studioDocument?.fileName, 'contrato-assinado-pela-mayra.pdf') : null,
    studioUploadedAt: studioMetadata.uploadedAt || studioDocument?.createdAt || null,
    clientDocumentId: clientDocument?.id ?? null,
    clientFileName: clientDocument ? ensurePdfFileName(clientMetadata.originalName || clientDocument?.fileName, 'contrato-assinado-cliente.pdf') : null,
    clientUploadedAt: clientMetadata.uploadedAt || clientDocument?.createdAt || null,
    witnessDocumentId: witnessDocument?.id ?? null,
    witnessFileName: witnessDocument ? ensurePdfFileName(witnessMetadata.originalName || witnessDocument?.fileName, 'contrato-assinado-testemunha.pdf') : null,
    witnessUploadedAt: witnessMetadata.uploadedAt || witnessDocument?.createdAt || null,
    finalDocumentId: finalDocument?.id ?? null,
    finalFileName: finalDocument ? ensurePdfFileName(finalMetadata.originalName || finalDocument?.fileName, 'contrato-final-assinado.pdf') : null,
    finalUploadedAt: finalMetadata.uploadedAt || finalDocument?.createdAt || null,
    currentBaseDocumentId: finalDocument?.id ?? clientDocument?.id ?? witnessDocument?.id ?? studioDocument?.id ?? null,
    canUpload: Boolean(studioDocument) && !finalDocument,
    canUploadClient: Boolean(studioDocument) && !clientDocument && !finalDocument,
    canUploadWitness: Boolean(studioDocument) && !witnessDocument && !finalDocument,
    canUploadFinal: Boolean(studioDocument) && !finalDocument,
  };
};

const safeWidth = (value: any) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1200;
  return Math.max(320, Math.min(2400, Math.floor(n)));
};

const finalGalleryStatuses = new Set(['FINAL_PUBLISHED', 'FINAL_VIEWED', 'FINAL_DOWNLOADED', 'COMPLETED']);

const sanitizeDownloadName = (value: unknown, fallback: string) => {
  const raw = cleanString(value, 180) || fallback;
  const base = path
    .basename(raw)
    .split('')
    .map((char) => (char.charCodeAt(0) < 32 ? '-' : char))
    .join('')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return base || fallback;
};

const slugPart = (value: unknown, fallback: string) => {
  const raw = cleanString(value, 120)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return raw || fallback;
};

const photoDisplaySource = (photo: any) =>
  photo?.originalName ||
  photo?.originalFileName ||
  photo?.filename ||
  photo?.displayName ||
  photo?.url;

const photoDownloadName = (photo: any, index = 0) => {
  const fallbackExt = path.extname(String(photo?.url || '')) || '.jpg';
  const fallback = `Foto ${photo?.id ?? String(index + 1).padStart(3, '0')}${fallbackExt}`;
  return sanitizeDownloadName(photoDisplaySource(photo), fallback);
};

const resolvePrivatePhotoPath = (photo: any) => {
  const filePath = path.resolve(privateUploadsRoot, String(photo?.url || ''));
  if (!filePath.startsWith(`${privateUploadsRoot}${path.sep}`)) return null;
  return filePath;
};

const webImageContentType = (filePath: string) => {
  const ext = path.extname(filePath).toLowerCase();
  if (['.jpg', '.jpeg', '.jfif', '.pjpeg', '.pjp'].includes(ext)) return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return null;
};

const sendPrivatePhotoPreview = async (req: express.Request, res: express.Response, photo: any) => {
  const filePath = resolvePrivatePhotoPath(photo);
  if (!filePath) return res.status(400).json({ message: 'Arquivo inválido.' });
  if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'Arquivo não encontrado.' });

  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch {
    return res.status(403).json({ message: 'Arquivo sem permissão de leitura.' });
  }

  try {
    const width = safeWidth(req.query.width);
    const buffer = await sharp(filePath, { failOn: 'none' }).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (error) {
    const contentType = webImageContentType(filePath);
    if (!contentType) return res.status(415).json({ message: 'Formato não suportado para preview.' });
    console.warn('Portal preview transform fallback:', sanitizedRouteError(error, { photoId: photo?.id, route: 'portal-preview' }));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(filePath);
  }
};

const isFinalGalleryDownloadAllowed = (gallery: any) =>
  Boolean(gallery?.isUnlocked) && Boolean(gallery?.downloadEnabled) && finalGalleryStatuses.has(String(gallery?.status || ''));

const finalDownloadablePhotos = (gallery: any) =>
  (gallery?.photos ?? []).filter((photo: any) => String(photo.kind || '').toUpperCase() === 'FINAL' && Boolean(photo.downloadable));

const streamFinalGalleryZip = async (res: express.Response, gallery: any, photos: any[]) => {
  const clientPart = slugPart(gallery?.client?.name, `cliente-${gallery?.id || 'galeria'}`);
  const titlePart = slugPart(gallery?.title, '');
  const zipName = `galeria-final-${[clientPart, titlePart].filter(Boolean).join('-')}.zip`;
  const entries: Array<{ filePath: string; entryName: string }> = [];
  const usedNames = new Set<string>();
  const missingPhotoIds: number[] = [];

  photos.forEach((photo: any, index: number) => {
    const filePath = resolvePrivatePhotoPath(photo);
    if (!filePath) {
      missingPhotoIds.push(Number(photo?.id));
      return;
    }
    try {
      const stats = fs.statSync(filePath);
      fs.accessSync(filePath, fs.constants.R_OK);
      if (!stats.isFile()) {
        missingPhotoIds.push(Number(photo?.id));
        return;
      }
    } catch {
      missingPhotoIds.push(Number(photo?.id));
      return;
    }
    const parsed = path.parse(photoDownloadName(photo, index));
    let entryName = `${parsed.name}${parsed.ext}`;
    let suffix = 2;
    while (usedNames.has(entryName.toLowerCase())) {
      entryName = `${parsed.name}-${suffix}${parsed.ext}`;
      suffix += 1;
    }
    usedNames.add(entryName.toLowerCase());
    entries.push({ filePath, entryName });
  });

  if (missingPhotoIds.length) {
    res.status(409).json({ message: 'Há fotos finais sem arquivo disponível. Verifique os arquivos antes de baixar o ZIP.' });
    return false;
  }

  if (!entries.length) {
    res.status(404).json({ message: 'Nenhum arquivo final disponível para download.' });
    return false;
  }

  const archive = new ZipArchive({ zlib: { level: 0 } });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  archive.pipe(res);
  entries.forEach((entry) => archive.file(entry.filePath, { name: entry.entryName }));

  await new Promise<void>((resolve, reject) => {
    archive.on('error', reject);
    res.on('close', resolve);
    archive.finalize().then(resolve).catch(reject);
  });
  return true;
};

const cleanAccessCredential = (value: unknown) => cleanString(value, 160).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase();

const computeOrderTotals = (items: Array<{ quantity: number; unitPriceCents: number }>, discountCents: number) => {
  const subtotalCents = items.reduce((sum, item) => {
    const qty = Number.isFinite(item.quantity) ? item.quantity : 0;
    const price = Number.isFinite(item.unitPriceCents) ? item.unitPriceCents : 0;
    return sum + Math.max(0, qty) * Math.max(0, price);
  }, 0);
  const safeDiscount = Math.max(0, discountCents || 0);
  const totalCents = Math.max(0, subtotalCents - safeDiscount);
  return { subtotalCents, discountCents: safeDiscount, totalCents };
};

const PAYMENT_PIX_CASH = 'PIX à vista — 5% de desconto';
const PAYMENT_PIX_SPLIT = 'PIX parcelado — 50% + 50%';
const PAYMENT_CREDIT_CARD = 'Cartão de crédito — valor total na reserva';

const normalizeSearchText = (value: any) =>
  cleanString(value, 1200).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const normalizePaymentMethod = (method: any) => {
  const normalized = normalizeSearchText(method);
  if (!normalized) return '';
  if (normalized.includes('vista')) return PAYMENT_PIX_CASH;
  if (normalized.includes('parcelado') || normalized.includes('50') || normalized.includes('dividido')) return PAYMENT_PIX_SPLIT;
  if (normalized.includes('cartao') || normalized.includes('credito')) return PAYMENT_CREDIT_CARD;
  return '';
};

const inferContractPaymentMethod = (paymentData: any, serviceData: any) => {
  const rawMethod = paymentData.method || serviceData.paymentMethod || '';
  const explicit = normalizePaymentMethod(rawMethod);
  if (explicit) return explicit;
  const remainingCents = parseMoneyCents(paymentData.remainingValue || serviceData.remainingValue);
  const discountCents = parseMoneyCents(paymentData.discountValue || serviceData.discountValue);
  const haystack = normalizeSearchText([
    rawMethod,
    paymentData.conditions,
    serviceData.paymentConditions,
    serviceData.conditions,
  ].filter(Boolean).join(' '));
  if (haystack.includes('cartao') || haystack.includes('credito')) return PAYMENT_CREDIT_CARD;
  if (haystack.includes('pix') && remainingCents > 0) return PAYMENT_PIX_SPLIT;
  if (haystack.includes('pix') && (haystack.includes('vista') || discountCents > 0 || remainingCents === 0)) return PAYMENT_PIX_CASH;
  if (haystack.includes('parcelado') || haystack.includes('50') || haystack.includes('dividido') || remainingCents > 0) return PAYMENT_PIX_SPLIT;
  if (discountCents > 0) return PAYMENT_PIX_CASH;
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

const getContractFormResponse = (contract: any) => {
  const leadData = contract?.quote?.lead?.data ?? contract?.lead?.data ?? {};
  return leadData?.contractForms?.[String(contract?.quoteId)] || leadData?.contractFormResponse || null;
};

const resolveContractPaymentPlan = (contract: any) => {
  const form = getContractFormResponse(contract);
  const paymentData = form?.paymentData ?? {};
  const serviceData = form?.serviceConfirmation ?? {};
  const method = inferContractPaymentMethod(paymentData, serviceData);
  const quoteTotalCents = Math.max(0, Math.round(Number(contract?.quote?.totalCents || 0)));
  const originalCents =
    parseMoneyCents(paymentData.originalValue || serviceData.originalValue) ||
    quoteTotalCents ||
    parseMoneyCents(paymentData.totalValue || serviceData.approvedValue);
  const discountCents = method === PAYMENT_PIX_CASH ? Math.round(originalCents * 0.05) : 0;
  const finalCents = Math.max(0, originalCents - discountCents);
  const initialCents = method === PAYMENT_PIX_SPLIT ? Math.round(finalCents / 2) : finalCents;
  const remainingCents = method === PAYMENT_PIX_SPLIT ? Math.max(0, finalCents - initialCents) : 0;
  return {
    method,
    originalCents,
    discountCents,
    totalCents: finalCents,
    initialCents,
    remainingCents,
  };
};

const galleryStatusAllowsSelection = (status: string | null | undefined) =>
  ['SENT', 'VIEWED', 'SELECTION_STARTED', 'SELECTION_SUBMITTED', 'EXTRA_PAYMENT_PENDING', 'EXTRA_PAYMENT_PAID', 'READY_FOR_EDITING'].includes(
    String(status || '').toUpperCase()
  );

const galleryStatusAllowsFinalDownload = (status: string | null | undefined) =>
  ['FINAL_PUBLISHED', 'FINAL_VIEWED', 'FINAL_DOWNLOADED', 'DELIVERED', 'COMPLETED'].includes(String(status || '').toUpperCase());

const latestSelectionOrder = (gallery: any) => {
  const orders = Array.isArray(gallery.orders) ? gallery.orders : [];
  return orders.find((order: any) => (order.items ?? []).some((item: any) => item.photoId)) ?? null;
};

const getPortalContext = async (accessToken: string) => {
  const gallery = await prisma.clientGallery.findUnique({
    where: { accessToken },
    include: {
      client: true,
      contract: { include: { quote: { include: { items: true } }, payments: true } },
      photos: { orderBy: { order: 'asc' } },
      orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
    } as any,
  });
  if (!gallery) return null;

  const contractPaid = (gallery.contract?.payments ?? []).some((p: any) => p.status === 'PAID');
  const anyPaidOrderItems = new Set<number>();
  for (const order of gallery.orders ?? []) {
    const paid = (order.payments ?? []).some((p: any) => p.status === 'PAID') || order.status === 'PAID';
    if (!paid) continue;
    for (const item of order.items ?? []) {
      if (item.photoId) anyPaidOrderItems.add(item.photoId);
    }
  }

  gallery.photos = (gallery.photos ?? []).filter((photo: any) => hasLocalUpload(photo.url, privateUploadsRoot));

  return { gallery, contractPaid, anyPaidOrderItems };
};

const findGalleryAccess = async (credential: string) => {
  const code = cleanAccessCredential(credential);
  const token = cleanToken(credential);
  if (!code && !token) return null;
  return prisma.clientGallery.findFirst({
    where: {
      OR: [
        ...(token ? [{ accessToken: token }] : []),
        ...(code ? [{ accessCode: code }] : []),
      ],
    } as any,
    include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
  });
};

const portalPhotoUrl = (accessToken: string, photoId: number, action: 'preview' | 'download') =>
  `/api/portal/${accessToken}/photos/${photoId}/${action}`;

const serializeGalleryPortal = (ctx: any, req: express.Request) => {
  const gallery = ctx.gallery;
  const order = latestSelectionOrder(gallery);
  const paidExtraOrderIds = new Set<number>();
  for (const item of order?.items ?? []) {
    if (item.unitPriceCents > 0 && item.photoId) paidExtraOrderIds.add(item.photoId);
  }
  const paid = (order?.payments ?? []).some((payment: any) => payment.status === 'PAID') || order?.status === 'PAID';
  const includedCount = Math.max(0, Number(gallery.includedPhotosCount || 0));
  const extraPriceCents = Math.max(0, Number(gallery.extraPhotoPriceCents || 4000));
  const selectionPhotos = (gallery.photos ?? []).filter((p: any) => String(p.kind || 'SELECTION').toUpperCase() !== 'FINAL');
  const finalPhotos = (gallery.photos ?? []).filter((p: any) => String(p.kind || '').toUpperCase() === 'FINAL');
  const selectedIds = new Set<number>((order?.items ?? []).map((item: any) => item.photoId).filter(Boolean));
  const includedIds = new Set<number>();
  const extraIds = new Set<number>();
  for (const item of order?.items ?? []) {
    if (!item.photoId) continue;
    if (Number(item.unitPriceCents || 0) > 0) extraIds.add(item.photoId);
    else includedIds.add(item.photoId);
  }
  const finalPublished = galleryStatusAllowsFinalDownload(gallery.status);

  return {
    mode: 'gallery',
    gallery: {
      id: gallery.id,
      title: gallery.title,
      status: gallery.status || 'DRAFT',
      phase: gallery.phase || 'SELECTION',
      isUnlocked: gallery.isUnlocked,
      downloadEnabled: gallery.downloadEnabled,
      paid: Boolean(gallery.isUnlocked) || ctx.contractPaid,
      clientName: gallery.client?.name ?? null,
      includedPhotosCount: includedCount,
      extraPhotoPriceCents: extraPriceCents,
      promotionalText: cleanString(gallery.promotionalText, 500) || null,
      selectionSubmittedAt: gallery.selectionSubmittedAt,
      finalPublishedAt: gallery.finalPublishedAt,
      finalDownloadZipUrl: `/api/portal/${gallery.accessToken}/final/download.zip`,
      finalDownloadEnabled: finalPublished && Boolean(gallery.downloadEnabled) && Boolean(gallery.isUnlocked),
    },
    contract: gallery.contract
      ? {
          id: gallery.contract.id,
          accessToken: gallery.contract.accessToken,
          status: gallery.contract.status,
          signedAt: gallery.contract.signedAt,
          quote: {
            id: gallery.contract.quote?.id,
            currency: gallery.contract.quote?.currency,
            totalCents: gallery.contract.quote?.totalCents,
            items: (gallery.contract.quote?.items ?? []).filter((i: any) => i.isSelected !== false),
          },
          paid: ctx.contractPaid,
        }
      : null,
    selection: order
      ? {
          id: order.id,
          status: order.status,
          totalCents: order.totalCents,
          currency: order.currency,
          submittedAt: order.submittedAt ?? order.createdAt,
          observations: order.observations ?? '',
          selectedPhotoIds: [...selectedIds],
          includedPhotoIds: [...includedIds],
          extraPhotoIds: [...extraIds],
          extraPaid: paid,
          payment: (order.payments ?? [])[0]
            ? {
                id: order.payments[0].id,
                status: order.payments[0].status,
                amountCents: order.payments[0].amountCents,
                externalRef: order.payments[0].externalRef,
              }
            : null,
        }
      : null,
    photos: selectionPhotos.map((p: any, index: number) => ({
      id: p.id,
      favorite: Boolean(selectedIds.has(p.id) || p.favorite),
      previewUrl: portalPhotoUrl(gallery.accessToken, p.id, 'preview'),
      canDownload: false,
      kind: 'SELECTION',
      fileName: photoDownloadName(p, index),
      isIncluded: includedIds.has(p.id),
      isExtra: extraIds.has(p.id),
      extraPaid: paid && extraIds.has(p.id),
    })),
    finalPhotos: finalPhotos.map((p: any, index: number) => ({
      id: p.id,
      favorite: false,
      previewUrl: portalPhotoUrl(gallery.accessToken, p.id, 'preview'),
      downloadUrl: portalPhotoUrl(gallery.accessToken, p.id, 'download'),
      canDownload: finalPublished && Boolean(gallery.downloadEnabled) && Boolean(gallery.isUnlocked) && Boolean(p.downloadable),
      kind: 'FINAL',
      fileName: photoDownloadName(p, index),
    })),
    orders: (gallery.orders ?? []).map((o: any) => ({
      id: o.id,
      status: o.status,
      totalCents: o.totalCents,
      currency: o.currency,
      createdAt: o.createdAt,
    })),
  };
};

const getClosingPortalContext = async (accessToken: string, req?: express.Request) => {
  const contract = await prisma.contract.findUnique({
    where: { accessToken },
    include: {
      quote: { include: { client: true, lead: true, items: true } },
      payments: { orderBy: { createdAt: 'desc' } },
      gallery: true,
    } as any,
  });
  if (!contract) return null;

  const leadId = contract.leadId ?? contract.quote?.leadId ?? null;
  const clientId = contract.clientId ?? contract.quote?.clientId ?? null;

  let appointments: any[] = [];
  if (typeof leadId === 'number' && typeof clientId === 'number') {
    appointments = await prisma.$queryRawUnsafe(
      `
        SELECT *
        FROM "Appointment"
        WHERE "leadId" = $1 OR "clientId" = $2
        ORDER BY "startAt" DESC
        LIMIT 20
      `,
      leadId,
      clientId,
    );
  } else if (typeof leadId === 'number') {
    appointments = await prisma.$queryRawUnsafe(
      `
        SELECT *
        FROM "Appointment"
        WHERE "leadId" = $1
        ORDER BY "startAt" DESC
        LIMIT 20
      `,
      leadId,
    );
  } else if (typeof clientId === 'number') {
    appointments = await prisma.$queryRawUnsafe(
      `
        SELECT *
        FROM "Appointment"
        WHERE "clientId" = $1
        ORDER BY "startAt" DESC
        LIMIT 20
      `,
      clientId,
    );
  }
  const tentative = appointments.find((item: any) => item.status === 'TENTATIVE') ?? null;
  const confirmed = appointments.find((item: any) => item.status === 'CONFIRMED') ?? null;

  const events = await prisma.activityEvent.findMany({
    where: {
      OR: [
        ...(typeof leadId === 'number' ? [{ leadId }] : []),
        ...(typeof clientId === 'number' ? [{ clientId }] : []),
      ],
      type: { in: ['SIGNATURE_REQUEST_CREATED', 'SIGNATURE_PARTIAL_STATUS_UPDATED', 'PAYMENT_CHECKOUT_CREATED', 'CONTRACT_SIGNED_BY_PROVIDER', 'CONTRACT_SIGNED_BY_ZAPSIGN'] },
    } as any,
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  const contractEvents = events.filter((event: any) => eventData(event).contractId === contract.id);
  const signatureRequest = contractEvents.find((event: any) => event.type === 'SIGNATURE_REQUEST_CREATED');
  const signaturePartial = contractEvents.find((event: any) => event.type === 'SIGNATURE_PARTIAL_STATUS_UPDATED');
  const providerSignature = contractEvents.find((event: any) => event.type === 'CONTRACT_SIGNED_BY_ZAPSIGN' || event.type === 'CONTRACT_SIGNED_BY_PROVIDER');
  const paymentCheckout = contractEvents.find((event: any) => event.type === 'PAYMENT_CHECKOUT_CREATED');
  const paidPayment = (contract.payments ?? []).find((payment: any) => payment.status === 'PAID') ?? null;
  const pendingPayment = (contract.payments ?? []).find((payment: any) => payment.status === 'PENDING') ?? null;
  const studioSignatureDocument = await prisma.documentRecord.findFirst({
    where: { contractId: contract.id, kind: 'CONTRACT_STUDIO_SIGNED_PDF', status: validDocumentStatusWhere, storagePath: { not: null } } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const clientSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: contract.id,
      kind: 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF',
      status: validDocumentStatusWhere,
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const witnessSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: contract.id,
      kind: 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF',
      status: validDocumentStatusWhere,
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const finalSignatureDocument = await prisma.documentRecord.findFirst({
    where: {
      contractId: contract.id,
      OR: finalSignedWhere,
      storagePath: { not: null },
      status: validDocumentStatusWhere,
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);
  const currentAppointment = confirmed || tentative;
  const appointmentDocument = currentAppointment
    ? await prisma.documentRecord.findFirst({
        where: {
          contractId: contract.id,
          kind: confirmed ? 'APPOINTMENT_CONFIRMED_PDF' : 'APPOINTMENT_TENTATIVE_CONFIRMATION_PDF',
          status: { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] },
          storagePath: { not: null },
          metadata: { path: ['appointmentId'], equals: currentAppointment.id },
        } as any,
        include: documentRecordNamingInclude,
        orderBy: { createdAt: 'desc' },
      } as any)
    : null;

  return {
    contract,
    leadId,
    clientId,
    tentative,
    confirmed,
    paidPayment,
    pendingPayment,
    signatureRequest: signatureRequest ? eventData(signatureRequest) : null,
    signaturePartial: signaturePartial ? eventData(signaturePartial) : null,
    providerSignature: providerSignature ? eventData(providerSignature) : null,
    manualSignature: serializeManualSignatureDocuments(studioSignatureDocument, clientSignatureDocument, witnessSignatureDocument, finalSignatureDocument),
    contractPdf: await findPreferredContractPdf(prisma, contract.id, documentRecordNamingInclude),
    appointmentDocument,
    paymentCheckout: paymentCheckout ? eventData(paymentCheckout) : null,
    publicBaseUrl: req ? baseUrlFrom(req) : '',
  };
};

const serializePortalContractPdf = (document: any) => {
  if (!document) return null;
  const serialized = publicDocument(document);
  return {
    ...serialized,
    previewable: serialized.mimeType === 'application/pdf' && Boolean(serialized.downloadable),
    isStudioSigned: document.kind === 'CONTRACT_STUDIO_SIGNED_PDF' || document.kind === 'CONTRACT_MAYRA_SIGNED_PDF',
    isFinalSigned: document.kind === 'CONTRACT_SIGNED_PDF',
    isClientPending: ['CONTRACT_CLIENT_SIGNED_PENDING', 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF', 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF', 'CONTRACT_SIGNED_UPLOAD_PENDING'].includes(document.kind),
  };
};

const serializePortalAppointmentPdf = (document: any) => {
  if (!document) return null;
  const serialized = publicDocument(document);
  return {
    ...serialized,
    isConfirmed: document.kind === 'APPOINTMENT_CONFIRMED_PDF',
    isTentative: document.kind === 'APPOINTMENT_TENTATIVE_CONFIRMATION_PDF',
  };
};

const serializeClosingPortal = (ctx: any) => {
  const contract = ctx.contract;
  const portfolioSession = isPortfolioSessionContract(contract);
  const paymentPlan = resolveContractPaymentPlan(contract);
  const paid = Boolean(ctx.paidPayment);
  const appointmentConfirmed = Boolean(ctx.confirmed);
  const appointmentTentative = Boolean(ctx.tentative) && !appointmentConfirmed;
  const signatureStatus = contract.signedAt
    ? 'signed'
    : ctx.manualSignature?.status === 'FULLY_SIGNED_PENDING_ADMIN_REVIEW'
      ? 'pending_admin_validation'
      : ctx.manualSignature?.status === 'SIGNED_VALIDATED'
        ? 'signed'
      : ctx.manualSignature?.status === 'SIGNATURE_REJECTED'
        ? 'rejected'
        : ctx.manualSignature?.status === 'CLIENT_SIGNED_PENDING_WITNESS'
          ? 'witness_signature_pending'
          : ctx.manualSignature?.status === 'WITNESS_SIGNED_PENDING_CLIENT'
            ? 'client_signature_pending'
            : ctx.manualSignature?.status === 'STUDIO_SIGNED'
              ? 'signature_pending'
          : ctx.manualSignature?.status === 'STUDIO_SIGNATURE_PENDING'
            ? 'studio_signature_pending'
        : ctx.signatureRequest
      ? ctx.signatureRequest.status || 'requested'
      : 'not_started';
  const paymentStatus = portfolioSession ? 'NOT_APPLICABLE' : paid ? 'PAID' : ctx.pendingPayment ? 'PENDING' : 'not_started';
  const contractPdf = serializePortalContractPdf(ctx.contractPdf);
  const appointmentDocument = serializePortalAppointmentPdf(ctx.appointmentDocument);

  return {
    type: 'closing',
    isPortfolioSession: portfolioSession,
    paymentNotApplicable: portfolioSession,
    clientName: contract.quote?.client?.name || contract.quote?.lead?.name || 'Cliente',
    contractApproved: ['SENT', 'SIGNED', 'LOCKED'].includes(contract.status),
    appointmentTentative,
    appointmentConfirmed,
    appointmentDocument,
    signatureStatus,
    paymentStatus,
    contractPdf,
    contract: {
      id: contract.id,
      status: contract.status,
      contentHtml: contract.contentHtml,
      signedAt: contract.signedAt,
      totalCents: paymentPlan.totalCents || contract.quote?.totalCents || 0,
      originalCents: paymentPlan.originalCents || contract.quote?.totalCents || 0,
      discountCents: paymentPlan.discountCents,
      reservationCents: paymentPlan.initialCents,
      remainingCents: paymentPlan.remainingCents,
      paymentMethod: paymentPlan.method || null,
      currency: contract.quote?.currency ?? 'BRL',
      quoteId: contract.quoteId,
      contractType: portfolioSession ? 'PORTFOLIO_SESSION_CONTRACT' : null,
      currentPdf: contractPdf,
    },
    appointment: ctx.confirmed || ctx.tentative
      ? {
          id: (ctx.confirmed || ctx.tentative).id,
          status: (ctx.confirmed || ctx.tentative).status,
          startAt: (ctx.confirmed || ctx.tentative).startAt,
          endAt: (ctx.confirmed || ctx.tentative).endAt,
          location: (ctx.confirmed || ctx.tentative).location,
          notes: (ctx.confirmed || ctx.tentative).notes,
        }
      : null,
    signature: {
      provider: ctx.signatureRequest?.provider ?? ctx.providerSignature?.provider ?? null,
      environment: ctx.signatureRequest?.environment ?? ctx.providerSignature?.environment ?? getZapSignConfig().environment,
      sandbox: Boolean(ctx.signatureRequest?.sandbox ?? ctx.providerSignature?.sandbox ?? getZapSignConfig().sandbox),
      legalValidity: ctx.signatureRequest?.legalValidity ?? ctx.providerSignature?.legalValidity ?? (getZapSignConfig().sandbox ? 'sandbox_test_only' : 'production'),
      providerDocumentId: ctx.signatureRequest?.providerDocumentId ?? ctx.providerSignature?.providerDocumentId ?? null,
      providerDocumentIdSuffix: ctx.signatureRequest?.providerDocumentIdSuffix ?? ctx.providerSignature?.providerDocumentIdSuffix ?? null,
      providerSignUrl: ctx.signatureRequest?.providerSignUrl ?? null,
      providerSignUrlSuffix: ctx.signatureRequest?.providerSignUrlSuffix ?? null,
      message: ctx.signatureRequest?.message ?? null,
      signers: ctx.signatureRequest?.signers ?? null,
      signerStatuses: ctx.signatureRequest?.signerStatuses ?? null,
      requiredSigners: ctx.providerSignature?.requiredSigners ?? ctx.signaturePartial?.requiredSigners ?? null,
    },
    manualSignature: ctx.manualSignature,
    payment: ctx.paidPayment || ctx.pendingPayment
      ? {
          id: (ctx.paidPayment || ctx.pendingPayment).id,
          status: (ctx.paidPayment || ctx.pendingPayment).status,
          amountCents: (ctx.paidPayment || ctx.pendingPayment).amountCents,
          currency: (ctx.paidPayment || ctx.pendingPayment).currency,
          method: (ctx.paidPayment || ctx.pendingPayment).method,
          externalRef: (ctx.paidPayment || ctx.pendingPayment).externalRef,
          checkoutUrl: ctx.paymentCheckout?.checkoutUrl ?? null,
          message: ctx.paymentCheckout?.message ?? null,
        }
      : null,
    steps: {
      data: appointmentTentative || appointmentConfirmed ? 'done' : 'available',
      contract: contract.signedAt ? 'done' : appointmentTentative || appointmentConfirmed ? 'available' : 'locked',
      payment: portfolioSession || paid ? 'done' : contract.signedAt ? 'available' : 'locked',
      confirmation: appointmentConfirmed ? 'done' : 'pending',
    },
  };
};

router.post('/login', portalMutationLimiter, async (req, res) => {
  const credential = cleanString(req.body?.code ?? req.body?.accessCode ?? req.body?.token, 180);
  if (!credential) return res.status(400).json({ message: 'Informe o código de acesso da galeria.' });

  try {
    const gallery = await findGalleryAccess(credential);
    if (!gallery) return res.status(404).json({ message: 'Código de galeria não encontrado.' });
    if (gallery.status === 'CANCELLED' || gallery.status === 'ARCHIVED') {
      return res.status(409).json({ message: 'Esta galeria não está disponível. Fale com a Mayra.' });
    }

    res.json({
      accessToken: gallery.accessToken,
      gallery: {
        id: gallery.id,
        title: gallery.title,
        status: gallery.status,
        clientName: gallery.client?.name ?? null,
        includedPhotosCount: gallery.includedPhotosCount,
        extraPhotoPriceCents: gallery.extraPhotoPriceCents,
        photoCount: gallery._count?.photos ?? 0,
      },
    });
  } catch (error) {
    console.error('Portal login error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken', portalLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const closingCtx = await getClosingPortalContext(accessToken, req);
    if (closingCtx) {
      if (closingCtx.contract.status === 'DRAFT') {
        return res.status(403).json({ message: 'Contrato ainda não foi liberado pela Mayra.' });
      }
      if (closingCtx.contract.status === 'CANCELLED') {
        return res.status(409).json({ message: 'Contrato cancelado. Entre em contato com a Mayra.' });
      }
      await recordActivityEvent(prisma, {
        type: 'CLIENT_PORTAL_OPENED',
        leadId: closingCtx.leadId,
        clientId: closingCtx.clientId,
        data: { contractId: closingCtx.contract.id, quoteId: closingCtx.contract.quoteId },
      });
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return res.json({ portal: serializeClosingPortal(closingCtx) });
    }

    const ctx = await getPortalContext(accessToken);
    if (!ctx) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const wasFirstView = !ctx.gallery.lastViewedAt;
    await prisma.clientGallery.update({
      where: { id: ctx.gallery.id },
      data: {
        lastViewedAt: new Date(),
        ...(galleryStatusAllowsSelection(ctx.gallery.status) && ctx.gallery.status === 'SENT' ? { status: 'VIEWED' } : {}),
        ...(galleryStatusAllowsFinalDownload(ctx.gallery.status) && ctx.gallery.status === 'FINAL_PUBLISHED' ? { status: 'FINAL_VIEWED' } : {}),
      } as any,
    });
    await prisma.activityEvent.create({
      data: {
        type: galleryStatusAllowsFinalDownload(ctx.gallery.status) ? 'FINAL_GALLERY_VIEWED' : wasFirstView ? 'SELECTION_GALLERY_VIEWED' : 'PORTAL_VIEW',
        clientId: ctx.gallery.clientId,
        leadId: ctx.gallery.leadId ?? null,
        data: { galleryId: ctx.gallery.id },
      } as any,
    });

    res.json({ portal: serializeGalleryPortal(ctx, req) });
  } catch (error) {
    console.error('Get portal error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/status', portalLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ portal: serializeClosingPortal(ctx) });
  } catch (error) {
    console.error('Get closing portal status error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/availability', portalLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'SIGNED', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não liberado.' });
    const { start, end } = portalAvailabilityRange(req.query.start, req.query.end);
    const slots = await generateAvailabilitySlots(prisma, start, end, { excludeAppointmentId: ctx.tentative?.id ?? null });
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      availability: {
        start: start.toISOString(),
        end: end.toISOString(),
        slots,
        currentAppointment: ctx.confirmed || ctx.tentative
          ? {
              id: (ctx.confirmed || ctx.tentative).id,
              status: (ctx.confirmed || ctx.tentative).status,
              startAt: (ctx.confirmed || ctx.tentative).startAt,
              endAt: (ctx.confirmed || ctx.tentative).endAt,
            }
          : null,
      },
    });
  } catch (error) {
    console.error('Get portal availability error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:accessToken/choose-date', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  const start = parseDate(req.body?.startAt);
  const end = parseDate(req.body?.endAt);
  const location = cleanString(req.body?.location, 180);
  if (!start) return res.status(400).json({ message: 'Informe uma data e horário válidos.' });
  const safeEnd = defaultEndFor(start, end);
  if (safeEnd.getTime() < start.getTime()) return res.status(400).json({ message: 'O fim não pode ser antes do início.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'SIGNED', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não liberado.' });
    if (ctx.confirmed) return res.status(409).json({ message: 'A data já está confirmada e não pode ser alterada por aqui.' });
    const portfolioSession = isPortfolioSessionContract(ctx.contract);
    const dateAutomationKey = portfolioSession ? 'PORTFOLIO_CLIENT_DATE_TO_TENTATIVE' : 'CLIENT_DATE_TO_TENTATIVE';
    if (!(await isAutomationEnabled(prisma, dateAutomationKey))) {
      await logAutomation(prisma, {
        key: dateAutomationKey,
        status: 'SKIPPED',
        message: portfolioSession
          ? 'Criação automática de pré-reserva de Ensaio de Portfólio desligada pela admin.'
          : 'Criação automática de pré-reserva desligada pela admin.',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id },
      });
      return res.status(409).json({ message: 'Pré-reserva automática está desativada. Fale com a Mayra.' });
    }
    if (start.getTime() <= Date.now()) return res.status(400).json({ message: 'Escolha uma data futura.' });

    const conflict = await hasScheduleConflict(prisma, start, safeEnd, ctx.tentative?.id ?? null);
    if (conflict) return res.status(409).json({ message: 'Este horário não está mais disponível. Escolha outra data.' });
    const available = await isTimeAvailable(prisma, start, safeEnd, ctx.tentative?.id ?? null);
    if (!available) return res.status(409).json({ message: 'Este horário não está disponível na agenda da Mayra. Escolha outra data.' });

    const title = `Pré-reserva - ${ctx.contract.quote?.client?.name || ctx.contract.quote?.lead?.name || 'Cliente'}`;
    const appointment = await prisma.$transaction(async (tx: any) => {
      const existing = ctx.tentative;
      const saved = existing
        ? await tx.appointment.update({
            where: { id: existing.id },
            data: {
              title,
              startAt: start,
              endAt: safeEnd,
              location: location || existing.location,
              status: 'TENTATIVE',
              notes: isPortfolioSessionContract(ctx.contract)
                ? 'Pré-reserva criada pelo portal do cliente. Ensaio de Portfólio confirma agenda com contrato assinado; pagamento contratual não se aplica.'
                : 'Pré-reserva criada pelo portal do cliente. Não confirma agenda sem contrato assinado e pagamento PAID.',
            } as any,
          })
        : await tx.appointment.create({
            data: {
              title,
              startAt: start,
              endAt: safeEnd,
              location: location || null,
              status: 'TENTATIVE',
              notes: isPortfolioSessionContract(ctx.contract)
                ? 'Pré-reserva criada pelo portal do cliente. Ensaio de Portfólio confirma agenda com contrato assinado; pagamento contratual não se aplica.'
                : 'Pré-reserva criada pelo portal do cliente. Não confirma agenda sem contrato assinado e pagamento PAID.',
              leadId: ctx.leadId,
              clientId: ctx.clientId,
            } as any,
          });

      await recordActivityEvent(tx, {
        type: 'APPOINTMENT_TENTATIVE_CREATED_BY_CLIENT',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id, appointmentId: saved.id, startAt: saved.startAt, action: existing ? 'updated' : 'created' },
      });
      await recordActivityEvent(tx, {
        type: 'APPOINTMENT_TENTATIVE_CREATED',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id, appointmentId: saved.id, startAt: saved.startAt, origin: 'cliente' },
      });
      await logAutomation(tx, {
        key: dateAutomationKey,
        status: 'RUN',
        message: existing
          ? portfolioSession ? 'Pré-reserva de Ensaio de Portfólio atualizada pela modelo.' : 'Pré-reserva atualizada pela cliente.'
          : portfolioSession ? 'Pré-reserva de Ensaio de Portfólio criada pela modelo.' : 'Pré-reserva criada pela cliente.',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id, appointmentId: saved.id, startAt: saved.startAt },
      });
      return saved;
    });

    await ensureAppointmentPdf(prisma, appointment, false);
    await notifyAppointmentDate(prisma, appointment);
    const nextCtx = await getClosingPortalContext(accessToken, req);
    res.json({ appointment, portal: serializeClosingPortal(nextCtx) });
  } catch (error) {
    console.error('Choose portal date error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

const sendPortalContractPdf = async (req: express.Request, res: express.Response, disposition: 'inline' | 'attachment') => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'SIGNED', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não liberado.' });

    const document = await findPreferredContractPdf(prisma, ctx.contract.id, documentRecordNamingInclude);
    if (!document) return res.status(404).json({ message: 'Nenhum PDF de contrato disponível.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath || !fs.existsSync(fullPath)) return res.status(409).json({ message: 'Arquivo privado do contrato indisponível.' });

    await recordActivityEvent(prisma, {
      type: disposition === 'inline'
        ? 'CONTRACT_PDF_PREVIEWED_BY_CLIENT'
        : document.kind === 'CONTRACT_STUDIO_SIGNED_PDF' || document.kind === 'CONTRACT_MAYRA_SIGNED_PDF'
          ? 'CONTRACT_STUDIO_SIGNED_PDF_DOWNLOADED_BY_CLIENT'
          : 'CONTRACT_PDF_DOWNLOADED_BY_CLIENT',
      leadId: ctx.leadId,
      clientId: ctx.clientId,
      data: { documentId: document.id, contractId: ctx.contract.id, quoteId: ctx.contract.quoteId, kind: document.kind },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Portal contract PDF download error:', sanitizedRouteError(error, { documentKind: 'CONTRACT_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar contrato.' });
  }
};

router.get('/:accessToken/contract-pdf/preview', portalLimiter, async (req, res) => {
  return sendPortalContractPdf(req, res, 'inline');
});

router.get('/:accessToken/contract-pdf/download', portalLimiter, async (req, res) => {
  return sendPortalContractPdf(req, res, 'attachment');
});

const sendPortalAppointmentPdf = async (req: express.Request, res: express.Response) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'SIGNED', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não liberado.' });
    const appointment = ctx.confirmed || ctx.tentative;
    if (!appointment) return res.status(404).json({ message: 'Nenhuma data escolhida para este contrato.' });

    const document = ctx.appointmentDocument ?? await ensureAppointmentPdf(prisma, appointment, Boolean(ctx.confirmed));
    if (document.contractId && Number(document.contractId) !== Number(ctx.contract.id)) {
      return res.status(403).json({ message: 'Documento não pertence a este contrato.' });
    }
    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath || !fs.existsSync(fullPath)) return res.status(409).json({ message: 'Comprovante da data indisponível.' });

    await recordActivityEvent(prisma, {
      type: document.kind === 'APPOINTMENT_CONFIRMED_PDF'
        ? 'APPOINTMENT_CONFIRMED_PDF_DOWNLOADED_BY_CLIENT'
        : 'APPOINTMENT_TENTATIVE_PDF_DOWNLOADED_BY_CLIENT',
      leadId: ctx.leadId,
      clientId: ctx.clientId,
      data: { documentId: document.id, contractId: ctx.contract.id, appointmentId: appointment.id, kind: document.kind },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return res.sendFile(fullPath);
  } catch (error: any) {
    console.error('Portal appointment PDF download error:', sanitizedRouteError(error, { documentKind: 'APPOINTMENT_DATE_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao baixar comprovante da data.' });
  }
};

router.get('/:accessToken/appointment-pdf/download', portalDownloadLimiter, async (req, res) => {
  return sendPortalAppointmentPdf(req, res);
});

const handleSequentialSignedPdfUpload = async (req: express.Request, res: express.Response, signerRole: 'client' | 'witness') => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não está apto para assinatura.' });
    if (!ctx.tentative && !ctx.confirmed) return res.status(409).json({ message: 'Escolha uma data antes de enviar o contrato assinado.' });
    if (ctx.contract.signedAt) return res.status(409).json({ message: 'Contrato já validado.' });
    if (!ctx.manualSignature?.studioDocumentId) return res.status(409).json({ message: 'A versão assinada pela Mayra ainda não está disponível.' });
    if (ctx.manualSignature?.finalDocumentId) return res.status(409).json({ message: 'Já existe um PDF final enviado aguardando validação da Mayra.' });
    if (signerRole === 'client' && !ctx.manualSignature?.canUploadClient) return res.status(409).json({ message: 'A cliente/modelo já enviou uma versão. Agora falta a testemunha baixar a versão atualizada e assinar.' });
    if (signerRole === 'witness' && !ctx.manualSignature?.canUploadWitness) return res.status(409).json({ message: 'A testemunha já enviou uma versão. Agora falta a cliente/modelo baixar a versão atualizada e assinar.' });
    if (!isPdfUpload(req.file)) return res.status(400).json({ message: 'Envie um arquivo PDF válido.' });

    const currentDocument = await findPreferredContractPdf(prisma, ctx.contract.id, documentRecordNamingInclude);
    if (!currentDocument?.id) return res.status(409).json({ message: 'Nenhum PDF base disponível para assinatura.' });
    const baseDocumentId = Number(req.body?.baseDocumentId);
    if (!Number.isFinite(baseDocumentId)) {
      return res.status(400).json({ message: 'Baixe novamente a versão atualizada do contrato antes de enviar o PDF assinado.' });
    }
    if (baseDocumentId !== Number(currentDocument.id)) {
      return res.status(409).json({ message: 'Existe uma versão mais recente do contrato. Baixe novamente o PDF atualizado antes de assinar e enviar.' });
    }

    const oppositePartialId = signerRole === 'client' ? ctx.manualSignature?.witnessDocumentId : ctx.manualSignature?.clientDocumentId;
    const finalUpload = Boolean(oppositePartialId);
    const document = await storeSequentialManualContractUpload(prisma, ctx.contract.id, {
      pdf: req.file!.buffer,
      originalName: req.file!.originalname,
      uploadedBy: signerRole === 'client' ? 'client-portal:client' : 'client-portal:witness',
      ip: req.ip,
      signerRole,
      finalUpload,
      baseDocumentId: currentDocument.id,
      previousDocumentId: oppositePartialId ?? currentDocument.id,
    });

    const nextCtx = await getClosingPortalContext(accessToken, req);
    await notifyClientSignedUploadReceived(prisma, nextCtx?.contract ?? ctx.contract);
    res.status(201).json({ document: publicDocument(document), portal: serializeClosingPortal(nextCtx) });
  } catch (error: any) {
    console.error('Portal signed contract upload error:', sanitizedRouteError(error, { signerRole, documentKind: signerRole === 'client' ? 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF' : 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF' }));
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro ao enviar PDF assinado.' });
  }
};

router.post('/:accessToken/contract-signed-upload/client', portalMutationLimiter, signedPdfUpload.single('file'), async (req, res) => {
  return handleSequentialSignedPdfUpload(req, res, 'client');
});

router.post('/:accessToken/contract-signed-upload/witness', portalMutationLimiter, signedPdfUpload.single('file'), async (req, res) => {
  return handleSequentialSignedPdfUpload(req, res, 'witness');
});

router.post('/:accessToken/contract-signed-upload', portalMutationLimiter, signedPdfUpload.single('file'), async (req, res) => {
  return handleSequentialSignedPdfUpload(req, res, 'client');
});

router.post('/:accessToken/signature/start', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });
  if (!zapSignActionsEnabled()) {
    return res.status(409).json({ message: 'Assinatura ZapSign desativada no momento. Use o fluxo manual gov.br.' });
  }

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!['SENT', 'SIGNED', 'LOCKED'].includes(ctx.contract.status)) return res.status(403).json({ message: 'Contrato ainda não liberado.' });
    if (!ctx.tentative && !ctx.confirmed) return res.status(409).json({ message: 'Escolha uma data antes de iniciar a assinatura.' });
    if (ctx.contract.signedAt) return res.status(409).json({ message: 'Contrato já assinado.' });

    const signature = await createSignatureRequest({
      prisma,
      contractId: ctx.contract.id,
      accessToken,
      clientName: ctx.contract.quote?.client?.name || ctx.contract.quote?.lead?.name,
      clientEmail: ctx.contract.quote?.client?.email || ctx.contract.quote?.lead?.email,
      returnUrl: `${baseUrlFrom(req)}/contrato/${accessToken}`,
      webhookUrl: `${baseUrlFrom(req)}/api/webhooks/zapsign`,
    });

    if (!signature.reused) {
      await recordActivityEvent(prisma, {
        type: 'SIGNATURE_REQUEST_CREATED',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id, quoteId: ctx.contract.quoteId, ...signature },
      });
      await recordActivityEvent(prisma, {
        type: 'SIGNATURE_LINK_CREATED',
        leadId: ctx.leadId,
        clientId: ctx.clientId,
        data: { contractId: ctx.contract.id, quoteId: ctx.contract.quoteId, provider: signature.provider, providerDocumentId: signature.providerDocumentId },
      });
    }

    const nextCtx = await getClosingPortalContext(accessToken, req);
    res.json({ signature, portal: serializeClosingPortal(nextCtx) });
  } catch (error: any) {
    console.error('Start signature error:', error);
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/signature/status', portalLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (!zapSignActionsEnabled()) return res.json({ signature: null, portal: serializeClosingPortal(ctx) });
    const providerDocumentId = ctx.signatureRequest?.providerDocumentId;
    if (!providerDocumentId) return res.json({ signature: null, portal: serializeClosingPortal(ctx) });
    if (!ctx.contract.signedAt && ctx.signatureRequest?.provider === 'zapsign') {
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
    const nextCtx = await getClosingPortalContext(accessToken, req);
    res.json({ signature: serializeClosingPortal(nextCtx).signature, portal: serializeClosingPortal(nextCtx) });
  } catch (error: any) {
    console.error('Get portal signature status error:', error);
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.post('/:accessToken/payment/start', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    if (isPortfolioSessionContract(ctx.contract)) {
      return res.status(409).json({ message: 'Pagamento contratual não se aplica a Ensaio de Portfólio. Fotos extras são cobradas separadamente na galeria de escolha.' });
    }
    if (!ctx.contract.signedAt) return res.status(409).json({ message: 'O pagamento será liberado após validação do contrato assinado.' });
    if (ctx.paidPayment) return res.status(409).json({ message: 'Pagamento já confirmado.' });

    const paymentPlan = resolveContractPaymentPlan(ctx.contract);
    if (!paymentPlan.method) {
      return res.status(409).json({ message: 'Forma de pagamento do contrato indisponível. Revise o Formulário 2 antes de iniciar o pagamento.' });
    }
    if (paymentPlan.initialCents <= 0) {
      return res.status(409).json({ message: 'Valor de pagamento inválido. Revise o contrato antes de iniciar o pagamento.' });
    }

    const existing = ctx.pendingPayment;
    const payment = existing
      ? existing.amountCents === paymentPlan.initialCents && existing.currency === (ctx.contract.quote?.currency || 'BRL')
        ? existing
        : await prisma.payment.update({
            where: { id: existing.id },
            data: {
              amountCents: paymentPlan.initialCents,
              currency: ctx.contract.quote?.currency || 'BRL',
              method: 'InfinitePay',
            } as any,
          })
      : await prisma.payment.create({
          data: {
            contractId: ctx.contract.id,
            status: 'PENDING',
            amountCents: paymentPlan.initialCents,
            currency: ctx.contract.quote?.currency || 'BRL',
            method: 'InfinitePay',
          } as any,
        });

    const checkout = await createInfinitePayCheckout({
      paymentId: payment.id,
      amountCents: payment.amountCents,
      currency: payment.currency,
      contractId: ctx.contract.id,
      accessToken,
      orderNsu: payment.externalRef || buildOrderNsu('CONTRACT', payment.id),
      description: `Pagamento de contrato - ${paymentPlan.method}`,
      customer: {
        name: ctx.contract.quote?.client?.name || ctx.contract.quote?.lead?.name,
        email: ctx.contract.quote?.client?.email || ctx.contract.quote?.lead?.email,
        phone: ctx.contract.quote?.client?.phone || ctx.contract.quote?.lead?.phone,
      },
      redirectUrl: infinitePayRedirectUrl(accessToken),
      webhookUrl: infinitePayWebhookUrl(),
    });

    if (!payment.externalRef && checkout.externalRef) {
      await prisma.payment.update({ where: { id: payment.id }, data: { externalRef: checkout.externalRef } } as any);
    }

    await recordActivityEvent(prisma, {
      type: 'PAYMENT_CHECKOUT_CREATED',
      leadId: ctx.leadId,
      clientId: ctx.clientId,
      data: {
        contractId: ctx.contract.id,
        paymentId: payment.id,
        provider: checkout.provider,
        status: checkout.status,
        message: checkout.message,
        orderNsu: checkout.orderNsu,
        externalRef: checkout.externalRef,
        hasCheckoutUrl: Boolean(checkout.checkoutUrl),
        paymentMethod: paymentPlan.method,
        expectedAmountCents: paymentPlan.initialCents,
        remainingAmountCents: paymentPlan.remainingCents,
        totalAmountCents: paymentPlan.totalCents,
        discountCents: paymentPlan.discountCents,
      },
    });

    const nextCtx = await getClosingPortalContext(accessToken, req);
    res.json({ payment, checkout, portal: serializeClosingPortal(nextCtx) });
  } catch (error) {
    console.error('Start portal payment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/payment/status', portalLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getClosingPortalContext(accessToken, req);
    if (!ctx) return res.status(404).json({ message: 'Portal não encontrado.' });
    const payment = ctx.paidPayment || ctx.pendingPayment;
    if (!payment) return res.json({ payment: null, portal: serializeClosingPortal(ctx) });

    let provider: any = null;
    if (payment.status === 'PENDING') {
      const requestedOrderNsu = firstQueryString(req.query.order_nsu, req.query.orderNsu, req.query.external_ref, req.query.externalRef, req.query.reference);
      if (requestedOrderNsu && payment.externalRef && requestedOrderNsu !== payment.externalRef) {
        return res.status(409).json({ message: 'Identificador de pagamento não corresponde ao pagamento pendente.' });
      }

      const orderNsu = payment.externalRef || requestedOrderNsu;
      const transactionNsu = firstQueryString(req.query.transaction_nsu, req.query.transactionNsu, req.query.transaction_id, req.query.transactionId);
      const slug = firstQueryString(req.query.slug, req.query.invoice_slug, req.query.invoiceSlug);
      const captureMethod = firstQueryString(req.query.capture_method, req.query.captureMethod);

      if (orderNsu) {
        provider = await checkPaymentStatus({ orderNsu, transactionNsu, slug });
      }
      if (provider?.checked && provider.status === 'PAID') {
        const settlement = await applyInfinitePayPaymentUpdate(prisma, {
          payload: {
            ...((provider.payload ?? {}) as any),
            order_nsu: orderNsu,
            transaction_nsu: transactionNsu,
            slug,
            capture_method: captureMethod,
            paymentId: payment.id,
          },
          source: 'status_check',
        });
        if (!settlement.ok) {
          await recordActivityEvent(prisma, {
            type: 'PAYMENT_CONFIRMATION_REJECTED',
            leadId: ctx.leadId,
            clientId: ctx.clientId,
            data: {
              paymentId: payment.id,
              contractId: ctx.contract.id,
              provider: 'infinitepay',
              providerStatus: provider.status,
              source: 'status_check',
              reason: settlement.message,
              expectedAmountCents: payment.amountCents,
              providerAmountCents: (provider.payload as any)?.paid_amount ?? (provider.payload as any)?.paidAmount ?? (provider.payload as any)?.amount,
            },
          });
        }
      }
    }

    const nextCtx = await getClosingPortalContext(accessToken, req);
    res.json({
      payment: nextCtx.paidPayment || nextCtx.pendingPayment
        ? {
            id: (nextCtx.paidPayment || nextCtx.pendingPayment).id,
            status: (nextCtx.paidPayment || nextCtx.pendingPayment).status,
            amountCents: (nextCtx.paidPayment || nextCtx.pendingPayment).amountCents,
          }
        : null,
      provider,
      portal: serializeClosingPortal(nextCtx),
    });
  } catch (error) {
    console.error('Get portal payment status error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/photos/:photoId/preview', portalImageLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  const photoId = Number(req.params.photoId);
  if (!accessToken || !Number.isFinite(photoId)) return res.status(400).json({ message: 'Parâmetros inválidos.' });

  try {
    const ctx = await getPortalContext(accessToken);
    if (!ctx) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photo = (ctx.gallery.photos ?? []).find((p: any) => p.id === photoId);
    if (!photo) return res.status(404).json({ message: 'Foto não encontrada.' });

    await sendPrivatePhotoPreview(req, res, photo);
  } catch (error) {
    console.error('Portal preview error:', sanitizedRouteError(error, { photoId, route: 'portal-preview' }));
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/photos/:photoId/download', portalDownloadLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  const photoId = Number(req.params.photoId);
  if (!accessToken || !Number.isFinite(photoId)) return res.status(400).json({ message: 'Parâmetros inválidos.' });

  try {
    const ctx = await getPortalContext(accessToken);
    if (!ctx) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photo = (ctx.gallery.photos ?? []).find((p: any) => p.id === photoId);
    if (!photo) return res.status(404).json({ message: 'Foto não encontrada.' });
    if (String(photo.kind || '').toUpperCase() !== 'FINAL') {
      return res.status(403).json({ message: 'A galeria de escolha não libera download em alta resolução.' });
    }
    if (!isFinalGalleryDownloadAllowed(ctx.gallery) || !photo.downloadable) {
      return res.status(403).json({ message: 'Entrega final ainda não liberada pela Mayra.' });
    }

    const filePath = resolvePrivatePhotoPath(photo);
    if (!filePath) return res.status(400).json({ message: 'Arquivo inválido.' });
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'Arquivo não encontrado.' });

    await prisma.activityEvent.create({
      data: {
        type: 'FINAL_PHOTO_DOWNLOADED',
        clientId: ctx.gallery.clientId,
        leadId: ctx.gallery.leadId ?? null,
        data: { galleryId: ctx.gallery.id, photoId },
      } as any,
    });

    if (ctx.gallery.status === 'FINAL_VIEWED' || ctx.gallery.status === 'FINAL_PUBLISHED') {
      await prisma.clientGallery.update({ where: { id: ctx.gallery.id }, data: { status: 'FINAL_DOWNLOADED' } as any });
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.download(filePath, photoDownloadName(photo));
  } catch (error) {
    console.error('Portal download error:', sanitizedRouteError(error, { photoId, route: 'portal-photo-download' }));
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:accessToken/final/download.zip', portalDownloadLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const ctx = await getPortalContext(accessToken);
    if (!ctx) return res.status(404).json({ message: 'Galeria não encontrada.' });
    if (!isFinalGalleryDownloadAllowed(ctx.gallery)) {
      return res.status(403).json({ message: 'Entrega final ainda não liberada pela Mayra.' });
    }

    const photos = finalDownloadablePhotos(ctx.gallery);
    if (!photos.length) return res.status(404).json({ message: 'Nenhuma foto final disponível para download.' });

    const streamed = await streamFinalGalleryZip(res, ctx.gallery, photos);
    if (!streamed) return;

    await recordActivityEvent(prisma, {
      type: 'FINAL_GALLERY_ZIP_DOWNLOADED',
      clientId: ctx.gallery.clientId,
      leadId: ctx.gallery.leadId ?? null,
      data: { galleryId: ctx.gallery.id, photoCount: photos.length },
    });

    if (ctx.gallery.status === 'FINAL_VIEWED' || ctx.gallery.status === 'FINAL_PUBLISHED') {
      await prisma.clientGallery.update({ where: { id: ctx.gallery.id }, data: { status: 'FINAL_DOWNLOADED' } as any });
    }
  } catch (error) {
    console.error('Portal ZIP download error:', sanitizedRouteError(error, { route: 'portal-final-zip' }));
    if (!res.headersSent) res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:accessToken/photos/:photoId/favorite', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  const photoId = Number(req.params.photoId);
  if (!accessToken || !Number.isFinite(photoId)) return res.status(400).json({ message: 'Parâmetros inválidos.' });

  const { favorite } = req.body ?? {};

  try {
    const gallery = await prisma.clientGallery.findUnique({ where: { accessToken } } as any);
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photo = await prisma.galleryPhoto.findUnique({ where: { id: photoId } } as any);
    if (!photo || photo.galleryId !== gallery.id) return res.status(404).json({ message: 'Foto não encontrada.' });

    const updated = await prisma.galleryPhoto.update({
      where: { id: photoId },
      data: { favorite: Boolean(favorite) } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'PORTAL_FAVORITE',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id, photoId, favorite: Boolean(updated.favorite) },
      } as any,
    });

    res.json({ photo: { id: updated.id, favorite: updated.favorite } });
  } catch (error) {
    console.error('Portal favorite error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:accessToken/selection', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  const { photoIds, observations } = req.body ?? {};
  const ids: number[] = Array.isArray(photoIds) ? [...new Set(photoIds.map((v: any) => Number(v)).filter(Number.isFinite))] : [];
  const note = cleanString(observations, 1200);
  if (!ids.length) return res.status(400).json({ message: 'Selecione ao menos 1 foto.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { accessToken },
      include: {
        photos: true,
        orders: { include: { payments: true }, orderBy: { createdAt: 'desc' } },
        client: true,
        contract: { include: { quote: { include: { lead: true } } } },
      } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });
    if (!galleryStatusAllowsSelection(gallery.status)) {
      return res.status(403).json({ message: 'A galeria ainda não foi liberada para seleção.' });
    }
    const existing = latestSelectionOrder(gallery);
    if (existing?.status === 'PAID') {
      return res.status(409).json({ message: 'A seleção já foi recebida e paga. Fale com a Mayra para alterar.' });
    }

    const selectionPhotos = (gallery.photos ?? []).filter((p: any) => String(p.kind || 'SELECTION').toUpperCase() !== 'FINAL');
    const validIds = new Set(selectionPhotos.map((p: any) => p.id));
    const invalid = ids.filter((id) => !validIds.has(id));
    if (invalid.length) return res.status(400).json({ message: 'Uma ou mais fotos não pertencem a esta galeria.' });

    const includedLimit = Math.max(0, Number(gallery.includedPhotosCount || 0));
    const extraPrice = Math.max(0, Number(gallery.extraPhotoPriceCents || 4000));
    const includedIds = ids.slice(0, includedLimit);
    const extraIds = ids.slice(includedLimit);
    const items = [
      ...includedIds.map((photoId) => ({ photoId, name: `Foto inclusa #${photoId}`, quantity: 1, unitPriceCents: 0 })),
      ...extraIds.map((photoId) => ({ photoId, name: `Foto extra #${photoId}`, quantity: 1, unitPriceCents: extraPrice })),
    ];
    const totals = computeOrderTotals(items, 0);

    const result = await prisma.$transaction(async (tx: any) => {
      if (existing) {
        await tx.galleryOrderItem.deleteMany({ where: { orderId: existing.id } });
        await tx.payment.deleteMany({ where: { orderId: existing.id, status: { not: 'PAID' } } });
      }

      const order = existing
        ? await tx.galleryOrder.update({
            where: { id: existing.id },
            data: {
              status: totals.totalCents > 0 ? 'PENDING_PAYMENT' : 'PAID',
              currency: 'BRL',
              ...totals,
              observations: note || null,
              submittedAt: new Date(),
              items: { create: items },
            } as any,
            include: { items: true, payments: true },
          })
        : await tx.galleryOrder.create({
            data: {
              status: totals.totalCents > 0 ? 'PENDING_PAYMENT' : 'PAID',
              currency: 'BRL',
              clientId: gallery.clientId,
              galleryId: gallery.id,
              ...totals,
              observations: note || null,
              submittedAt: new Date(),
              items: { create: items },
            } as any,
            include: { items: true, payments: true },
          });

      const payment = totals.totalCents > 0
        ? await tx.payment.create({
            data: {
              orderId: order.id,
              amountCents: totals.totalCents,
              currency: order.currency,
              status: 'PENDING',
              method: 'InfinitePay',
            } as any,
          })
        : null;

      await tx.clientGallery.update({
        where: { id: gallery.id },
        data: {
          status: totals.totalCents > 0 ? 'EXTRA_PAYMENT_PENDING' : 'READY_FOR_EDITING',
          selectionSubmittedAt: new Date(),
        } as any,
      });

      await recordActivityEvent(tx, {
        type: 'CLIENT_PHOTOS_SELECTED',
        leadId: gallery.leadId ?? null,
        clientId: gallery.clientId,
        data: { galleryId: gallery.id, orderId: order.id, includedPhotoIds: includedIds, extraPhotoIds: extraIds },
      });
      if (extraIds.length) {
        await recordActivityEvent(tx, {
          type: 'EXTRA_PHOTOS_SELECTED',
          leadId: gallery.leadId ?? null,
          clientId: gallery.clientId,
          data: { galleryId: gallery.id, orderId: order.id, extraPhotoIds: extraIds, totalCents: totals.totalCents },
        });
      }
      const portfolioGallery = isPortfolioSessionContract(gallery.contract);
      await createAutomationTaskIfEnabled(tx, portfolioGallery ? 'PORTFOLIO_SELECTION_RECEIVED_NOTIFY_ADMIN' : 'SELECTION_RECEIVED_NOTIFY_ADMIN', {
        kind: 'FOLLOW_UP',
        dueAt: new Date(),
        title: `${portfolioGallery ? 'Seleção de portfólio recebida' : 'Seleção recebida'}: ${gallery.title}`,
        body: totals.totalCents > 0
          ? `${portfolioGallery ? 'Modelo' : 'Cliente'} enviou seleção com extras. Aguardar confirmação do pagamento de extras antes de tratar extras como pagos.`
          : `${portfolioGallery ? 'Modelo' : 'Cliente'} enviou seleção sem extras pagos. Seguir para edição.`,
        leadId: gallery.leadId ?? null,
        clientId: gallery.clientId,
        metadata: { galleryId: gallery.id, orderId: order.id, totalCents: totals.totalCents, contractId: gallery.contractId ?? null, contractType: portfolioGallery ? 'PORTFOLIO_SESSION_CONTRACT' : null },
      });

      return { order, payment };
    });

    if (result.payment) {
      await recordActivityEvent(prisma, {
        type: 'EXTRA_PAYMENT_CREATED',
        leadId: gallery.leadId ?? null,
        clientId: gallery.clientId,
        data: {
          galleryId: gallery.id,
          orderId: result.order.id,
          paymentId: result.payment.id,
          amountCents: result.payment.amountCents,
          provider: 'infinitepay',
          status: 'PENDING',
        },
      });
    } else {
      await recordActivityEvent(prisma, {
        type: 'SELECTION_READY_FOR_EDITING',
        leadId: gallery.leadId ?? null,
        clientId: gallery.clientId,
        data: { galleryId: gallery.id, orderId: result.order.id },
      });
    }

    await notifyGallerySelectionSubmitted(prisma, gallery, result.order);
    const nextCtx = await getPortalContext(accessToken);
    res.json({
      order: result.order,
      payment: result.payment,
      checkout: result.payment
        ? {
            provider: 'infinitepay',
            checkoutUrl: null,
            status: 'pending',
            message: 'Seleção enviada. O pagamento dos extras deve ser iniciado pelo botão de pagamento e só será marcado como pago após confirmação segura.',
          }
        : null,
      portal: serializeGalleryPortal(nextCtx, req),
    });
  } catch (error) {
    console.error('Portal submit selection error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:accessToken/orders', portalMutationLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.accessToken);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  const { photoIds, discountCents } = req.body ?? {};
  const ids: number[] = Array.isArray(photoIds) ? photoIds.map((v: any) => Number(v)).filter(Number.isFinite) : [];
  if (!ids.length) return res.status(400).json({ message: 'Selecione ao menos 1 foto.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { accessToken },
      include: { photos: true } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photos = (gallery.photos ?? []).filter((p: any) => ids.includes(p.id));
    if (!photos.length) return res.status(400).json({ message: 'Fotos inválidas.' });

    const items = photos.map((p: any) => ({
      photoId: p.id,
      name: `Foto #${p.id}`,
      quantity: 1,
      unitPriceCents: 0,
    }));

    const totals = computeOrderTotals(items, Number.isFinite(Number(discountCents)) ? Number(discountCents) : 0);

    const order = await prisma.galleryOrder.create({
      data: {
        status: 'PENDING_PAYMENT',
        currency: 'BRL',
        clientId: gallery.clientId,
        galleryId: gallery.id,
        ...totals,
        items: { create: items },
      } as any,
      include: { items: true } as any,
    });

    await prisma.payment.create({
      data: {
        orderId: order.id,
        amountCents: order.totalCents,
        currency: order.currency,
        status: 'PENDING',
      } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'PORTAL_ORDER_CREATED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id, orderId: order.id, itemCount: items.length },
      } as any,
    });

    res.json({ order: { id: order.id, status: order.status, totalCents: order.totalCents, currency: order.currency } });
  } catch (error) {
    console.error('Portal create order error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
