import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import sharp from 'sharp';
import { createRequire } from 'module';
import { imageFileFilter } from '../lib/uploadValidation.js';
import { hasLocalUpload } from '../lib/media.js';
import { cleanToken } from '../lib/validation.js';
import { prisma } from '../lib/prisma.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { buildOrderNsu, checkPaymentStatus, createInfinitePayCheckout, getInfinitePayConfig } from '../services/paymentProvider.js';
import { applyInfinitePayPaymentUpdate } from '../services/paymentSettlement.js';
import { recordActivityEvent } from '../services/workflow.js';
import { createAutomationTaskIfEnabled, isAutomationEnabled, logAutomation } from '../services/automation.js';
import { getCommercialSettings } from '../services/commercial.js';
import { isPortfolioSessionContract } from '../services/portfolioSession.js';
import { notifyFinalGalleryPublished } from '../services/emailNotifications.js';
import { decorateSelectedGalleryPhotosForDisplay } from '../services/gallerySelectionOrdering.js';

const router = express.Router();
const require = createRequire(import.meta.url);
const { ZipArchive } = require('archiver') as any;
const galleryPaymentLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'gallery-payment' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const token = () => crypto.randomUUID().replace(/-/g, '');
const accessCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const accessCode = () =>
  `MB-${Array.from(crypto.randomBytes(6)).map((byte) => accessCodeAlphabet[byte % accessCodeAlphabet.length]).join('')}`;
const EXTRA_PHOTO_PRICE_CENTS = 4000;
const galleryPhases = new Set(['SELECTION', 'FINAL']);
const DEFAULT_PUBLIC_ORIGIN = 'https://mayrabalboni.com.br';

const privateUploadsDir = path.resolve(__dirname, '../../private_uploads');
const sanitizedRouteError = (error: any, context: Record<string, any> = {}) => ({
  ...context,
  statusCode: Number(error?.statusCode || error?.status || 500),
  code: typeof error?.code === 'string' ? error.code : undefined,
  name: typeof error?.name === 'string' ? error.name : undefined,
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(privateUploadsDir)) {
      fs.mkdirSync(privateUploadsDir, { recursive: true });
    }
    cb(null, privateUploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage,
  fileFilter: imageFileFilter,
  limits: { fileSize: 50 * 1024 * 1024, files: 200 },
});

const createUniqueAccessCode = async () => {
  for (let attempt = 0; attempt < 30; attempt++) {
    const code = accessCode();
    const existing = await prisma.clientGallery.findUnique({ where: { accessCode: code } } as any);
    if (!existing) return code;
  }
  return `MB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
};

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

const galleryExtrasRedirectUrl = (accessToken: string) => `${infinitePayPublicOrigin()}/galeria/${encodeURIComponent(accessToken)}`;

const infinitePayWebhookUrl = () => {
  const config = getInfinitePayConfig();
  return httpsUrlFrom(config.webhookUrl) || `${infinitePayPublicOrigin()}/api/webhooks/infinitepay`;
};

const latestSelectionOrder = (gallery: any) => {
  const orders = Array.isArray(gallery.orders) ? gallery.orders : [];
  return orders.find((order: any) => (order.items ?? []).some((item: any) => item.photoId)) ?? null;
};

const galleryHasSubmittedSelection = (gallery: any) =>
  Boolean(gallery?.selectionSubmittedAt) ||
  (gallery?.orders ?? []).some((order: any) => (order.items ?? []).some((item: any) => item.photoId));

const galleryHasPaidExtras = (gallery: any) =>
  (gallery?.orders ?? []).some((order: any) =>
    Number(order.totalCents || 0) > 0 &&
    (order.status === 'PAID' || (order.payments ?? []).some((payment: any) => payment.status === 'PAID')),
  );

const galleryHasPendingExtras = (gallery: any) =>
  (gallery?.orders ?? []).some((order: any) =>
    Number(order.totalCents || 0) > 0 &&
    (order.status === 'PENDING_PAYMENT' || (order.payments ?? []).some((payment: any) => payment.status === 'PENDING')),
  );

const publicPayment = (payment: any) =>
  payment
    ? {
        id: payment.id,
        status: payment.status,
        amountCents: payment.amountCents,
        currency: payment.currency,
        externalRef: payment.externalRef,
      }
    : null;

const safePreviewWidth = (value: unknown) => {
  const width = Number(value);
  if (!Number.isFinite(width)) return 480;
  return Math.min(Math.max(Math.round(width), 120), 1600);
};

const cleanText = (value: unknown, maxLength = 180) => (typeof value === 'string' ? value.trim().slice(0, maxLength) : '');

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatMoney = (cents: number, currency = 'BRL') => {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  if (currency === 'BRL') return (safe / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return `${currency} ${(safe / 100).toFixed(2)}`;
};

const formatDateTime = (value: unknown) => {
  if (!value) return 'Não informado';
  const date = new Date(value as any);
  if (Number.isNaN(date.getTime())) return 'Não informado';
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

const realPhotoFileName = (photo: any, index = 0) => {
  const fallbackExt = path.extname(String(photo?.url || '')) || '.jpg';
  const fallback = photo?.id ? `Foto #${photo.id}${fallbackExt}` : `Foto #${String(index + 1).padStart(3, '0')}${fallbackExt}`;
  return sanitizeDownloadName(
    photo?.originalName ||
      photo?.originalFileName ||
      photo?.filename ||
      photo?.fileName ||
      photo?.displayName ||
      path.basename(String(photo?.url || '')),
    fallback,
  );
};

const firstFiniteNumber = (...values: unknown[]) => {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const firstText = (...values: unknown[]) => {
  for (const value of values) {
    const text = cleanText(value, 180);
    if (text) return text;
  }
  return '';
};

const compareOptionalNumber = (left: number | null, right: number | null) => {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
};

const naturalCompare = (left: string, right: string) => {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, 'pt-BR', { numeric: true, sensitivity: 'base' });
};

const compareGalleryPhotosForSelection = (left?: any, right?: any) => {
  if (left && !right) return -1;
  if (!left && right) return 1;
  if (!left && !right) return 0;

  const galleryOrder = compareOptionalNumber(firstFiniteNumber(left?.sortOrder, left?.order), firstFiniteNumber(right?.sortOrder, right?.order));
  if (galleryOrder) return galleryOrder;

  const referenceOrder = naturalCompare(
    firstText(left?.reference, left?.referenceNumber, left?.number),
    firstText(right?.reference, right?.referenceNumber, right?.number),
  );
  if (referenceOrder) return referenceOrder;

  const nameOrder = naturalCompare(realPhotoFileName(left), realPhotoFileName(right));
  if (nameOrder) return nameOrder;

  return compareOptionalNumber(firstFiniteNumber(left?.id), firstFiniteNumber(right?.id));
};

const compareSelectionItemsForDisplay = (left: any, right: any) => {
  const photoOrder = compareGalleryPhotosForSelection(left?.photo, right?.photo);
  if (photoOrder) return photoOrder;
  return compareOptionalNumber(firstFiniteNumber(left?.photoId), firstFiniteNumber(right?.photoId));
};

const paymentStatusLabel = (status?: string | null) => {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'PAID') return 'Pago';
  if (normalized === 'FAILED') return 'Falhou';
  if (normalized === 'CANCELLED' || normalized === 'CANCELED') return 'Cancelado';
  if (normalized === 'PENDING') return 'Pendente';
  return status || 'Pendente';
};

const selectionPdfFileName = (gallery: any) =>
  `${slugPart('selecao-galeria', 'selecao-galeria')}-${slugPart(gallery?.client?.name, 'cliente')}-${slugPart(gallery?.title, 'galeria')}-${gallery?.id || 'sem-id'}.pdf`;

const selectionThumbnailDataUri = async (photo: any) => {
  const filePath = resolvePrivatePhotoPath(photo);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    const buffer = await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize({ width: 520, height: 360, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 76 })
      .toBuffer();
    return `data:image/jpeg;base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  }
};

const renderSelectionPdf = async (html: string) => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '12mm', right: '10mm', bottom: '12mm', left: '10mm' },
    });
  } finally {
    await browser.close();
  }
};

const buildSelectionPdfHtml = (input: {
  gallery: any;
  order: any;
  rows: Array<{ index: number; photo: any; fileName: string; thumbnail: string | null; isExtra: boolean; unitPriceCents: number }>;
  selectionPhotosCount: number;
  extrasCount: number;
  totalExtrasCents: number;
  paymentStatus: string;
  submittedAt: unknown;
}) => {
  const { gallery, order, rows, selectionPhotosCount, extrasCount, totalExtrasCents, paymentStatus, submittedAt } = input;
  const currency = order.currency || 'BRL';
  const status = statusLabelForPdf(gallery.status);
  const stat = (label: string, value: string) => `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
  const cards = rows
    .map((row) => {
      const thumb = row.thumbnail
        ? `<img src="${row.thumbnail}" alt="${escapeHtml(row.fileName)}" />`
        : '<div class="placeholder">Preview indisponível</div>';
      return `
        <article class="photo-card">
          <div class="thumb">${thumb}</div>
          <div class="photo-meta">
            <p class="name">${escapeHtml(row.index)}. ${escapeHtml(row.fileName)}</p>
            <p class="${row.isExtra ? 'badge extra' : 'badge'}">${row.isExtra ? `Extra · ${escapeHtml(formatMoney(row.unitPriceCents, currency))}` : 'Inclusa'}</p>
          </div>
        </article>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório de seleção de fotos</title>
  <style>
    @page { size: A4; margin: 12mm 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #f8f4ef; color: #1d1718; font-family: Inter, Arial, sans-serif; }
    .page { width: 100%; }
    header { border-bottom: 2px solid #6a1b2b; padding-bottom: 18px; margin-bottom: 18px; }
    .brand { color: #6a1b2b; font-size: 11px; font-weight: 900; letter-spacing: .2em; text-transform: uppercase; }
    h1 { margin: 7px 0 0; font-size: 28px; line-height: 1; text-transform: uppercase; letter-spacing: .02em; }
    .sub { margin: 10px 0 0; color: #6b5d5c; font-size: 11px; line-height: 1.55; }
    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 18px 0; }
    .stat { min-height: 58px; border: 1px solid #e4d6d4; background: #fffaf6; border-radius: 8px; padding: 10px; }
    .stat span { display: block; color: #8a7774; font-size: 8px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase; }
    .stat strong { display: block; margin-top: 6px; font-size: 12px; line-height: 1.25; overflow-wrap: anywhere; }
    h2 { margin: 22px 0 12px; color: #6a1b2b; font-size: 14px; text-transform: uppercase; letter-spacing: .12em; }
    .grid { display: grid; grid-template-columns: 1fr; gap: 9px; }
    .photo-card { display: grid; grid-template-columns: 104px minmax(0, 1fr); min-height: 82px; break-inside: avoid; page-break-inside: avoid; border: 1px solid #e2d4d2; background: #fffdf9; border-radius: 9px; overflow: hidden; }
    .thumb { height: 82px; display: flex; align-items: center; justify-content: center; background: #eee6df; }
    .thumb img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: #8d7b79; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .08em; }
    .photo-meta { padding: 12px; min-height: 82px; }
    .name { margin: 0; font-size: 11px; font-weight: 900; line-height: 1.25; overflow-wrap: anywhere; }
    .badge { display: inline-block; margin-top: 8px; border-radius: 999px; background: #e9f6ef; color: #175c36; padding: 4px 8px; font-size: 8px; font-weight: 900; text-transform: uppercase; letter-spacing: .09em; }
    .badge.extra { background: #fff0d3; color: #7a4a05; }
    footer { margin-top: 20px; border-top: 1px solid #e4d6d4; padding-top: 10px; color: #8a7774; font-size: 9px; }
  </style>
</head>
<body>
  <main class="page">
    <header>
      <div class="brand">Mayra Balboni</div>
      <h1>Relatório de seleção de fotos</h1>
      <p class="sub">
        Cliente: <strong>${escapeHtml(gallery.client?.name || 'Cliente')}</strong><br/>
        Galeria: <strong>${escapeHtml(gallery.title)}</strong> · Galeria #${escapeHtml(gallery.id)} · Status ${escapeHtml(status)}<br/>
        Seleção enviada em ${escapeHtml(formatDateTime(submittedAt))}
      </p>
    </header>
    <section class="summary">
      ${stat('Fotos enviadas', String(selectionPhotosCount))}
      ${stat('Fotos inclusas', String(gallery.includedPhotosCount ?? 0))}
      ${stat('Selecionadas', String(rows.length))}
      ${stat('Extras', String(extrasCount))}
      ${stat('Valor por extra', formatMoney(gallery.extraPhotoPriceCents ?? 0, currency))}
      ${stat('Total extras', extrasCount ? formatMoney(totalExtrasCents, currency) : 'Não aplicável')}
      ${stat('Pagamento extras', extrasCount ? paymentStatus : 'Não aplicável')}
      ${stat('Pedido', `#${order.id}`)}
    </section>
    <h2>Fotos selecionadas</h2>
    <section class="grid">${cards}</section>
    <footer>Relatório administrativo privado. Não contém token de acesso nem caminhos físicos dos arquivos.</footer>
  </main>
</body>
</html>`;
};

const statusLabelForPdf = (status: string) => {
  const labels: Record<string, string> = {
    DRAFT: 'Aguardando envio',
    SENT: 'Aguardando seleção',
    VIEWED: 'Aguardando seleção',
    SELECTION_STARTED: 'Seleção iniciada',
    SELECTION_SUBMITTED: 'Seleção recebida',
    EXTRA_PAYMENT_PENDING: 'Extras pendentes',
    EXTRA_PAYMENT_PAID: 'Extras pagos',
    READY_FOR_EDITING: 'Aguardando edição',
    FINAL_PUBLISHED: 'Final publicada',
    FINAL_VIEWED: 'Final visualizada',
    FINAL_DOWNLOADED: 'Download iniciado',
    COMPLETED: 'Finalizada',
    ARCHIVED: 'Arquivada',
  };
  return labels[status] || status || 'Não informado';
};

const sanitizeDownloadName = (value: unknown, fallback: string) => {
  const raw = cleanText(value) || fallback;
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
  const raw = cleanText(value, 120)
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
  const filePath = path.resolve(privateUploadsDir, String(photo?.url || ''));
  if (!filePath.startsWith(`${privateUploadsDir}${path.sep}`)) return null;
  return filePath;
};

const finalPublishedStatuses = new Set(['FINAL_PUBLISHED', 'FINAL_VIEWED', 'FINAL_DOWNLOADED', 'COMPLETED']);

const photoAuditName = (photo: any) => sanitizeDownloadName(photo?.originalName || photo?.url || `foto-${photo?.id || 'sem-id'}`, `foto-${photo?.id || 'sem-id'}`);

const recomputeGalleryOrders = async (tx: any, orderIds: number[]) => {
  const uniqueIds = [...new Set(orderIds.filter((id) => Number.isFinite(id)))];
  for (const orderId of uniqueIds) {
    const order = await tx.galleryOrder.findUnique({ where: { id: orderId }, include: { items: true } } as any);
    if (!order) continue;
    const subtotalCents = (order.items ?? []).reduce((sum: number, item: any) => {
      const quantity = Math.max(0, Number(item.quantity || 0));
      const price = Math.max(0, Number(item.unitPriceCents || 0));
      return sum + quantity * price;
    }, 0);
    const discountCents = Math.min(Math.max(0, Number(order.discountCents || 0)), subtotalCents);
    await tx.galleryOrder.update({
      where: { id: orderId },
      data: {
        subtotalCents,
        discountCents,
        totalCents: Math.max(0, subtotalCents - discountCents),
      } as any,
    });
  }
};

const removeGalleryPhotosFromDatabase = async (tx: any, gallery: any, photos: any[]) => {
  const photoIds = photos.map((photo: any) => photo.id);
  if (!photoIds.length) return { removedOrderItemCount: 0, affectedOrderIds: [] as number[] };

  const orderItems = await tx.galleryOrderItem.findMany({
    where: { photoId: { in: photoIds } },
    select: { id: true, orderId: true },
  } as any);
  const affectedOrderIds: number[] = [...new Set<number>(orderItems.map((item: any) => Number(item.orderId)).filter(Number.isFinite))];

  if (orderItems.length) {
    await tx.galleryOrderItem.deleteMany({ where: { id: { in: orderItems.map((item: any) => item.id) } } } as any);
  }
  await tx.galleryPhoto.deleteMany({ where: { galleryId: gallery.id, id: { in: photoIds } } } as any);
  await recomputeGalleryOrders(tx, affectedOrderIds);

  return { removedOrderItemCount: orderItems.length, affectedOrderIds };
};

const webImageContentType = (filePath: string) => {
  const ext = path.extname(filePath).toLowerCase();
  if (['.jpg', '.jpeg', '.jfif', '.pjpeg', '.pjp'].includes(ext)) return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return null;
};

const previewDiagnosticsFor = (photo: any) => {
  const filePath = resolvePrivatePhotoPath(photo);
  if (!filePath) {
    return { status: 'INVALID_PATH', message: 'Preview indisponível', detail: 'Caminho inválido' };
  }
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile()) {
      return { status: 'ORIGINAL_NOT_FOUND', message: 'Arquivo original não encontrado', detail: 'Caminho não é arquivo' };
    }
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch (error: any) {
    if (error?.code === 'ENOENT') {
      return { status: 'ORIGINAL_NOT_FOUND', message: 'Arquivo original não encontrado', detail: 'Reupload necessário' };
    }
    return { status: 'READ_ERROR', message: 'Preview indisponível', detail: 'Backend sem leitura do arquivo' };
  }
  if (!webImageContentType(filePath)) {
    return { status: 'UNSUPPORTED_FORMAT', message: 'Formato não suportado para preview', detail: 'Reupload necessário' };
  }
  return { status: 'AVAILABLE', message: null, detail: null };
};

const withPreviewDiagnostics = (photo: any) => ({
  ...photo,
  fileName: photoDownloadName(photo),
  previewStatus: previewDiagnosticsFor(photo),
});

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
    const buffer = await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize({ width: safePreviewWidth(req.query.width), withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (error) {
    const contentType = webImageContentType(filePath);
    if (!contentType) {
      return res.status(415).json({ message: 'Formato não suportado para preview.' });
    }
    console.warn('Admin gallery preview transform fallback:', sanitizedRouteError(error, { photoId: photo?.id, route: 'admin-gallery-preview' }));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(filePath);
  }
};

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

router.get('/', authenticateToken, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';
  try {
    const galleries = await prisma.clientGallery.findMany({
      where: {
        ...(!includeArchived ? { status: { not: 'ARCHIVED' } } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { client: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        client: true,
        contract: { include: { quote: true } },
        orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
        _count: { select: { photos: true, orders: true } },
      } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });
    res.json({ galleries });
  } catch (error) {
    console.error('List galleries error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const { title, clientId, leadId, contractId, includedPhotosCount, extraPhotoPriceCents, promotionalText } = req.body ?? {};
  const galleryTitle = typeof title === 'string' ? title.trim() : '';
  if (!galleryTitle) return res.status(400).json({ message: 'Título é obrigatório.' });
  if (typeof clientId !== 'number') return res.status(400).json({ message: 'clientId é obrigatório.' });

  try {
    const commercial = await getCommercialSettings(prisma);
    const extras = Array.isArray(commercial.extras) ? commercial.extras : [];
    const defaultExtraPhoto = extras.find((item: any) => item.key === 'extra_photo')?.priceCents ?? EXTRA_PHOTO_PRICE_CENTS;
    const gallery = await prisma.clientGallery.create({
      data: {
        title: galleryTitle,
        accessToken: token(),
        accessCode: await createUniqueAccessCode(),
        phase: 'SELECTION',
        status: 'DRAFT',
        includedPhotosCount: Math.max(0, Number(includedPhotosCount) || 0),
        extraPhotoPriceCents: Math.max(0, Number(extraPhotoPriceCents) || defaultExtraPhoto),
        promotionalText: cleanText(promotionalText, 500) || null,
        clientId,
        leadId: typeof leadId === 'number' ? leadId : null,
        contractId: typeof contractId === 'number' ? contractId : null,
      } as any,
      include: { client: true } as any,
    });
    await prisma.activityEvent.create({
      data: {
        type: 'SELECTION_GALLERY_CREATED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: {
          galleryId: gallery.id,
          action: 'created',
          status: gallery.status,
          accessTokenSuffix: gallery.accessToken.slice(-4),
          accessCodeSuffix: gallery.accessCode ? gallery.accessCode.slice(-4) : null,
        },
      } as any,
    });
    res.json({
      gallery: {
        ...gallery,
        photos: (gallery.photos ?? []).filter((photo: any) => hasLocalUpload(photo.url, privateUploadsDir)),
      },
    });
  } catch (error) {
    console.error('Create gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:token/extras/payment/start', galleryPaymentLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.token);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { accessToken },
      include: {
        client: true,
        orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
      } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });
    if (gallery.status === 'ARCHIVED' || gallery.status === 'CANCELLED') {
      return res.status(409).json({ message: 'Galeria indisponível para pagamento.' });
    }

    const order = latestSelectionOrder(gallery);
    if (!order || Number(order.totalCents || 0) <= 0) {
      return res.status(409).json({ message: 'Não há fotos extras pendentes para pagamento.' });
    }
    if (order.status === 'PAID' || (order.payments ?? []).some((payment: any) => payment.status === 'PAID')) {
      return res.status(409).json({ message: 'Extras já confirmados como pagos.' });
    }

    const existingPayment = (order.payments ?? []).find((payment: any) => payment.status === 'PENDING') ?? null;
    const payment = existingPayment ?? await prisma.payment.create({
      data: {
        orderId: order.id,
        amountCents: order.totalCents,
        currency: order.currency || 'BRL',
        status: 'PENDING',
        method: 'InfinitePay',
      } as any,
    });

    if (payment.amountCents !== order.totalCents) {
      return res.status(409).json({ message: 'Valor do pagamento pendente não corresponde ao pedido de extras atual.' });
    }

    const checkout = await createInfinitePayCheckout({
      paymentId: payment.id,
      amountCents: payment.amountCents,
      currency: payment.currency,
      orderId: order.id,
      accessToken,
      orderNsu: payment.externalRef || buildOrderNsu('EXTRAS', payment.id),
      description: `Fotos extras - galeria ${gallery.id}`,
      customer: { name: gallery.client?.name, email: gallery.client?.email, phone: gallery.client?.phone },
      redirectUrl: galleryExtrasRedirectUrl(accessToken),
      webhookUrl: infinitePayWebhookUrl(),
    });

    if (!payment.externalRef && checkout.externalRef) {
      await prisma.payment.update({ where: { id: payment.id }, data: { externalRef: checkout.externalRef } } as any);
    }

    await recordActivityEvent(prisma, {
      type: 'EXTRA_PAYMENT_CHECKOUT_CREATED',
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId,
      data: {
        galleryId: gallery.id,
        orderId: order.id,
        paymentId: payment.id,
        amountCents: payment.amountCents,
        provider: 'infinitepay',
        externalRef: checkout.externalRef,
        checkoutUrl: checkout.checkoutUrl,
        status: checkout.status,
      },
    });

    const updatedPayment = await prisma.payment.findUnique({ where: { id: payment.id } } as any);
    res.json({ payment: publicPayment(updatedPayment), checkout });
  } catch (error) {
    console.error('Start gallery extras payment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:token/extras/payment/status', galleryPaymentLimiter, async (req, res) => {
  const accessToken = cleanToken(req.params.token);
  if (!accessToken) return res.status(400).json({ message: 'Token inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { accessToken },
      include: { orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } } } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const order = latestSelectionOrder(gallery);
    const payment = (order?.payments ?? []).find((item: any) => item.status === 'PENDING') ?? (order?.payments ?? [])[0] ?? null;
    let provider = null;
    if (payment?.status === 'PENDING' && payment.externalRef) {
      provider = await checkPaymentStatus({ orderNsu: payment.externalRef });
      if (provider.checked && provider.status === 'PAID') {
        await applyInfinitePayPaymentUpdate(prisma, {
          payload: { ...((provider.payload ?? {}) as any), order_nsu: payment.externalRef, paymentId: payment.id },
          source: 'status_check',
        });
      }
    }

    const nextPayment = payment ? await prisma.payment.findUnique({ where: { id: payment.id } } as any) : null;
    res.json({ payment: publicPayment(nextPayment), provider });
  } catch (error) {
    console.error('Get gallery extras payment status error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id/selection/pdf', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: {
        client: true,
        photos: { orderBy: { order: 'asc' } },
        orders: {
          include: {
            items: { include: { photo: true }, orderBy: { id: 'asc' } },
            payments: { orderBy: { createdAt: 'desc' } },
          },
          orderBy: { createdAt: 'desc' },
        },
      } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const order = latestSelectionOrder(gallery);
    const selectedItems = (order?.items ?? [])
      .filter((item: any) => item.photoId && item.photo);
    if (!order || !selectedItems.length) {
      return res.status(409).json({ message: 'A seleção ainda não foi enviada pela cliente.' });
    }

    const displayItems = decorateSelectedGalleryPhotosForDisplay(selectedItems, gallery);
    const rows = await Promise.all(
      displayItems.map(async (display: any) => {
        const photo = display.item.photo;
        return {
          index: display.index,
          photo,
          fileName: realPhotoFileName(photo, display.index - 1),
          thumbnail: await selectionThumbnailDataUri(photo),
          isExtra: display.isExtra,
          unitPriceCents: display.unitPriceCents,
        };
      }),
    );

    const extrasCount = rows.filter((row) => row.isExtra).length;
    const extraSubtotalCents = rows.reduce((sum, row) => sum + (row.isExtra ? row.unitPriceCents : 0), 0);
    const totalExtrasCents = Math.max(0, Number(order.totalCents || 0)) || extraSubtotalCents;
    const payment = (order.payments ?? [])[0] ?? null;
    const selectionPhotosCount = (gallery.photos ?? []).filter((photo: any) => String(photo.kind || 'SELECTION').toUpperCase() !== 'FINAL').length;
    const submittedAt = order.submittedAt || gallery.selectionSubmittedAt || order.createdAt;
    const html = buildSelectionPdfHtml({
      gallery,
      order,
      rows,
      selectionPhotosCount,
      extrasCount,
      totalExtrasCents,
      paymentStatus: paymentStatusLabel(payment?.status),
      submittedAt,
    });
    const pdf = await renderSelectionPdf(html);
    const fileName = selectionPdfFileName(gallery);

    await recordActivityEvent(prisma, {
      type: 'GALLERY_SELECTION_PDF_EXPORTED',
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId,
      data: {
        galleryId: gallery.id,
        orderId: order.id,
        selectedCount: rows.length,
        extrasCount,
        totalExtrasCents,
        missingPreviewCount: rows.filter((row) => !row.thumbnail).length,
      },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(pdf);
  } catch (error) {
    console.error('Export gallery selection PDF error:', sanitizedRouteError(error, { galleryId: id, documentKind: 'GALLERY_SELECTION_PDF' }));
    return res.status(500).json({ message: 'Erro ao gerar PDF da seleção.' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: {
        client: true,
        contract: { include: { quote: { include: { items: true } }, payments: true } },
        photos: { orderBy: { order: 'asc' } },
        orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
      } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });
    res.json({ gallery: { ...gallery, photos: (gallery.photos ?? []).map(withPreviewDiagnostics) } });
  } catch (error) {
    console.error('Get gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id/photos/:photoId/preview', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  const photoId = Number(req.params.photoId);
  if (!Number.isFinite(id) || !Number.isFinite(photoId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const photo = await prisma.galleryPhoto.findUnique({ where: { id: photoId } } as any);
    if (!photo || photo.galleryId !== id) return res.status(404).json({ message: 'Foto não encontrada.' });

    await sendPrivatePhotoPreview(req, res, photo);
  } catch (error) {
    console.error('Get admin gallery preview error:', sanitizedRouteError(error, { galleryId: id, photoId, route: 'admin-gallery-preview' }));
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id/photos/:photoId/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  const photoId = Number(req.params.photoId);
  if (!Number.isFinite(id) || !Number.isFinite(photoId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const photo = await prisma.galleryPhoto.findUnique({ where: { id: photoId } } as any);
    if (!photo || photo.galleryId !== id) return res.status(404).json({ message: 'Foto não encontrada.' });
    if (String(photo.kind || '').toUpperCase() !== 'FINAL') {
      return res.status(403).json({ message: 'Download em alta resolução é permitido apenas para fotos finais.' });
    }

    const filePath = resolvePrivatePhotoPath(photo);
    if (!filePath) return res.status(400).json({ message: 'Arquivo inválido.' });
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'Arquivo não encontrado.' });

    res.setHeader('Cache-Control', 'private, no-store');
    res.download(filePath, photoDownloadName(photo));
  } catch (error) {
    console.error('Admin gallery photo download error:', sanitizedRouteError(error, { galleryId: id, photoId, route: 'admin-gallery-photo-download' }));
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id/final/download.zip', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: { client: true, photos: { orderBy: { order: 'asc' } } } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photos = finalDownloadablePhotos(gallery);
    if (!photos.length) return res.status(404).json({ message: 'Nenhuma foto final disponível para download.' });

    await streamFinalGalleryZip(res, gallery, photos);
  } catch (error) {
    console.error('Admin gallery ZIP download error:', sanitizedRouteError(error, { galleryId: id, route: 'admin-gallery-final-zip' }));
    if (!res.headersSent) res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { title, isUnlocked, downloadEnabled, includedPhotosCount, extraPhotoPriceCents, promotionalText, status } = req.body ?? {};
  const nextUnlocked = isUnlocked !== undefined ? Boolean(isUnlocked) : undefined;
  const nextStatus = typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : undefined;
  const updatesSelectionSettings =
    Number.isFinite(Number(includedPhotosCount)) ||
    Number.isFinite(Number(extraPhotoPriceCents)) ||
    typeof promotionalText === 'string';
  const confirmSelectionChange = req.body?.confirmSelectionChange === true;

  try {
    const currentForAutomation = nextStatus === 'SENT'
      ? await prisma.clientGallery.findUnique({
          where: { id },
          include: { contract: { include: { quote: { include: { lead: true } } } } } as any,
        })
      : null;
    const portfolioGallery = isPortfolioSessionContract(currentForAutomation?.contract);
    const gallerySentAutomationKey = portfolioGallery ? 'PORTFOLIO_GALLERY_SENT_WAIT_SELECTION' : 'SELECTION_GALLERY_SENT_WAIT_SELECTION';
    if (nextStatus === 'SENT' && !(await isAutomationEnabled(prisma, gallerySentAutomationKey))) {
      await logAutomation(prisma, {
        key: gallerySentAutomationKey,
        status: 'SKIPPED',
        message: portfolioGallery
          ? 'Envio/espera da galeria de escolha de Ensaio de Portfólio desligado pela admin.'
          : 'Envio automático da galeria de escolha desligado pela admin.',
        data: { galleryId: id },
      });
      return res.status(409).json({ message: 'Automação de envio/espera da galeria de escolha está desligada.' });
    }

    const current = updatesSelectionSettings
      ? await prisma.clientGallery.findUnique({
          where: { id },
          include: { orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } } } as any,
        })
      : null;
    if (updatesSelectionSettings && !current) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const nextIncludedPhotosCount = Number.isFinite(Number(includedPhotosCount))
      ? Math.max(0, Number(includedPhotosCount))
      : Number(current?.includedPhotosCount ?? 0);
    const nextExtraPhotoPriceCents = Number.isFinite(Number(extraPhotoPriceCents))
      ? Math.max(0, Number(extraPhotoPriceCents))
      : Number(current?.extraPhotoPriceCents ?? 0);
    const changesSelectionMath = Boolean(current) && (
      nextIncludedPhotosCount !== Number(current.includedPhotosCount ?? 0) ||
      nextExtraPhotoPriceCents !== Number(current.extraPhotoPriceCents ?? 0)
    );

    if (changesSelectionMath && galleryHasPaidExtras(current)) {
      return res.status(409).json({ message: 'Esta galeria já tem extras pagos. O valor da foto extra não pode ser alterado para preservar o pedido pago.' });
    }
    if (changesSelectionMath && galleryHasPendingExtras(current)) {
      return res.status(409).json({ message: 'Esta galeria já tem pagamento de extras pendente. Cancele ou resolva o pedido antes de alterar fotos inclusas ou valor da foto extra.' });
    }
    if (changesSelectionMath && galleryHasSubmittedSelection(current) && !confirmSelectionChange) {
      return res.status(409).json({
        code: 'GALLERY_SELECTION_CHANGE_REQUIRES_CONFIRMATION',
        message: 'Esta galeria já tem seleção enviada. Alterar o valor da foto extra pode alterar o cálculo de extras.',
      });
    }

    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: {
        ...(typeof title === 'string' ? { title: title.trim() || undefined } : {}),
        ...(nextUnlocked !== undefined ? { isUnlocked: nextUnlocked, unlockedAt: nextUnlocked ? new Date() : null } : {}),
        ...(downloadEnabled !== undefined ? { downloadEnabled: Boolean(downloadEnabled) } : {}),
        ...(Number.isFinite(Number(includedPhotosCount)) ? { includedPhotosCount: Math.max(0, Number(includedPhotosCount)) } : {}),
        ...(Number.isFinite(Number(extraPhotoPriceCents)) ? { extraPhotoPriceCents: Math.max(0, Number(extraPhotoPriceCents)) } : {}),
        ...(typeof promotionalText === 'string' ? { promotionalText: cleanText(promotionalText, 500) || null } : {}),
        ...(nextStatus ? { status: nextStatus } : {}),
      } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });
    if (updatesSelectionSettings && current) {
      await recordActivityEvent(prisma, {
        type: 'GALLERY_SETTINGS_UPDATED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: {
          galleryId: gallery.id,
          before: {
            includedPhotosCount: current.includedPhotosCount,
            extraPhotoPriceCents: current.extraPhotoPriceCents,
            promotionalText: current.promotionalText ?? null,
          },
          after: {
            includedPhotosCount: gallery.includedPhotosCount,
            extraPhotoPriceCents: gallery.extraPhotoPriceCents,
            promotionalText: gallery.promotionalText ?? null,
          },
          confirmedSelectionChange: confirmSelectionChange,
          legacyEndpoint: true,
        },
      });
    }
    if (nextStatus === 'SENT') {
      await recordActivityEvent(prisma, {
        type: 'SELECTION_GALLERY_SENT',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id },
      });
      await logAutomation(prisma, {
        key: gallerySentAutomationKey,
        status: 'RUN',
        message: portfolioGallery
          ? 'Galeria de escolha do Ensaio de Portfólio enviada e aguardando seleção.'
          : 'Galeria de escolha enviada e aguardando seleção.',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id, contractId: currentForAutomation?.contractId ?? null },
      });
    }
    res.json({ gallery });
  } catch (error) {
    console.error('Update gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id/settings', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const includedPhotosCount = Number(req.body?.includedPhotosCount);
  const extraPhotoPriceCents = Number(req.body?.extraPhotoPriceCents);
  const promotionalText = typeof req.body?.promotionalText === 'string'
    ? req.body.promotionalText
    : typeof req.body?.selectionNote === 'string'
      ? req.body.selectionNote
      : '';
  const confirmSelectionChange = req.body?.confirmSelectionChange === true;

  if (!Number.isFinite(includedPhotosCount) || includedPhotosCount < 0) {
    return res.status(400).json({ message: 'Fotos inclusas deve ser um número maior ou igual a zero.' });
  }
  if (!Number.isFinite(extraPhotoPriceCents) || extraPhotoPriceCents < 0) {
    return res.status(400).json({ message: 'Valor da foto extra deve ser maior ou igual a zero.' });
  }

  try {
    const current = await prisma.clientGallery.findUnique({
      where: { id },
      include: { orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } } } as any,
    });
    if (!current) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const nextIncludedPhotosCount = Math.max(0, Math.round(includedPhotosCount));
    const nextExtraPhotoPriceCents = Math.max(0, Math.round(extraPhotoPriceCents));
    const changesSelectionMath =
      nextIncludedPhotosCount !== Number(current.includedPhotosCount ?? 0) ||
      nextExtraPhotoPriceCents !== Number(current.extraPhotoPriceCents ?? 0);

    if (changesSelectionMath && galleryHasPaidExtras(current)) {
      return res.status(409).json({ message: 'Esta galeria já tem extras pagos. O valor da foto extra não pode ser alterado para preservar o pedido pago.' });
    }
    if (changesSelectionMath && galleryHasPendingExtras(current)) {
      return res.status(409).json({ message: 'Esta galeria já tem pagamento de extras pendente. Cancele ou resolva o pedido antes de alterar fotos inclusas ou valor da foto extra.' });
    }
    if (changesSelectionMath && galleryHasSubmittedSelection(current) && !confirmSelectionChange) {
      return res.status(409).json({
        code: 'GALLERY_SELECTION_CHANGE_REQUIRES_CONFIRMATION',
        message: 'Esta galeria já tem seleção enviada. Alterar o valor da foto extra pode alterar o cálculo de extras.',
      });
    }

    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: {
        includedPhotosCount: nextIncludedPhotosCount,
        extraPhotoPriceCents: nextExtraPhotoPriceCents,
        promotionalText: cleanText(promotionalText, 500) || null,
      } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });

    await recordActivityEvent(prisma, {
      type: 'GALLERY_SETTINGS_UPDATED',
      clientId: gallery.clientId,
      leadId: gallery.leadId ?? null,
      data: {
        galleryId: gallery.id,
        before: {
          includedPhotosCount: current.includedPhotosCount,
          extraPhotoPriceCents: current.extraPhotoPriceCents,
          promotionalText: current.promotionalText ?? null,
        },
        after: {
          includedPhotosCount: gallery.includedPhotosCount,
          extraPhotoPriceCents: gallery.extraPhotoPriceCents,
          promotionalText: gallery.promotionalText ?? null,
        },
        confirmedSelectionChange: confirmSelectionChange,
      },
    });

    res.json({ gallery });
  } catch (error) {
    console.error('Update gallery settings error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/photos/upload', authenticateToken, upload.array('photos', 200), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const requestedKind = String(req.query.kind || req.body?.kind || 'SELECTION').toUpperCase();
  const kind = galleryPhases.has(requestedKind) ? requestedKind : 'SELECTION';

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: { photos: { orderBy: { order: 'asc' } } } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) return res.status(400).json({ message: 'Nenhuma foto enviada.' });

    const startOrder = (gallery.photos?.length ?? 0) || 0;
    const created = await Promise.all(
      files.map((file, index) =>
        prisma.galleryPhoto.create({
          data: {
            galleryId: id,
            url: file.filename,
            order: startOrder + index,
            kind,
            originalName: file.originalname || null,
            downloadable: kind === 'FINAL',
          } as any,
        })
      )
    );

    await prisma.activityEvent.create({
      data: {
        type: kind === 'FINAL' ? 'FINAL_GALLERY_CREATED' : 'SELECTION_GALLERY_CREATED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id, photoCount: created.length, kind },
      } as any,
    });

    res.status(201).json({ photos: created });
  } catch (error) {
    console.error('Upload gallery photos error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/final/publish', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: {
        phase: 'FINAL',
        status: 'FINAL_PUBLISHED',
        downloadEnabled: true,
        isUnlocked: true,
        unlockedAt: new Date(),
        finalPublishedAt: new Date(),
      } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'FINAL_GALLERY_PUBLISHED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id },
      } as any,
    });
    await createAutomationTaskIfEnabled(prisma, 'FINAL_GALLERY_PUBLISHED_NOTIFY_CLIENT', {
      kind: 'FOLLOW_UP',
      dueAt: new Date(),
      title: `Notificar cliente da galeria final: ${gallery.title}`,
      body: 'Galeria final publicada. Enviar aviso pelo canal configurado/manual sem expor link em logs.',
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId,
      metadata: { galleryId: gallery.id },
    });
    await notifyFinalGalleryPublished(prisma, gallery);

    res.json({ gallery });
  } catch (error) {
    console.error('Publish final gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/complete', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: { status: 'COMPLETED', deliveredAt: new Date() } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'FINAL_DELIVERY_COMPLETED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: { galleryId: gallery.id },
      } as any,
    });

    res.json({ gallery });
  } catch (error) {
    console.error('Complete final delivery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: { status: 'ARCHIVED', isUnlocked: false, downloadEnabled: false } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'GALLERY_ARCHIVED',
      clientId: gallery.clientId,
      leadId: gallery.leadId ?? null,
      data: { galleryId: gallery.id, previousAction: 'admin_archive' },
    });
    res.json({ gallery });
  } catch (error) {
    console.error('Archive gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.update({
      where: { id },
      data: { status: 'DRAFT' } as any,
      include: { client: true, _count: { select: { photos: true, orders: true } } } as any,
    });
    await recordActivityEvent(prisma, {
      type: 'GALLERY_RESTORED',
      clientId: gallery.clientId,
      leadId: gallery.leadId ?? null,
      data: { galleryId: gallery.id },
    });
    res.json({ gallery });
  } catch (error) {
    console.error('Restore gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: { photos: true, orders: { include: { payments: true } } } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });
    const finalPhotos = (gallery.photos ?? []).filter((photo: any) => String(photo.kind || '').toUpperCase() === 'FINAL');
    if (['FINAL_PUBLISHED', 'COMPLETED'].includes(String(gallery.status)) || finalPhotos.length > 0) {
      return res.status(409).json({ message: 'Galeria final/publicada não pode ser excluída de forma perigosa. Arquive ou despublique.' });
    }
    if ((gallery.orders ?? []).length > 0) {
      return res.status(409).json({ message: 'Galeria possui seleção/pedido/pagamento vinculado. Arquive em vez de excluir.' });
    }
    if (gallery.status !== 'DRAFT') {
      return res.status(409).json({ message: 'Apenas galeria rascunho sem pedidos pode ser excluída. Arquive esta galeria.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }

    for (const photo of gallery.photos ?? []) {
      const filePath = path.resolve(privateUploadsDir, photo.url);
      if (filePath.startsWith(`${privateUploadsDir}${path.sep}`) && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await recordActivityEvent(prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId,
      data: { entity: 'ClientGallery', id: gallery.id, photoCount: gallery.photos?.length ?? 0 },
    });
    await prisma.clientGallery.delete({ where: { id } } as any);
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete gallery error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id/photos/reorder', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const { photoIds } = req.body ?? {};
  const ids: number[] = Array.isArray(photoIds) ? photoIds.map((v) => Number(v)).filter(Number.isFinite) : [];
  try {
    await Promise.all(
      ids.map((pid, index) => prisma.galleryPhoto.update({ where: { id: pid }, data: { order: index } } as any))
    );
    const photos = await prisma.galleryPhoto.findMany({ where: { galleryId: id }, orderBy: { order: 'asc' } } as any);
    res.json({ photos });
  } catch (error) {
    console.error('Reorder gallery photos error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/photos/remove-all', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  if (req.body?.confirmationText !== 'REMOVER TODAS') {
    return res.status(400).json({ message: 'Confirme digitando REMOVER TODAS.' });
  }

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: {
        photos: true,
        orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
      } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    if (finalPublishedStatuses.has(String(gallery.status || '').toUpperCase())) {
      return res.status(409).json({ message: 'Galeria final publicada/finalizada não permite remoção total. Arquive ou cancele a galeria antes.' });
    }

    const photos = gallery.photos ?? [];
    if (!photos.length) return res.json({ ok: true, removedCount: 0, gallery: { ...gallery, photos: [] } });

    const selectedPhotoIds = new Set<number>();
    for (const order of gallery.orders ?? []) {
      for (const item of order.items ?? []) {
        if (item.photoId) selectedPhotoIds.add(item.photoId);
      }
    }
    const selectedRemovedCount = photos.filter((photo: any) => selectedPhotoIds.has(photo.id)).length;
    if (selectedRemovedCount > 0 && req.body?.confirmSelectionInvalidation !== true) {
      return res.status(409).json({ message: 'Esta galeria já tem seleção da cliente. Confirme que deseja invalidar a seleção.' });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const removal = await removeGalleryPhotosFromDatabase(tx, gallery, photos);
      await recordActivityEvent(tx, {
        type: 'GALLERY_ALL_PHOTOS_REMOVED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: {
          galleryId: gallery.id,
          removedCount: photos.length,
          selectedRemovedCount,
          orderItemsRemovedCount: removal.removedOrderItemCount,
          actorUserId: (req as any).user?.id ?? null,
          physicalFilesPreserved: true,
        },
      });
      return removal;
    });

    const updated = await prisma.clientGallery.findUnique({
      where: { id },
      include: {
        client: true,
        contract: { include: { quote: { include: { items: true } }, payments: true } },
        photos: { orderBy: { order: 'asc' } },
        orders: { include: { items: true, payments: true }, orderBy: { createdAt: 'desc' } },
      } as any,
    });

    res.json({
      ok: true,
      removedCount: photos.length,
      selectedRemovedCount,
      orderItemsRemovedCount: result.removedOrderItemCount,
      gallery: updated ? { ...updated, photos: (updated.photos ?? []).map(withPreviewDiagnostics) } : null,
    });
  } catch (error) {
    console.error('Remove all gallery photos error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id/photos/:photoId', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  const photoId = Number(req.params.photoId);
  if (!Number.isFinite(id) || !Number.isFinite(photoId)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const gallery = await prisma.clientGallery.findUnique({
      where: { id },
      include: { orders: { include: { items: true, payments: true } } } as any,
    });
    if (!gallery) return res.status(404).json({ message: 'Galeria não encontrada.' });

    const photo = await prisma.galleryPhoto.findUnique({ where: { id: photoId } } as any);
    if (!photo || photo.galleryId !== id) return res.status(404).json({ message: 'Foto não encontrada.' });

    const selected = (gallery.orders ?? []).some((order: any) => (order.items ?? []).some((item: any) => item.photoId === photoId));
    const finalPhoto = String(photo.kind || '').toUpperCase() === 'FINAL';
    const finalPublished = finalPublishedStatuses.has(String(gallery.status || '').toUpperCase());

    if (selected && req.body?.confirmSelected !== true) {
      return res.status(409).json({ message: 'Esta foto já foi selecionada pela cliente. Confirme a remoção.' });
    }
    if ((finalPhoto || finalPublished) && req.body?.confirmFinal !== true) {
      return res.status(409).json({ message: 'Foto final ou galeria publicada exige confirmação forte.' });
    }

    const filePath = resolvePrivatePhotoPath(photo);
    if (!filePath) return res.status(400).json({ message: 'Caminho de arquivo inválido.' });
    const fileExists = fs.existsSync(filePath);

    const result = await prisma.$transaction(async (tx: any) => {
      const removal = await removeGalleryPhotosFromDatabase(tx, gallery, [photo]);
      await recordActivityEvent(tx, {
        type: selected ? 'GALLERY_SELECTED_PHOTO_REMOVED' : 'GALLERY_PHOTO_REMOVED',
        clientId: gallery.clientId,
        leadId: gallery.leadId ?? null,
        data: {
          galleryId: gallery.id,
          photoId: photo.id,
          kind: photo.kind,
          fileName: photoAuditName(photo),
          fileExists,
          selected,
          finalPhoto,
          finalPublished,
          orderItemsRemovedCount: removal.removedOrderItemCount,
          actorUserId: (req as any).user?.id ?? null,
          physicalFilePreserved: true,
        },
      });
      return removal;
    });

    res.json({ ok: true, removedPhotoId: photoId, selected, finalPhoto, orderItemsRemovedCount: result.removedOrderItemCount });
  } catch (error) {
    console.error('Delete gallery photo error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export { privateUploadsDir };
export default router;
