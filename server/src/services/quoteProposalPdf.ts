import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { commercialSnapshot, defaultExtras } from './commercial.js';
import { officialContacts, publicContactEmail } from '../config/officialContacts.js';

type PrismaLike = any;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.resolve(__dirname, '../../uploads');
const projectRoot = path.resolve(__dirname, '../../..');
const publicUploadsRoot = path.resolve(projectRoot, 'uploads');
const privateUploadsRoot = path.resolve(__dirname, '../../private_uploads');
const referencesRoot = path.resolve(projectRoot, '_references');
const studioQuoteTemplatePath = path.resolve(__dirname, '../../private_templates/quotes/Proposta de ensaio studio 2.0.pdf');

const PAGE_W = 595;
const PAGE_H = 842;
const M = 46;

type TemplateKind = 'external' | 'studio';
type FontKey = 'F1' | 'F2' | 'F3';

type PreparedImage = {
  id: string;
  source: string;
  sourceLabel: string;
  sourceType: string;
  projectId?: number | null;
  projectTitle?: string | null;
  category?: string | null;
  tags: string[];
  isPublished: boolean;
  isActive: boolean;
  filePath: string;
  publicPath: string;
  reason: string;
  width: number;
  height: number;
  data: Buffer;
  score: number;
  keywordScore: number;
};

type PageSpec = {
  background: string;
  ops: string[];
};

type PdfBuildResult = {
  buffer: Buffer;
  template: TemplateKind;
  warnings: string[];
  imageSources: string[];
  imageAudit: ImageAuditRecord[];
  mayraPortraitSource: string | null;
};

type ImageDrawMode = 'cover' | 'contain';

type ImageAuditRecord = {
  sourceType: string;
  projectId?: number | null;
  projectTitle?: string | null;
  category?: string | null;
  tags: string[];
  isPublished: boolean;
  isActive: boolean;
  publicPath: string;
  filePath: string;
  reason: string;
};

type ImageCandidate = {
  source: string;
  label: string;
  score: number;
  keywordScore: number;
  audit: ImageAuditRecord;
};

type ProposalPackage = {
  id: string;
  packageKey: string;
  name: string;
  serviceType: string;
  category: string;
  priceCents: number;
  installments: string | null;
  photosIncluded: number;
  duration: string;
  description: string;
};

type SelectedProposalPackage = {
  id: string;
  name: string;
  serviceType: string;
  category: string;
  priceCents: number;
  photosIncluded: number;
  duration: string;
  description: string;
  includedItems: string[];
  extras: string[];
};

type ProposalCommercialInfo = {
  extraPhotoLine: string;
  extraHourLine: string;
  reservationLine: string;
  paymentLine: string;
  deliveryLine: string;
  validityLine: string;
  reservationPercent: number;
  quoteValidityDays: number;
  paymentMethod: string;
  hasChosenPayment: boolean;
  originalCents: number;
  discountCents: number;
  finalCents: number;
  reservationCents: number;
  remainingCents: number;
};

const colors = {
  black: '#070606',
  offBlack: '#11100f',
  paper: '#f4efe8',
  warmPaper: '#d9c8b6',
  wine: '#5a1f2d',
  wineDark: '#321118',
  blush: '#f4c7d7',
  gold: '#c3a36d',
  white: '#ffffff',
  muted: '#d2c2b7',
  ink: '#15110f',
  softInk: '#544942',
};

const normalize = (value: any) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const visibleText = (value: any, fallback = '') => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  return text || fallback;
};

const stringList = (value: any) =>
  Array.isArray(value) ? value.map((item) => visibleText(item)).filter(Boolean) : [];

const pdfText = (value: any) =>
  visibleText(value)
    .normalize('NFC')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();

const escapePdf = (value: any) => pdfText(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const hexToRgb = (hex: string) => {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const fillPage = (page: PageSpec) => {
  const [r, g, b] = hexToRgb(page.background);
  page.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 0 0 ${PAGE_W} ${PAGE_H} re f`);
};

const addRect = (page: PageSpec, x: number, y: number, w: number, h: number, color: string, opacity?: number) => {
  const [r, g, b] = hexToRgb(color);
  page.ops.push('q');
  if (opacity !== undefined && opacity < 1) page.ops.push(`/GS${Math.round(opacity * 100)} gs`);
  page.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${x} ${y} ${w} ${h} re f`);
  page.ops.push('Q');
};

const addLine = (page: PageSpec, x1: number, y1: number, x2: number, y2: number, color: string, width = 0.8, opacity = 1) => {
  const [r, g, b] = hexToRgb(color);
  page.ops.push('q');
  if (opacity < 1) page.ops.push(`/GS${Math.round(opacity * 100)} gs`);
  page.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  page.ops.push('Q');
};

const addStrokeRect = (page: PageSpec, x: number, y: number, w: number, h: number, color: string, width = 0.8, opacity = 1) => {
  const [r, g, b] = hexToRgb(color);
  page.ops.push('q');
  if (opacity < 1) page.ops.push(`/GS${Math.round(opacity * 100)} gs`);
  page.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${width} w ${x} ${y} ${w} ${h} re S`);
  page.ops.push('Q');
};

const graphicsStateResources = () => {
  const entries: string[] = [];
  for (let value = 1; value <= 99; value += 1) {
    const opacity = (value / 100).toFixed(2);
    entries.push(`/GS${value} << /ca ${opacity} /CA ${opacity} >>`);
  }
  return `<< ${entries.join(' ')} >>`;
};

const textWidth = (text: string, size: number) => pdfText(text).length * size * 0.49;

const fitSize = (text: string, maxWidth: number, targetSize: number, minSize = 12) => {
  let size = targetSize;
  while (size > minSize && textWidth(text, size) > maxWidth) size -= 1;
  return size;
};

const addText = (
  page: PageSpec,
  text: string,
  x: number,
  y: number,
  size: number,
  options: { font?: FontKey; color?: string; align?: 'left' | 'center' | 'right'; tracking?: number; maxWidth?: number } = {},
) => {
  const safe = escapePdf(text);
  if (!safe || y < 20 || y > PAGE_H - 12) return;
  const font = options.font ?? 'F1';
  const color = options.color ?? colors.ink;
  const finalSize = options.maxWidth ? fitSize(safe, options.maxWidth, size, Math.max(7, size - 10)) : size;
  const [r, g, b] = hexToRgb(color);
  const width = textWidth(safe, finalSize);
  const tx = options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x;
  page.ops.push('BT');
  page.ops.push(`/${font} ${finalSize} Tf`);
  page.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  if (options.tracking) page.ops.push(`${options.tracking} Tc`);
  page.ops.push(`${tx.toFixed(2)} ${y.toFixed(2)} Td (${safe}) Tj`);
  page.ops.push('ET');
};

const wrapByWidth = (text: string, maxWidth: number, size: number) => {
  const words = pdfText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && textWidth(next, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
};

const addWrapped = (
  page: PageSpec,
  text: string,
  x: number,
  y: number,
  width: number,
  size: number,
  lineHeight: number,
  options: { font?: FontKey; color?: string; maxLines?: number } = {},
) => {
  let cursor = y;
  let count = 0;
  const maxLines = options.maxLines ?? 999;
  for (const paragraph of String(text).split('\n').map((item) => item.trim()).filter(Boolean)) {
    for (const line of wrapByWidth(paragraph, width, size)) {
      if (count >= maxLines || cursor < 40) return cursor;
      addText(page, line, x, cursor, size, options);
      cursor -= lineHeight;
      count += 1;
    }
    cursor -= lineHeight * 0.5;
  }
  return cursor;
};

const addTitle = (page: PageSpec, lines: string[], x: number, y: number, size: number, color: string, maxWidth = PAGE_W - 2 * M) => {
  let cursor = y;
  for (const line of lines) {
    addText(page, line, x, cursor, size, { font: 'F2', color, tracking: 0.2, maxWidth });
    cursor -= size * 0.88;
  }
  return cursor;
};

const addKicker = (page: PageSpec, text: string, x: number, y: number, color = colors.gold) =>
  addText(page, text.toUpperCase(), x, y, 8.5, { font: 'F2', color, tracking: 1.1, maxWidth: 360 });

const imageExists = async (absolute: string) => {
  try {
    const stat = await fs.stat(absolute);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
};

const getImageDimensions = async (absolute: string) => {
  try {
    const metadata = await sharp(absolute).metadata();
    if (!metadata.width || !metadata.height) return null;
    return { width: metadata.width, height: metadata.height };
  } catch {
    return null;
  }
};

const imageDrawRect = (image: PreparedImage, x: number, y: number, w: number, h: number, mode: ImageDrawMode) => {
  const scale = mode === 'cover' ? Math.max(w / image.width, h / image.height) : Math.min(w / image.width, h / image.height);
  const drawW = image.width * scale;
  const drawH = image.height * scale;
  return { x: x + (w - drawW) / 2, y: y + (h - drawH) / 2, w: drawW, h: drawH };
};

const addImage = (page: PageSpec, image: PreparedImage | null | undefined, x: number, y: number, w: number, h: number, mode: ImageDrawMode = 'cover') => {
  if (!image || w <= 0 || h <= 0 || image.width <= 0 || image.height <= 0) return false;
  const draw = imageDrawRect(image, x, y, w, h, mode);
  page.ops.push('q');
  page.ops.push(`${x} ${y} ${w} ${h} re W n`);
  page.ops.push(`${draw.w.toFixed(2)} 0 0 ${draw.h.toFixed(2)} ${draw.x.toFixed(2)} ${draw.y.toFixed(2)} cm /${image.id} Do`);
  page.ops.push('Q');
  return true;
};

const drawImageCoverSafe = (page: PageSpec, image: PreparedImage | null | undefined, x: number, y: number, w: number, h: number) =>
  addImage(page, image, x, y, w, h, 'cover');

const drawImageContainSafe = (page: PageSpec, image: PreparedImage | null | undefined, x: number, y: number, w: number, h: number) =>
  addImage(page, image, x, y, w, h, 'contain');

const formatMoney = (cents: number, currency = 'BRL') => {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  if (currency === 'BRL') return (safe / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return `${currency} ${(safe / 100).toFixed(2)}`;
};

const PAYMENT_PIX_CASH = 'PIX à vista — 5% de desconto';
const PAYMENT_PIX_SPLIT = 'PIX parcelado — 50% + 50%';
const PAYMENT_CREDIT_CARD = 'Cartão de crédito — valor total na reserva';

const normalizePaymentMethod = (method: any) => {
  const text = visibleText(method);
  const normalized = normalize(text);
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

const buildPaymentPlan = (originalCents: number, method: any) => {
  const paymentMethod = normalizePaymentMethod(method);
  const safeOriginalCents = Math.max(0, Math.round(Number(originalCents || 0)));
  if (!paymentMethod) {
    const reservationCents = Math.round(safeOriginalCents / 2);
    return {
      paymentMethod: '',
      hasChosenPayment: false,
      originalCents: safeOriginalCents,
      discountCents: 0,
      finalCents: safeOriginalCents,
      reservationCents,
      remainingCents: Math.max(0, safeOriginalCents - reservationCents),
    };
  }
  const discountCents = paymentMethod === PAYMENT_PIX_CASH ? Math.round(safeOriginalCents * 0.05) : 0;
  const finalCents = Math.max(0, safeOriginalCents - discountCents);
  const reservationCents = paymentMethod === PAYMENT_PIX_SPLIT ? Math.round(finalCents / 2) : finalCents;
  return {
    paymentMethod,
    hasChosenPayment: true,
    originalCents: safeOriginalCents,
    discountCents,
    finalCents,
    reservationCents,
    remainingCents: paymentMethod === PAYMENT_PIX_SPLIT ? Math.max(0, finalCents - reservationCents) : 0,
  };
};

const contractFormResponseForQuote = (quote: any) => {
  const leadData = quote?.lead?.data ?? {};
  return leadData?.contractForms?.[String(quote?.id)] ?? leadData?.contractFormResponse ?? null;
};

const quotePaymentMethod = (quote: any) => {
  const response = contractFormResponseForQuote(quote);
  return (
    response?.paymentData?.method ||
    response?.serviceConfirmation?.paymentMethod ||
    quote?.paymentData?.method ||
    quote?.paymentMethod ||
    quote?.metadata?.paymentMethod ||
    ''
  );
};

const formatWhatsappDisplay = (value: any) => {
  const digits = visibleText(value).replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('55')) {
    return `+${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 11) return `+55 ${digits.slice(0, 2)} ${digits.slice(2, 7)}-${digits.slice(7)}`;
  return visibleText(value, '+55 11 99817-2513');
};

const toProposalPackage = (pkg: any): ProposalPackage => ({
  id: visibleText(pkg.packageKey ?? pkg.id),
  packageKey: visibleText(pkg.packageKey ?? pkg.id),
  name: visibleText(pkg.name, 'Pacote'),
  serviceType: visibleText(pkg.serviceType),
  category: visibleText(pkg.category),
  priceCents: Number(pkg.priceCents ?? Math.round(Number(pkg.price || 0) * 100) ?? 0),
  installments: pkg.installments ? String(pkg.installments) : null,
  photosIncluded: Number(pkg.photosIncluded || 0),
  duration: visibleText(pkg.duration),
  description: visibleText(pkg.description),
});

const packageHaystack = (pkg: any) => normalize([pkg.id, pkg.packageKey, pkg.name, pkg.serviceType, pkg.category, pkg.description].join(' '));
const isStreetPackage = (pkg: any) => ['street', 'externo', 'externa', 'locacao', 'ar livre', 'outdoor'].some((term) => packageHaystack(pkg).includes(term));
const isHalfDayPackage = (pkg: any) => ['halfday', 'meia diaria', '4h', '4 horas'].some((term) => packageHaystack(pkg).includes(term));
const isFullDayPackage = (pkg: any) => !isHalfDayPackage(pkg) && ['fullday', 'diaria', '8h', '8 horas'].some((term) => packageHaystack(pkg).includes(term));
const isStudioShortPackage = (pkg: any) => !isHalfDayPackage(pkg) && !isFullDayPackage(pkg) && ['studio', 'estudio'].some((term) => packageHaystack(pkg).includes(term));

const mergeSelectedPackage = (candidate: ProposalPackage, selected: SelectedProposalPackage) => {
  if (!selectedPackageMatch(selected, candidate)) return candidate;
  return {
    ...candidate,
    id: selected.id || candidate.id,
    packageKey: selected.id || candidate.packageKey,
    name: selected.name || candidate.name,
    serviceType: selected.serviceType || candidate.serviceType,
    category: selected.category || candidate.category,
    priceCents: Number(selected.priceCents || candidate.priceCents || 0),
    photosIncluded: Number(selected.photosIncluded || candidate.photosIncluded || 0),
    duration: selected.duration || candidate.duration,
    description: selected.description || candidate.description,
  };
};

const includeSelectedPackage = (packages: ProposalPackage[], selected: SelectedProposalPackage) => {
  const merged = packages.map((item) => mergeSelectedPackage(item, selected));
  if (merged.some((item) => selectedPackageMatch(selected, item))) return merged;
  return [
    ...merged,
    {
      id: selected.id || normalize(selected.name).replace(/\s+/g, '_') || 'selected_package',
      packageKey: selected.id || normalize(selected.name).replace(/\s+/g, '_') || 'selected_package',
      name: selected.name,
      serviceType: selected.serviceType,
      category: selected.category,
      priceCents: Number(selected.priceCents || 0),
      installments: null,
      photosIncluded: Number(selected.photosIncluded || 0),
      duration: selected.duration,
      description: selected.description,
    },
  ];
};

const findConfiguredExtra = (extras: any[], keyHint: string, nameHints: string[]) => {
  const found = extras.find((extra) => {
    const haystack = normalize([extra.key, extra.name, extra.unit].join(' '));
    return haystack.includes(keyHint) || nameHints.some((hint) => haystack.includes(hint));
  });
  return found ?? null;
};

const buildCommercialInfo = (snapshot: any, quote: any): ProposalCommercialInfo => {
  const extras = Array.isArray(snapshot?.extras) ? snapshot.extras : [];
  const conditions = snapshot?.conditions && typeof snapshot.conditions === 'object' ? snapshot.conditions : {};
  const extraPhoto = findConfiguredExtra(extras, 'extra_photo', ['foto adicional', 'foto extra']);
  const extraHour = findConfiguredExtra(extras, 'extra_hour', ['hora extra']);
  const defaultPhoto = findConfiguredExtra(defaultExtras, 'extra_photo', ['foto adicional', 'foto extra']);
  const defaultHour = findConfiguredExtra(defaultExtras, 'extra_hour', ['hora extra']);
  const reservationPercent = Number(conditions.reservationPercent || 50);
  const quoteValidityDays = Number(conditions.quoteValidityDays || 15);
  const safeReservationPercent = Number.isFinite(reservationPercent) ? reservationPercent : 50;
  const safeQuoteValidityDays = Number.isFinite(quoteValidityDays) ? quoteValidityDays : 15;
  const plan = buildPaymentPlan(Number(quote?.totalCents || 0), quotePaymentMethod(quote));
  const reservationLine = plan.hasChosenPayment
    ? plan.paymentMethod === PAYMENT_PIX_SPLIT
      ? `Reserva da data: 50% (${formatMoney(plan.reservationCents, quote?.currency)})`
      : `Pagamento inicial: ${formatMoney(plan.reservationCents, quote?.currency)}`
    : `Reserva da data: ${safeReservationPercent}%`;
  const paymentLine = plan.hasChosenPayment
    ? `Pagamento: ${plan.paymentMethod}`
    : `Pagamento: ${visibleText(conditions.paymentMethods, 'Pix, transferência ou cartão')}`;
  return {
    extraPhotoLine: `${visibleText(extraPhoto?.name, defaultPhoto?.name ?? 'Foto adicional')}: ${formatMoney(Number(extraPhoto?.priceCents ?? defaultPhoto?.priceCents ?? 0))}`,
    extraHourLine: `${visibleText(extraHour?.name, defaultHour?.name ?? 'Hora extra')}: ${formatMoney(Number(extraHour?.priceCents ?? defaultHour?.priceCents ?? 0))}`,
    reservationLine,
    paymentLine,
    deliveryLine: `Entrega: ${visibleText(conditions.deliveryDeadline, 'até 5 dias úteis após seleção')}`,
    validityLine: `Proposta válida por ${safeQuoteValidityDays} dias`,
    reservationPercent: safeReservationPercent,
    quoteValidityDays: safeQuoteValidityDays,
    paymentMethod: plan.paymentMethod,
    hasChosenPayment: plan.hasChosenPayment,
    originalCents: plan.originalCents,
    discountCents: plan.discountCents,
    finalCents: plan.finalCents,
    reservationCents: plan.reservationCents,
    remainingCents: plan.remainingCents,
  };
};

const monthYear = () => new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).toUpperCase();

const isInsideRoot = (absolute: string, root: string) => absolute === root || absolute.startsWith(`${root}${path.sep}`);

const allowedPublicImageRoots = [uploadsRoot, publicUploadsRoot];

const safeRelativeFilePath = (absolute: string) => {
  if (isInsideRoot(absolute, uploadsRoot)) return `server/uploads/${path.relative(uploadsRoot, absolute)}`;
  if (isInsideRoot(absolute, publicUploadsRoot)) return `uploads/${path.relative(publicUploadsRoot, absolute)}`;
  return '[blocked]';
};

const isBlockedImagePath = (absolute: string) =>
  isInsideRoot(absolute, privateUploadsRoot) ||
  isInsideRoot(absolute, referencesRoot) ||
  absolute.includes(`${path.sep}private_uploads${path.sep}`) ||
  absolute.includes(`${path.sep}_references${path.sep}`);

const resolveImagePath = (raw: any) => {
  const text = visibleText(raw);
  if (!text || /^https?:\/\//i.test(text) || /^data:|^blob:/i.test(text)) return null;
  if (/(^|\/)(src\/assets|_references|private_uploads)(\/|$)/i.test(text)) return null;

  if (/^\/?(api\/)?uploads\//i.test(text)) {
    const clean = text.replace(/^\/api\/uploads\//, '').replace(/^\/?uploads\//, '').replace(/^\/+/, '');
    if (!clean || clean.includes('\0') || clean.includes('..')) return null;
    const absolute = path.resolve(uploadsRoot, clean);
    if (isBlockedImagePath(absolute)) return null;
    if (!isInsideRoot(absolute, uploadsRoot)) return null;
    return absolute;
  }

  if (path.isAbsolute(text)) {
    const absolute = path.resolve(text);
    if (isBlockedImagePath(absolute)) return null;
    if (allowedPublicImageRoots.some((root) => isInsideRoot(absolute, root))) return absolute;
    return null;
  }

  const clean = text.replace(/^\/+/, '');
  if (!clean || clean.includes('\0') || clean.includes('..')) return null;
  const absolute = path.resolve(uploadsRoot, clean);
  if (isBlockedImagePath(absolute)) return null;
  if (!isInsideRoot(absolute, uploadsRoot)) return null;
  return absolute;
};

const imageKeywords = {
  external: ['externo', 'externa', 'street', 'street style', 'locacao', 'ar livre', 'outdoor', 'cidade', 'editorial externo'],
  studio: ['studio', 'estudio', 'editorial studio', 'retrato', 'editorial', 'luz', 'campanha', 'producao', 'essence'],
};

const scoreImage = (haystack: string, kind: TemplateKind) => imageKeywords[kind].reduce((score, keyword) => score + (haystack.includes(keyword) ? 8 : 0), 0);

const imageAuditFromCandidate = (candidate: ImageCandidate, absolute: string): ImageAuditRecord => ({
  ...candidate.audit,
  filePath: safeRelativeFilePath(absolute),
});

const prepareImage = async (candidate: ImageCandidate, id: string): Promise<PreparedImage | null> => {
  const { source, label, score, keywordScore } = candidate;
  const absolute = resolveImagePath(source);
  if (!absolute) return null;
  try {
    if (!(await imageExists(absolute))) return null;
    const dimensions = await getImageDimensions(absolute);
    if (!dimensions || dimensions.width < 320 || dimensions.height < 320) return null;
    const converted = await sharp(absolute)
      .rotate()
      .resize({ width: 1700, height: 2300, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: { r: 17, g: 16, b: 15 } })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    if (!converted.info.width || !converted.info.height) return null;
    return {
      id,
      source,
      sourceLabel: label,
      ...imageAuditFromCandidate(candidate, absolute),
      width: converted.info.width,
      height: converted.info.height,
      data: converted.data,
      score,
      keywordScore,
    };
  } catch {
    return null;
  }
};

export const getMayraPortraitForProposal = async (prisma: PrismaLike): Promise<PreparedImage | null> => {
  const settings = await prisma.siteSettings.findUnique({ where: { id: 1 } } as any).catch(() => null);
  const source = settings?.bioImage;
  if (source) {
    const configured = await prepareImage({
      source,
      label: 'SiteSettings.bioImage:about-profile',
      score: 100,
      keywordScore: 100,
      audit: {
        sourceType: 'siteSettings.bioImage',
        projectId: null,
        projectTitle: 'Quem é a May',
        category: 'Institucional',
        tags: ['institucional', 'mayra'],
        isPublished: true,
        isActive: true,
        publicPath: source,
        filePath: '',
        reason: 'Foto institucional configurada no admin/site para a página Quem é a May.',
      },
    }, 'MayraPortrait');
    if (configured) return configured;
  }
  return null;
};

const pickValidPortfolioImage = (images: PreparedImage[], used = new Set<string>(), options: { preferredRatio?: 'portrait' | 'landscape' | 'square' } = {}) => {
  if (!images.length) return null;
  const ratioBonus = (image: PreparedImage) => {
    const ratio = image.width / image.height;
    if (options.preferredRatio === 'portrait') return ratio < 0.9 ? 8 : ratio < 1.15 ? 2 : -3;
    if (options.preferredRatio === 'landscape') return ratio > 1.1 ? 8 : ratio > 0.9 ? 2 : -3;
    if (options.preferredRatio === 'square') return Math.abs(ratio - 1) < 0.18 ? 8 : 0;
    return 0;
  };
  const ranked = [...images].sort((a, b) => {
    const aUsed = used.has(a.source) ? -28 : 0;
    const bUsed = used.has(b.source) ? -28 : 0;
    return (b.score + b.keywordScore + ratioBonus(b) + bUsed) - (a.score + a.keywordScore + ratioBonus(a) + aUsed);
  });
  const selected = ranked[0] ?? null;
  if (selected) used.add(selected.source);
  return selected;
};

export const getAllowedPortfolioImagesForQuote = async (prisma: PrismaLike, quote: any, kind: TemplateKind) => {
  const candidates: ImageCandidate[] = [];
  const projects = await prisma.project.findMany({
    where: { status: 'published' },
    include: { images: { include: { tags: true }, orderBy: [{ isHomeVisible: 'desc' }, { order: 'asc' }, { id: 'asc' }] }, tags: true },
    orderBy: [{ isCoverVisible: 'desc' }, { homeOrder: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
  } as any);

  for (const project of projects) {
    const projectTags = (project.tags ?? []).map((tag: any) => tag.name).filter(Boolean);
    const projectHaystack = normalize([project.title, project.category, project.description, ...projectTags].join(' '));
    const projectKeywordScore = scoreImage(projectHaystack, kind);
    const projectScore = projectKeywordScore + (project.isCoverVisible ? 3 : 0);
    if (project.coverImage && project.isCoverVisible !== false && projectKeywordScore > 0) {
      candidates.push({
        source: project.coverImage,
        label: `Project:${project.title}:cover`,
        score: projectScore + 5,
        keywordScore: projectKeywordScore,
        audit: {
          sourceType: 'projectCover',
          projectId: project.id,
          projectTitle: project.title,
          category: project.category,
          tags: projectTags,
          isPublished: project.status === 'published',
          isActive: project.isCoverVisible !== false,
          publicPath: project.coverImage,
          filePath: '',
          reason: `Capa de projeto publicado compatível com ${kind}.`,
        },
      });
    }
    for (const photo of project.images ?? []) {
      if (!photo.url || photo.isHomeVisible === false) continue;
      const photoTags = (photo.tags ?? []).map((tag: any) => tag.name).filter(Boolean);
      const photoHaystack = normalize([project.title, project.category, project.description, ...projectTags, ...photoTags].join(' '));
      const keywordScore = scoreImage(photoHaystack, kind);
      if (keywordScore <= 0) continue;
      candidates.push({
        source: photo.url,
        label: `Project:${project.title}:photo:${photo.id}`,
        score: keywordScore + (project.isCoverVisible ? 3 : 0) + (photo.isHomeVisible ? 2 : 0),
        keywordScore,
        audit: {
          sourceType: 'projectPhoto',
          projectId: project.id,
          projectTitle: project.title,
          category: project.category,
          tags: [...new Set([...projectTags, ...photoTags])],
          isPublished: project.status === 'published',
          isActive: photo.isHomeVisible !== false,
          publicPath: photo.url,
          filePath: '',
          reason: `Foto de projeto publicado compatível com ${kind}.`,
        },
      });
    }
  }

  const mural = await prisma.muralPhoto.findMany({
    where: { visible: true },
    include: { tags: true },
    orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
  } as any);
  for (const photo of mural) {
    const tags = (photo.tags ?? []).map((tag: any) => tag.name).filter(Boolean);
    const haystack = normalize(tags.join(' '));
    const keywordScore = scoreImage(haystack, kind);
    if (keywordScore <= 0) continue;
    candidates.push({
      source: photo.url,
      label: `MuralPhoto:${photo.id}`,
      score: keywordScore + 1,
      keywordScore,
      audit: {
        sourceType: 'muralPhoto',
        projectId: null,
        projectTitle: null,
        category: tags[0] ?? 'Mural',
        tags,
        isPublished: true,
        isActive: photo.visible === true,
        publicPath: photo.url,
        filePath: '',
        reason: `Foto visível no mural público compatível com ${kind}.`,
      },
    });
  }

  const unique = new Map<string, ImageCandidate>();
  for (const candidate of candidates) {
    if (!candidate.source || unique.has(candidate.source)) continue;
    unique.set(candidate.source, candidate);
  }

  const prepared = (await Promise.all(
    [...unique.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((candidate, index) => prepareImage(candidate, `Im${index + 1}`)),
  )).filter(Boolean) as PreparedImage[];

  return prepared.sort((a, b) => b.score - a.score);
};

const inferSelectedPackage = (quote: any) => {
  const selectedItem = (quote.items ?? []).find((item: any) => item.kind === 'PACKAGE' && item.isSelected !== false) ?? (quote.items ?? [])[0] ?? null;
  const snapshot = quote.selectedPackageSnapshot ?? quote.lead?.data?.recommendedPackageSnapshot ?? quote.lead?.data?.selectedPackageSnapshot ?? null;
  return {
    id: visibleText(snapshot?.packageId ?? snapshot?.id ?? ''),
    name: visibleText(snapshot?.packageName ?? snapshot?.name ?? selectedItem?.name ?? `Proposta #${quote.id}`),
    serviceType: visibleText(snapshot?.serviceType ?? ''),
    category: visibleText(snapshot?.category ?? ''),
    priceCents: Number(selectedItem?.unitPriceCents ?? snapshot?.priceCents ?? quote.totalCents ?? 0),
    photosIncluded: Number(snapshot?.photosIncluded ?? 0),
    duration: visibleText(snapshot?.duration ?? ''),
    description: visibleText(snapshot?.description ?? selectedItem?.description ?? ''),
    includedItems: stringList(snapshot?.includedItems ?? snapshot?.includes),
    extras: stringList(snapshot?.extras),
  };
};

const inferTemplate = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>) => {
  const haystack = normalize([
    pkg.id,
    pkg.name,
    pkg.serviceType,
    pkg.category,
    pkg.description,
    quote.lead?.data?.tipoEnsaio,
    quote.lead?.data?.inquiry?.tipoEnsaio,
    quote.notes,
    ...(quote.items ?? []).map((item: any) => `${item.name} ${item.description ?? ''}`),
  ].join(' '));
  if (['street', 'externo', 'externa', 'locacao', 'ar livre', 'outdoor'].some((term) => haystack.includes(term))) return 'external' as TemplateKind;
  if (['studio', 'estudio', 'meia diaria', 'diaria', 'retrato', 'campanha'].some((term) => haystack.includes(term))) return 'studio' as TemplateKind;
  return 'studio' as TemplateKind;
};

const selectedPackageMatch = (pkg: ReturnType<typeof inferSelectedPackage>, candidate: any) => {
  const selected = normalize(`${pkg.id} ${pkg.name}`);
  const candidateKey = normalize(`${candidate.id ?? ''} ${candidate.packageKey ?? ''} ${candidate.name ?? ''}`);
  return Boolean(
    (pkg.id && candidateKey.includes(normalize(pkg.id))) ||
    (candidate.id && selected.includes(normalize(candidate.id))) ||
    (candidate.packageKey && selected.includes(normalize(candidate.packageKey))) ||
    (candidate.name && selected.includes(normalize(candidate.name))) ||
    (pkg.name && candidateKey.includes(normalize(pkg.name))),
  );
};

const sanitizeClientNote = (value: any) => {
  const forbidden = /(base contratual|base interna|\/formulario|revisar|liberar assinatura|contract|draft|admin|backend|\/api|rota interna|sistema|workflow|token|localhost|http|intern[ao]|recomenda[cç][aã]o|confian[cç]a|valor interno|extras sugeridos|tipo de ensaio desejado|como quer se enxergar|expectativa|inseguran[cç]as|quantidade de fotos desejada|j[aá] fez ensaio|refer[eê]ncias|data\/per[ií]odo|investimento imaginado)/i;
  const lines = String(value ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !forbidden.test(line));
  const text = lines.join(' ');
  if (!text) return '';
  return text.length > 230 ? `${text.slice(0, 227).trim()}...` : text;
};

const publicBriefText = (value: any, max = 90) => {
  const forbidden = /(base contratual|base interna|\/formulario|contract|draft|admin|backend|\/api|rota|sistema|workflow|token|localhost|http|intern[ao])/i;
  const text = pdfText(value).replace(/\b(n[aã]o informado|nao informado|sem informa[cç][aã]o|a definir)\b/gi, '').trim();
  if (!text || forbidden.test(text)) return '';
  return text.length > max ? `${text.slice(0, max - 3).trim()}...` : text;
};

const removePackageWords = (name: string, pkgName: string) => {
  let result = visibleText(name);
  for (const word of pkgName.split(/\s+/).filter((item) => item.length > 3)) {
    result = result.replace(new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'), '').replace(/\s+/g, ' ').trim();
  }
  return result || visibleText(name);
};

const proposalClientName = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>) => {
  const raw = visibleText(quote.client?.name || quote.lead?.name);
  if (!raw) return '';
  return removePackageWords(raw, pkg.name);
};

const leadServiceData = (quote: any) => {
  const data = quote.lead?.data ?? {};
  return {
    serviceType: publicBriefText(data.service?.serviceType ?? data.inquiry?.tipoEnsaio ?? data.tipoEnsaio),
    objective: publicBriefText(data.service?.objective ?? data.inquiry?.objetivo ?? data.objective, 120),
    references: publicBriefText(data.service?.creativeReferences ?? data.inquiry?.referencias ?? data.creativeReferences, 120),
    settingPreference: publicBriefText(data.service?.settingPreference ?? data.inquiry?.preferenciaAmbiente ?? data.settingPreference),
    peopleCount: publicBriefText(data.service?.peopleCount ?? data.inquiry?.quantidadePessoas ?? data.peopleCount, 45),
    desiredDate: publicBriefText(data.service?.desiredDate ?? data.inquiry?.dataPeriodo ?? data.desiredDate, 70),
    location: publicBriefText(data.service?.location ?? data.inquiry?.local ?? data.location, 90),
  };
};

const buildDirectionParagraphs = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>, kind: TemplateKind) => {
  const service = leadServiceData(quote);
  const setting = kind === 'external' ? 'externa' : 'em estúdio';
  const packageContext = pkg.name ? `${pkg.name} é o pacote mais alinhado` : 'este pacote é o mais alinhado';
  const paragraphs = [
    kind === 'external'
      ? 'Pensando no que você compartilhou, a proposta indicada é uma experiência externa com direção completa, construída para criar imagens com presença, movimento e atmosfera editorial.'
      : 'Pensando no que você compartilhou, a proposta indicada é uma experiência em estúdio com direção completa, construída para criar retratos com presença, estética editorial e segurança durante todo o processo.',
  ];

  if (service.objective) {
    paragraphs.push('A ideia é que o ensaio traduza sua intenção de imagem de forma natural, com condução de poses, luz pensada e uma entrega final refinada.');
  } else {
    paragraphs.push(kind === 'external'
      ? 'A ideia é criar uma narrativa leve e intencional, usando o ambiente como cenário e mantendo você bem conduzida durante todo o processo.'
      : 'A ideia é criar imagens refinadas sem rigidez, com luz pensada, condução de poses e uma direção que deixe o processo mais seguro e natural.');
  }

  if (service.references) {
    paragraphs.push('As referências entram como ponto de partida para construir uma estética que tenha intenção, mas que continue parecendo sua.');
  }

  paragraphs.push(`Para esse objetivo, o ${packageContext}: ele oferece tempo suficiente para construir variações, direção e uma seleção final consistente.`);
  return paragraphs;
};

const packageIncludedItems = (pkg: ReturnType<typeof inferSelectedPackage>) => {
  const items = pkg.includedItems.length ? pkg.includedItems : [
    pkg.photosIncluded ? `${pkg.photosIncluded} fotos editadas` : '',
    pkg.duration ? `${pkg.duration} de ensaio` : '',
    'Direção completa durante todo o ensaio',
    'Seleção das fotos após o ensaio',
    'Edição profissional',
    'Entrega em galeria online/link privado',
  ];
  return [...new Set(items.map((item) => pdfText(item)).filter(Boolean))].slice(0, 7);
};

const selectedQuoteExtras = (quote: any) => {
  const currency = quote.currency || 'BRL';
  return (quote.items ?? [])
    .filter((item: any) => item.isSelected !== false && normalize(item.kind) !== 'package' && normalize(item.kind) !== 'discount_hint')
    .filter((item: any) => Number(item.unitPriceCents || 0) > 0)
    .map((item: any) => {
      const quantity = Math.max(1, Number(item.quantity || 1));
      const total = quantity * Number(item.unitPriceCents || 0);
      return `${visibleText(item.name, 'Extra')}: ${formatMoney(total, currency)}`;
    });
};

const hasTemplateSignal = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>) => {
  const haystack = normalize([
    pkg.id,
    pkg.name,
    pkg.serviceType,
    pkg.category,
    pkg.description,
    quote.lead?.data?.service?.settingPreference,
    quote.lead?.data?.service?.serviceType,
  ].join(' '));
  return ['street', 'externo', 'externa', 'locacao', 'ar livre', 'studio', 'estudio', 'editorial studio', 'meia diaria', 'diaria'].some((term) => haystack.includes(term));
};

const imageSequence = (images: PreparedImage[], initialUsed = new Set<string>()) => {
  const used = new Set(initialUsed);
  let fallbackIndex = 0;
  return (preferredRatio?: 'portrait' | 'landscape' | 'square') => {
    const selected = pickValidPortfolioImage(images, used, { preferredRatio });
    if (selected) return selected;
    if (!images.length) return null;
    const image = images[fallbackIndex % images.length];
    fallbackIndex += 1;
    return image;
  };
};

const makePage = (background: string) => {
  const page: PageSpec = { background, ops: [] };
  fillPage(page);
  return page;
};

const editorialMark = (page: PageSpec, x: number, y: number, color = colors.gold) => {
  addLine(page, x, y, x + 78, y, color, 0.8, 0.75);
  addLine(page, x, y - 8, x + 38, y - 8, color, 0.8, 0.45);
};

const packageCard = (page: PageSpec, pkg: any, selected: boolean, x: number, y: number, w: number, h: number, dark = true) => {
  addRect(page, x, y, w, h, selected ? colors.blush : (dark ? '#1a1515' : '#fffaf4'), selected ? 1 : 0.55);
  addRect(page, x, y, w, h, selected ? colors.blush : colors.white, selected ? 0.08 : 0.05);
  addText(page, pkg.name.toUpperCase(), x + 18, y + h - 30, 12.5, { font: 'F2', color: selected ? colors.ink : (dark ? colors.white : colors.ink), maxWidth: w - 36 });
  addText(page, `${pkg.photosIncluded} fotos editadas`, x + 18, y + h - 54, 9.8, { color: selected ? colors.ink : (dark ? colors.muted : colors.softInk), maxWidth: w - 36 });
  addText(page, pkg.duration, x + 18, y + h - 71, 9.8, { color: selected ? colors.ink : (dark ? colors.muted : colors.softInk), maxWidth: w - 36 });
  addText(page, formatMoney(Number(pkg.priceCents || Math.round(Number(pkg.price || 0) * 100))), x + 18, y + 34, 20, { font: 'F2', color: selected ? colors.ink : (dark ? colors.white : colors.ink), maxWidth: w - 36 });
  if (pkg.installments) addText(page, pkg.installments.replace('de ', ''), x + 18, y + 17, 9, { color: selected ? colors.ink : (dark ? colors.muted : colors.softInk), maxWidth: w - 36 });
  if (selected) addText(page, 'ESCOLHIDO', x + w - 18, y + 17, 8, { font: 'F2', color: colors.ink, align: 'right', tracking: 0.45 });
};

const simplePackageCard = (page: PageSpec, pkg: any, selected: boolean, x: number, y: number, w: number, h: number, dark: boolean) => {
  addRect(page, x, y, w, h, selected ? colors.blush : (dark ? '#151313' : '#fff9f2'), selected ? 1 : 0.72);
  addText(page, pkg.name.toUpperCase(), x + 20, y + h - 36, 13, { font: 'F2', color: selected ? colors.ink : (dark ? colors.white : colors.ink), maxWidth: w - 40 });
  addText(page, `${pkg.photosIncluded} fotos - ${pkg.duration}`, x + 20, y + h - 63, 10.5, { color: selected ? colors.ink : (dark ? colors.muted : colors.softInk), maxWidth: w - 40 });
  addText(page, formatMoney(Number(pkg.priceCents || Math.round(Number(pkg.price || 0) * 100))), x + 20, y + 32, 22, { font: 'F2', color: selected ? colors.ink : (dark ? colors.white : colors.ink), maxWidth: w - 40 });
  if (selected) addText(page, 'PACOTE ESCOLHIDO', x + w - 20, y + 32, 8, { font: 'F2', color: colors.ink, align: 'right', tracking: 0.45 });
};

const coverPage = (kind: TemplateKind, hero: PreparedImage | null, quote: any, pkg: ReturnType<typeof inferSelectedPackage>) => {
  const page = makePage(kind === 'external' ? colors.black : colors.offBlack);
  const clientName = proposalClientName(quote, pkg);
  drawImageCoverSafe(page, hero, 0, 0, PAGE_W, PAGE_H);
  addRect(page, 0, 0, PAGE_W, PAGE_H, kind === 'external' ? colors.black : colors.wineDark, hero ? 0.46 : 1);
  addRect(page, 0, 0, PAGE_W, PAGE_H, colors.black, hero ? 0.1 : 0.2);
  addKicker(page, 'ITSMAYPHOTOGRAPHY / MAYRA BALBONI', M, 790, colors.white);
  addText(page, monthYear(), PAGE_W - M, 790, 9, { color: colors.white, align: 'right', tracking: 0.5, maxWidth: 170 });
  editorialMark(page, M, 720, colors.blush);
  if (kind === 'external') {
    addTitle(page, ['EXPERIÊNCIA', 'EXTERNA'], M, 305, 54, colors.white, 420);
    addText(page, 'Você no mundo, com um olhar editorial.', M + 2, 205, 15, { font: 'F3', color: colors.blush, maxWidth: 390 });
  } else {
    addTitle(page, ['EDITORIAL', 'STUDIO', 'EXPERIENCE'], M, 340, 49, colors.white, 460);
    addText(page, 'Direção. Estética. Presença.', M + 2, 203, 16, { font: 'F3', color: colors.blush, maxWidth: 360 });
  }
  addText(page, clientName ? `Proposta para ${clientName}` : 'Proposta personalizada', M, 116, 14, { font: 'F3', color: colors.white, maxWidth: 360 });
  addText(page, `Orçamento #${quote.id}`, PAGE_W - M, 92, 8.5, { color: colors.white, align: 'right', tracking: 0.35, maxWidth: 130 });
  addText(page, 'SÃO PAULO - BRASIL', M, 65, 9.5, { font: 'F2', color: colors.white, tracking: 1.1, maxWidth: 220 });
  return page;
};

const mayPage = (kind: TemplateKind, mayraPortrait: PreparedImage | null) => {
  const page = makePage(colors.black);
  addRect(page, 0, 0, PAGE_W, PAGE_H, colors.offBlack, 0.88);
  addLine(page, M, 772, PAGE_W - M, 772, colors.gold, 0.55, 0.32);
  addKicker(page, 'MAYRA BALBONI', M, 728, colors.gold);
  addText(page, 'QUEM É', M, 676, 32, { font: 'F2', color: colors.white, maxWidth: 260 });
  addText(page, 'A MAY?', M, 642, 32, { font: 'F2', color: colors.white, maxWidth: 260 });
  editorialMark(page, M, 598, colors.blush);

  const text = kind === 'external'
    ? 'Mayra Balboni é fotógrafa de retratos e editoriais contemporâneos.\nSeu olhar nasce da mistura entre direção, sensibilidade e construção de imagem.\nCada ensaio é guiado com calma, para que a estética aconteça junto com presença, movimento e verdade.'
    : 'Eu sou a May.\nFotografo retratos e editoriais com estética de revista, direção cuidadosa e atenção ao que faz uma imagem ter presença.\nNo estúdio, luz, enquadramento e gesto são construídos com intenção. Você não precisa saber posar: eu conduzo o processo para que tudo aconteça de forma natural.';

  if (mayraPortrait) {
    addRect(page, 330, 142, 188, 520, colors.wineDark, 0.72);
    const drawn = drawImageContainSafe(page, mayraPortrait, 322, 154, 204, 496);
    if (drawn) {
      addLine(page, 322, 682, 526, 682, colors.blush, 0.55, 0.36);
      addLine(page, 322, 122, 526, 122, colors.blush, 0.55, 0.26);
    }
    addWrapped(page, text, M, 524, 248, 12.4, 20, { color: colors.muted, maxLines: 14 });
  } else {
    addLine(page, 316, 562, 508, 562, colors.blush, 0.65, 0.32);
    addText(page, 'M', 412, 365, 154, { font: 'F2', color: colors.white, align: 'center' });
    addText(page, 'MAYRA BALBONI', 412, 330, 8.5, { font: 'F2', color: colors.blush, align: 'center', tracking: 1.2, maxWidth: 180 });
    addLine(page, 316, 284, 508, 284, colors.blush, 0.65, 0.32);
    addWrapped(page, text, M, 524, 405, 13, 20, { color: colors.muted, maxLines: 14 });
  }
  addText(page, 'RETRATOS. EDITORIAIS. IDENTIDADE.', M, 86, 8.5, { font: 'F2', color: colors.blush, tracking: 1, maxWidth: 300 });
  return page;
};

const personalizedPage = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>, info: ProposalCommercialInfo) => {
  const page = makePage(colors.paper);
  addKicker(page, 'Proposta personalizada', M, 740, colors.wine);
  addTitle(page, [`PARA ${visibleText(quote.client?.name || quote.lead?.name || 'VOCÊ').toUpperCase()}`], M, 690, 34, colors.ink, 455);
  addWrapped(page, 'Um resumo elegante da experiência aprovada: escopo, investimento e próximos passos comerciais.', M, 620, 415, 12.2, 17, { color: colors.softInk, maxLines: 3 });

  const total = Number(quote.totalCents || pkg.priceCents || 0);
  const reservation = Math.round(total * (info.reservationPercent / 100));
  const remaining = Math.max(0, total - reservation);
  const rows = [
    ['ORÇAMENTO', `#${quote.id}`],
    ['VALIDADE', `${info.quoteValidityDays} dias`],
    ['CLIENTE', visibleText(quote.client?.name || quote.lead?.name, 'Contato recebido')],
    ['PACOTE', pkg.name],
    ['FOTOS', pkg.photosIncluded ? `${pkg.photosIncluded} fotos editadas` : 'Quantidade alinhada na proposta'],
    ['DURAÇÃO', pkg.duration || 'A combinar'],
    ['VALOR TOTAL', formatMoney(total, quote.currency)],
    [`RESERVA ${info.reservationPercent}%`, formatMoney(reservation, quote.currency)],
    ['RESTANTE', formatMoney(remaining, quote.currency)],
  ];

  const leftX = M;
  const rightX = 315;
  const y = 525;
  rows.forEach(([label, value], index) => {
    const colX = index % 2 === 0 ? leftX : rightX;
    const rowY = y - Math.floor(index / 2) * 68;
    addText(page, label, colX, rowY + 23, 8, { font: 'F2', color: colors.wine, tracking: 0.75, maxWidth: 190 });
    addWrapped(page, value, colX, rowY, 220, 12.4, 15, { font: label.includes('VALOR') || label.includes('RESERVA') || label.includes('RESTANTE') ? 'F2' : 'F1', color: colors.ink, maxLines: 2 });
    addLine(page, colX, rowY - 18, colX + 210, rowY - 18, colors.wine, 0.45, 0.24);
  });

  const note = sanitizeClientNote(quote.notes);
  if (note) {
    addText(page, 'OBSERVAÇÕES DA MAYRA', M, 180, 8, { font: 'F2', color: colors.wine, tracking: 0.75 });
    addWrapped(page, note, M, 154, 470, 11.5, 16, { color: colors.softInk, maxLines: 5 });
  }

  addRect(page, 0, 0, PAGE_W, 58, colors.ink, 1);
  addText(page, 'PROPOSTA COMERCIAL - USO DA CLIENTE', M, 24, 8, { font: 'F2', color: colors.paper, tracking: 0.7 });
  return page;
};

const directionPage = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>, kind: TemplateKind, takeImage: (preferredRatio?: 'portrait' | 'landscape' | 'square') => PreparedImage | null) => {
  const page = makePage(kind === 'external' ? colors.paper : colors.warmPaper);
  const image = takeImage('portrait');
  if (kind === 'external') {
    const drawn = drawImageCoverSafe(page, image, 350, 82, 174, 640);
    if (drawn) addRect(page, 350, 82, 174, 640, colors.black, 0.08);
    else {
      addLine(page, 352, 574, 524, 574, colors.wine, 0.7, 0.35);
      addText(page, 'DIREÇÃO', 438, 430, 32, { font: 'F2', color: colors.wine, align: 'center', maxWidth: 168 });
      addText(page, 'EDITORIAL', 438, 394, 32, { font: 'F2', color: colors.wine, align: 'center', maxWidth: 168 });
      addLine(page, 352, 300, 524, 300, colors.wine, 0.7, 0.35);
    }
    addKicker(page, 'Direção do ensaio', M, 736, colors.wine);
    addTitle(page, ['A PROPOSTA', 'PARA VOCÊ'], M, 680, 36, colors.ink, 310);
    editorialMark(page, M, 610, colors.wine);
  } else {
    const drawn = drawImageCoverSafe(page, image, 54, 118, 176, 574);
    if (drawn) addRect(page, 54, 118, 176, 574, colors.black, 0.06);
    else {
      addLine(page, 64, 600, 218, 600, colors.wine, 0.7, 0.34);
      addText(page, 'STUDIO', 141, 424, 34, { font: 'F2', color: colors.wine, align: 'center', maxWidth: 150 });
      addText(page, 'DIRECTION', 141, 386, 23, { font: 'F2', color: colors.wine, align: 'center', maxWidth: 150 });
      addLine(page, 64, 264, 218, 264, colors.wine, 0.7, 0.34);
    }
    addKicker(page, 'Direção do ensaio', 284, 716, colors.wine);
    addTitle(page, ['A PROPOSTA', 'PARA VOCÊ'], 284, 660, 34, colors.ink, 270);
    editorialMark(page, 284, 594, colors.wine);
  }

  const x = kind === 'external' ? M : 284;
  const y = kind === 'external' ? 560 : 548;
  const w = kind === 'external' ? 260 : 258;
  let cursor = y;
  for (const paragraph of buildDirectionParagraphs(quote, pkg, kind)) {
    cursor = addWrapped(page, paragraph, x, cursor, w, 11.3, 16.2, { color: colors.softInk, maxLines: 8 }) - 6;
  }
  addText(page, pkg.name.toUpperCase(), x, 116, 13, { font: 'F2', color: colors.wine, tracking: 0.4, maxWidth: w });
  addText(page, 'PACOTE RECOMENDADO PELA PROPOSTA', x, 94, 8, { font: 'F2', color: colors.softInk, tracking: 0.75, maxWidth: w });
  return page;
};

const selectedPackagePage = (quote: any, pkg: ReturnType<typeof inferSelectedPackage>, info: ProposalCommercialInfo, kind: TemplateKind, takeImage: (preferredRatio?: 'portrait' | 'landscape' | 'square') => PreparedImage | null) => {
  const page = makePage(kind === 'external' ? colors.black : colors.wineDark);
  addRect(page, 0, 0, PAGE_W, PAGE_H, kind === 'external' ? colors.black : colors.wineDark, 0.95);
  const image = takeImage('portrait');
  const imageDrawn = drawImageCoverSafe(page, image, 414, 104, 126, 628);
  if (imageDrawn) {
    addRect(page, 414, 104, 126, 628, colors.black, 0.04);
    addLine(page, 386, 752, 386, 86, colors.blush, 0.65, 0.28);
  } else {
    addLine(page, 410, 624, 536, 624, colors.blush, 0.65, 0.36);
    addText(page, 'STUDIO', 473, 468, 34, { font: 'F2', color: colors.blush, align: 'center', maxWidth: 124 });
    addText(page, 'EXPERIENCE', 473, 428, 22, { font: 'F2', color: colors.white, align: 'center', maxWidth: 124 });
    addLine(page, 410, 286, 536, 286, colors.blush, 0.65, 0.36);
  }
  addKicker(page, 'Pacote escolhido', M, 744, colors.blush);
  addTitle(page, [pkg.name.toUpperCase()], M, 690, 38, colors.white, 278);
  editorialMark(page, M, 608, colors.blush);
  addWrapped(page, pkg.description || 'Uma proposta personalizada para criar imagens com direção, presença e acabamento editorial.', M, 568, 286, 12.1, 17.2, { color: '#f5dbe4', maxLines: 4 });

  const includes = packageIncludedItems(pkg);
  includes.forEach((item, index) => {
    const yy = 446 - index * 29;
    addLine(page, M, yy + 12, 332, yy + 12, colors.blush, 0.35, 0.18);
    addText(page, item, M, yy, 10.8, { color: colors.white, maxWidth: 278 });
  });

  const total = Number(quote.totalCents || pkg.priceCents || 0);
  const paymentPlan = info.originalCents ? info : buildPaymentPlan(total, '');
  const investmentTotal = info.hasChosenPayment ? paymentPlan.finalCents : total;
  const reservation = info.hasChosenPayment ? paymentPlan.reservationCents : Math.round(total * (info.reservationPercent / 100));
  const remaining = info.hasChosenPayment ? paymentPlan.remainingCents : Math.max(0, total - reservation);
  const reservationLabel = info.hasChosenPayment
    ? info.paymentMethod === PAYMENT_PIX_SPLIT ? 'RESERVA 50%' : 'PAGTO. INICIAL'
    : `RESERVA ${info.reservationPercent}%`;
  addRect(page, M, 78, 286, 150, colors.paper, 0.94);
  addStrokeRect(page, M, 78, 286, 150, colors.blush, 0.7, 0.28);
  addLine(page, M + 18, 206, M + 124, 206, colors.wine, 0.55, 0.36);
  addText(page, 'INVESTIMENTO', M + 20, 188, 8, { font: 'F2', color: colors.wine, tracking: 0.85 });
  addText(page, formatMoney(investmentTotal, quote.currency), M + 20, 152, 27, { font: 'F2', color: colors.ink, maxWidth: 142 });
  if (info.discountCents > 0) {
    addText(page, `Original: ${formatMoney(info.originalCents, quote.currency)}`, M + 20, 132, 9.2, { color: colors.softInk, maxWidth: 145 });
    addText(page, `Desconto Pix: ${formatMoney(info.discountCents, quote.currency)}`, M + 20, 116, 9.2, { color: colors.softInk, maxWidth: 145 });
  } else if (Number(quote.discountCents || 0) > 0) {
    addText(page, `Desconto: ${formatMoney(Number(quote.discountCents), quote.currency)}`, M + 20, 132, 9.5, { color: colors.softInk, maxWidth: 145 });
  }
  addLine(page, M + 172, 184, M + 172, 112, colors.wine, 0.55, 0.22);
  addText(page, reservationLabel, M + 196, 186, 7.5, { font: 'F2', color: colors.wine, tracking: 0.5, maxWidth: 70 });
  addText(page, formatMoney(reservation, quote.currency), M + 196, 164, 12.2, { font: 'F2', color: colors.ink, maxWidth: 70 });
  addText(page, 'RESTANTE', M + 196, 130, 7.5, { font: 'F2', color: colors.wine, tracking: 0.5, maxWidth: 70 });
  addText(page, formatMoney(remaining, quote.currency), M + 196, 108, 12.2, { font: 'F2', color: colors.ink, maxWidth: 70 });

  const extras = selectedQuoteExtras(quote);
  if (extras.length) {
    addText(page, 'EXTRAS SELECIONADOS', M, 58, 8, { font: 'F2', color: colors.blush, tracking: 0.8 });
    extras.slice(0, 4).forEach((extra, index) => {
      addText(page, extra, M, 38 - index * 18, 9.5, { color: colors.white, maxWidth: 300 });
    });
  }
  return page;
};

const importantInfoPage = (info: ProposalCommercialInfo, takeImage: (preferredRatio?: 'portrait' | 'landscape' | 'square') => PreparedImage | null) => {
  const page = makePage(colors.paper);
  const image = takeImage('portrait');
  addRect(page, 372, 0, 223, PAGE_H, colors.wineDark, 1);
  const imageDrawn = drawImageCoverSafe(page, image, 402, 116, 138, 552);
  if (imageDrawn) {
    addRect(page, 402, 116, 138, 552, colors.black, 0.08);
    addLine(page, 402, 694, 540, 694, colors.blush, 0.55, 0.32);
    addLine(page, 402, 92, 540, 92, colors.blush, 0.55, 0.22);
  } else {
    addText(page, 'INFO', 482, 456, 45, { font: 'F2', color: colors.blush, align: 'center', maxWidth: 144 });
    addLine(page, 408, 580, 536, 580, colors.blush, 0.55, 0.34);
    addLine(page, 408, 318, 536, 318, colors.blush, 0.55, 0.34);
  }
  addRect(page, 356, 0, 6, PAGE_H, colors.blush, 0.18);
  addKicker(page, 'Informações importantes', M, 724, colors.wine);
  addTitle(page, ['SIMPLES, CLARO', 'E SEM PRESSA'], M, 668, 31, colors.ink, 292);
  editorialMark(page, M, 596, colors.wine);
  const items = [
    info.extraPhotoLine,
    info.extraHourLine,
    info.reservationLine,
    info.paymentLine,
    paymentConditionText(info.paymentMethod),
    info.deliveryLine,
    'Fotos entregues em galeria online/link privado',
    info.validityLine,
  ].filter(Boolean);
  items.forEach((item, index) => {
    const yy = 536 - index * 42;
    addText(page, String(index + 1).padStart(2, '0'), M, yy, 8, { font: 'F2', color: colors.wine });
    addText(page, item, M + 42, yy, 11.3, { font: 'F2', color: colors.ink, maxWidth: 260 });
    addLine(page, M + 42, yy - 14, 326, yy - 14, colors.wine, 0.45, 0.2);
  });
  addRect(page, M, 92, 288, 82, colors.wine, 1);
  addWrapped(page, 'A pré-reserva da data é feita durante o fechamento. A data só é oficialmente confirmada após contrato assinado e pagamento confirmado.', M + 18, 142, 250, 10.5, 15, { color: colors.paper, maxLines: 4 });
  return page;
};

const externalPages = (pkg: ReturnType<typeof inferSelectedPackage>, packages: ProposalPackage[], info: ProposalCommercialInfo, takeImage: () => PreparedImage | null) => {
  const pages: PageSpec[] = [];

  let page = makePage(colors.paper);
  addKicker(page, 'Como funciona o ensaio', M, 724, colors.wine);
  addTitle(page, ['UM EDITORIAL', 'COM DIREÇÃO'], M, 668, 35, colors.ink, 280);
  addWrapped(page, 'O ensaio é pensado para que você viva um editorial de forma leve e natural.\nVocê não precisa saber posar. Eu te direciono em tudo.\nTudo é construído com intenção: da escolha dos looks até a forma como você se move.\nMas nada é engessado. A estética acontece junto com você.', M, 535, 258, 12.8, 19, { color: colors.softInk, maxLines: 15 });
  addImage(page, takeImage(), 350, 104, 165, 580, 'cover');
  pages.push(page);

  page = makePage(colors.wine);
  addRect(page, 0, 0, PAGE_W, PAGE_H, colors.wineDark, 0.36);
  addKicker(page, 'Ensaios externos / Street', M, 744, colors.blush);
  addTitle(page, ['CIDADE, LUZ', 'E MOVIMENTO'], M, 696, 35, colors.white, 330);
  addWrapped(page, 'Esse ensaio é sobre liberdade. Sobre movimento. Sobre se sentir bonita sem esforço. A cidade vira cenário, a luz natural cria atmosfera e tudo flui de forma leve e espontânea.', M, 585, 450, 12.4, 18, { color: '#f5dbe4', maxLines: 7 });
  packages.filter(isStreetPackage).slice(0, 3).forEach((item, index) => {
    packageCard(page, item, selectedPackageMatch(pkg, item), M, 360 - index * 104, 332, 86, true);
  });
  addImage(page, takeImage(), 415, 116, 118, 332, 'cover');
  pages.push(page);

  page = makePage(colors.paper);
  addKicker(page, 'Informações importantes', M, 724, colors.wine);
  addTitle(page, ['SIMPLES, CLARO', 'E SEM PRESSA'], M, 668, 34, colors.ink, 370);
  const items = [
    info.extraPhotoLine,
    info.extraHourLine,
    info.reservationLine,
    info.paymentLine,
    info.deliveryLine,
    'Fotos em alta qualidade via link/galeria',
  ];
  items.forEach((item, index) => {
    const yy = 520 - index * 46;
    addText(page, String(index + 1).padStart(2, '0'), M, yy, 8, { font: 'F2', color: colors.wine });
    addText(page, item, M + 42, yy, 12.5, { font: 'F2', color: colors.ink, maxWidth: 355 });
    addLine(page, M + 42, yy - 16, 498, yy - 16, colors.wine, 0.45, 0.2);
  });
  pages.push(page);

  return pages;
};

const studioPages = (pkg: ReturnType<typeof inferSelectedPackage>, packages: ProposalPackage[], info: ProposalCommercialInfo, takeImage: () => PreparedImage | null) => {
  const pages: PageSpec[] = [];

  let page = makePage(colors.warmPaper);
  addImage(page, takeImage(), M, 126, 184, 562, 'cover');
  addKicker(page, 'Experiência em estúdio', 282, 710, colors.wine);
  addTitle(page, ['LUZ, DIREÇÃO', 'E PRESENÇA'], 282, 660, 32, colors.ink, 255);
  addWrapped(page, 'O estúdio é onde a imagem ganha intenção. Cada detalhe é construído com precisão, luz, direção e composição, para criar retratos fortes, sofisticados e com estética editorial.\nVocê não precisa saber posar. Eu te conduzo em todo o processo, de forma natural, para que você se sinta segura e confiante em cada momento.\nO resultado não é só uma foto. É sobre se enxergar com mais presença, mais força e mais verdade.', 282, 540, 250, 12, 17.5, { color: colors.softInk, maxLines: 16 });
  pages.push(page);

  page = makePage(colors.paper);
  addKicker(page, 'Como funciona', M, 724, colors.wine);
  addTitle(page, ['REFERÊNCIA, LOOKS', 'E CONDUÇÃO'], M, 670, 34, colors.ink, 410);
  addWrapped(page, 'Tudo é construído junto com você.\nDefinimos a proposta, referências e direção do ensaio.\nTe ajudo na escolha dos looks e styling.\nDurante o ensaio, eu te conduzo em cada momento: poses, expressão e construção da imagem.\nVocê não precisa se preocupar com nada. Eu cuido de tudo.', M, 540, 285, 12.7, 18.5, { color: colors.softInk, maxLines: 15 });
  addImage(page, takeImage(), 365, 112, 150, 520, 'cover');
  pages.push(page);

  page = makePage(colors.wine);
  addRect(page, 0, 0, PAGE_W, PAGE_H, colors.wineDark, 0.32);
  addKicker(page, 'Valor do ensaio - Estúdio incluso', M, 735, colors.blush);
  addTitle(page, ['STUDIO', 'EXPERIENCE'], M, 690, 38, colors.white, 360);
  packages.filter(isStudioShortPackage).slice(0, 3).forEach((item, index) => {
    packageCard(page, item, selectedPackageMatch(pkg, item), M, 420 - index * 104, 332, 86, true);
  });
  addWrapped(page, 'Direção completa durante todo o ensaio. Seleção das fotos após o ensaio. Edição profissional. O estúdio pode ser incluso ou contratado à parte, dependendo da proposta.', 400, 436, 126, 10.5, 15, { color: '#f5dbe4', maxLines: 11 });
  pages.push(page);

  page = makePage(colors.black);
  addKicker(page, 'Meia diária', M, 724, colors.blush);
  addTitle(page, ['4 HORAS', 'DE ESTÚDIO'], M, 672, 38, colors.white, 370);
  addWrapped(page, 'Perfeito para quem quer explorar mais variações, looks e conceitos em uma produção editorial mais completa.', M, 555, 405, 12.6, 18, { color: colors.muted, maxLines: 5 });
  packages.filter(isHalfDayPackage).slice(0, 2).forEach((item, index) => {
    simplePackageCard(page, item, selectedPackageMatch(pkg, item), M + index * 254, 320, 230, 145, true);
  });
  addText(page, 'Disponível sob consulta para projetos maiores, marcas e produções completas.', M, 128, 11, { color: colors.blush, maxWidth: 420 });
  pages.push(page);

  page = makePage(colors.warmPaper);
  addKicker(page, 'Diária completa', M, 724, colors.wine);
  addTitle(page, ['8 HORAS', 'DE PRODUÇÃO'], M, 672, 37, colors.ink, 390);
  addWrapped(page, 'Ideal para projetos maiores, marcas, campanhas ou produções completas, com mais tempo para variações, direção e construção visual.', M, 555, 410, 12.6, 18, { color: colors.softInk, maxLines: 5 });
  packages.filter(isFullDayPackage).slice(0, 2).forEach((item, index) => {
    simplePackageCard(page, item, selectedPackageMatch(pkg, item), M + index * 254, 320, 230, 145, false);
  });
  addText(page, 'Condição disponível sob consulta e alinhamento de produção.', M, 128, 11, { color: colors.wine, maxWidth: 420 });
  pages.push(page);

  page = makePage(colors.paper);
  addKicker(page, 'Informações importantes', M, 724, colors.wine);
  addTitle(page, ['O QUE ESTÁ', 'INCLUSO'], M, 668, 34, colors.ink, 360);
  const items = [
    info.extraPhotoLine,
    info.extraHourLine,
    info.reservationLine,
    info.paymentLine,
    info.deliveryLine,
    info.validityLine,
  ];
  items.forEach((item, index) => {
    const yy = 520 - index * 46;
    addText(page, String(index + 1).padStart(2, '0'), M, yy, 8, { font: 'F2', color: colors.wine });
    addText(page, item, M + 42, yy, 12.5, { font: 'F2', color: colors.ink, maxWidth: 355 });
    addLine(page, M + 42, yy - 16, 498, yy - 16, colors.wine, 0.45, 0.2);
  });
  pages.push(page);

  return pages;
};

const contactPage = (kind: TemplateKind, takeImage: (preferredRatio?: 'portrait' | 'landscape' | 'square') => PreparedImage | null) => {
  const page = makePage(kind === 'external' ? colors.black : colors.offBlack);
  const image = takeImage('portrait');
  addRect(page, 0, 0, 382, PAGE_H, page.background, 1);
  addRect(page, 382, 0, 213, PAGE_H, colors.wineDark, 1);
  const imageDrawn = drawImageCoverSafe(page, image, 410, 92, 136, 650);
  if (imageDrawn) {
    addRect(page, 410, 92, 136, 650, colors.black, 0.06);
    addLine(page, 392, 764, 392, 70, colors.blush, 0.7, 0.34);
  } else {
    addText(page, 'MAY', 478, 444, 52, { font: 'F2', color: colors.blush, align: 'center', maxWidth: 130 });
    addLine(page, 412, 606, 544, 606, colors.blush, 0.55, 0.34);
    addLine(page, 412, 304, 544, 304, colors.blush, 0.55, 0.34);
  }
  addKicker(page, 'Próximo passo', M, 700, colors.blush);
  addText(page, 'CONTACT ME', M, 632, 39, { font: 'F2', color: colors.white, tracking: 0.12, maxWidth: 282 });
  addLine(page, M, 598, 198, 598, colors.blush, 0.9, 0.55);
  addText(page, officialContacts.quotesEmail.toUpperCase(), M, 512, 11.5, { font: 'F2', color: colors.blush, tracking: 0.45, maxWidth: 305 });
  addText(page, '@ITSMAYPHOTOGRAPHY', M, 476, 11.5, { font: 'F2', color: colors.blush, tracking: 0.45, maxWidth: 305 });
  addText(page, '+55 11 99817-2513', M, 440, 11.5, { font: 'F2', color: colors.blush, tracking: 0.45, maxWidth: 305 });
  addWrapped(page, 'Se essa proposta fizer sentido para você, o próximo passo é confirmar o orçamento para seguirmos com o contrato e a pré-reserva da data.', M, 318, 300, 14, 21, { font: 'F3', color: colors.white, maxLines: 6 });
  return page;
};

const pdfLibColor = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return rgb(r, g, b);
};

const templateText = (value: any, fallback = '') => pdfText(visibleText(value, fallback));

const drawTemplateText = (
  page: any,
  text: string,
  x: number,
  y: number,
  size: number,
  options: { font: any; color: any; maxWidth?: number; align?: 'left' | 'center' | 'right'; lineHeight?: number; uppercase?: boolean } ,
) => {
  const content = options.uppercase ? templateText(text).toUpperCase() : templateText(text);
  if (!content) return y;
  const font = options.font;
  const maxWidth = options.maxWidth ?? page.getWidth();
  let finalSize = size;
  while (finalSize > 7 && font.widthOfTextAtSize(content, finalSize) > maxWidth) finalSize -= 0.5;
  const width = font.widthOfTextAtSize(content, finalSize);
  const tx = options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x;
  page.drawText(content, { x: tx, y, size: finalSize, font, color: options.color, lineHeight: options.lineHeight ?? finalSize * 1.25 });
  return y - (options.lineHeight ?? finalSize * 1.25);
};

const wrapTemplateLines = (text: string, font: any, size: number, maxWidth: number) => {
  const words = templateText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(next, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
};

const drawTemplateWrapped = (
  page: any,
  text: string,
  x: number,
  y: number,
  width: number,
  size: number,
  options: { font: any; color: any; lineHeight?: number; align?: 'left' | 'center'; maxLines?: number },
) => {
  const lineHeight = options.lineHeight ?? size * 1.35;
  let cursor = y;
  let count = 0;
  for (const line of wrapTemplateLines(text, options.font, size, width)) {
    if (count >= (options.maxLines ?? 999)) break;
    const lineWidth = options.font.widthOfTextAtSize(line, size);
    const tx = options.align === 'center' ? x + (width - lineWidth) / 2 : x;
    page.drawText(line, { x: tx, y: cursor, size, font: options.font, color: options.color, lineHeight });
    cursor -= lineHeight;
    count += 1;
  }
  return cursor;
};

const createStudioTemplateQuoteProposalPdf = async (quote: any, pkg: ReturnType<typeof inferSelectedPackage>, info: ProposalCommercialInfo, siteSettings: any = null): Promise<PdfBuildResult | null> => {
  if (!(await imageExists(studioQuoteTemplatePath))) return null;

  const templateBytes = await fs.readFile(studioQuoteTemplatePath);
  const pdfDoc = await PDFDocument.load(templateBytes);
  pdfDoc.setTitle(`Proposta de ensaio - ${visibleText(quote.client?.name || quote.lead?.name, 'Mayra Balboni')}`);
  pdfDoc.setAuthor('Mayra Balboni');
  pdfDoc.setProducer('Mayra Balboni');

  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const white = pdfLibColor('#f7f2ee');
  const gold = pdfLibColor('#ae825c');
  const burgundy = pdfLibColor('#6a1b2b');
  const studioBeige = pdfLibColor('#e4c7a1');

  const clientName = visibleText(quote.client?.name || quote.lead?.name, 'Cliente');
  const clientLabel = `Proposta para ${clientName}`;
  const quoteLabel = `Orçamento #${quote.id}`;
  const currency = quote.currency || 'BRL';
  const total = info.finalCents || Number(quote.totalCents || pkg.priceCents || 0);
  const original = info.originalCents || Number(quote.totalCents || pkg.priceCents || 0);
  const reservation = info.reservationCents || Math.round(original * (info.reservationPercent / 100));
  const remaining = info.hasChosenPayment ? info.remainingCents : Math.max(0, original - reservation);
  const reservationLabel = info.paymentMethod === PAYMENT_PIX_CASH || info.paymentMethod === PAYMENT_CREDIT_CARD ? 'Pagamento inicial' : 'Reserva / sinal';
  const contactEmail = publicContactEmail(visibleText(siteSettings?.email, officialContacts.quotesEmail), officialContacts.quotesEmail);
  const contactInstagram = visibleText(siteSettings?.instagram, 'itsmayphotography').replace(/^@/, '').toUpperCase();
  const contactWhatsapp = formatWhatsappDisplay(siteSettings?.whatsapp || '+55 11 99817-2513');

  const pages = pdfDoc.getPages();

  const cover = pages[0];
  drawTemplateText(cover, clientLabel, 106, 182, 25, { font: helveticaBold, color: white, maxWidth: 430 });
  drawTemplateText(cover, quoteLabel, 106, 150, 17, { font: helvetica, color: white, maxWidth: 260 });

  if (pages[2]) {
    const experiencePage = pages[2];
    experiencePage.drawRectangle({ x: 410, y: 212, width: 238, height: 86, color: studioBeige });
  }

  const valuePage = pages[4];
  valuePage.drawRectangle({ x: 420, y: 48, width: 566, height: 372, color: burgundy });
  drawTemplateText(valuePage, 'PACOTE ESCOLHIDO', 960, 360, 17, { font: helveticaBold, color: gold, maxWidth: 340, uppercase: true, align: 'right' });
  drawTemplateText(valuePage, pkg.name, 960, 323, 34, { font: timesBold, color: white, maxWidth: 340, uppercase: true, align: 'right' });
  drawTemplateText(valuePage, `${pkg.photosIncluded || ''} fotos editadas`.trim(), 960, 276, 22, { font: helvetica, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, pkg.duration || 'Até 2 horas', 960, 244, 22, { font: helvetica, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, 'Direção completa durante todo o ensaio', 960, 212, 18, { font: helvetica, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, 'Seleção das fotos após o ensaio', 960, 186, 18, { font: helvetica, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, 'Edição profissional', 960, 160, 18, { font: helvetica, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, `Investimento: ${formatMoney(total, currency)}`, 960, 124, 22, { font: helveticaBold, color: white, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, `${reservationLabel}: ${formatMoney(reservation, currency)}`, 960, 94, 18, { font: helveticaBold, color: gold, maxWidth: 340, align: 'right' });
  drawTemplateText(valuePage, `Restante: ${formatMoney(remaining, currency)}`, 960, 68, 18, { font: helveticaBold, color: gold, maxWidth: 340, align: 'right' });

  const contact = pages[6];
  contact.drawRectangle({ x: 205, y: 805, width: 650, height: 300, color: burgundy });
  drawTemplateWrapped(
    contact,
    'Se essa proposta fizer sentido para você, o próximo passo é confirmar o orçamento para seguirmos com o contrato e a pré-reserva da data.',
    286,
    1034,
    488,
    26,
    { font: helvetica, color: gold, lineHeight: 34, align: 'center', maxLines: 5 },
  );
  contact.drawRectangle({ x: 250, y: 476, width: 558, height: 368, color: burgundy });
  drawTemplateText(contact, 'E-MAIL', 529, 748, 18, { font: helveticaBold, color: gold, maxWidth: 360, align: 'center', uppercase: true });
  drawTemplateText(contact, contactEmail, 529, 716, 17, { font: helvetica, color: gold, maxWidth: 420, align: 'center', uppercase: true });
  drawTemplateText(contact, 'INSTAGRAM', 529, 666, 18, { font: helveticaBold, color: gold, maxWidth: 360, align: 'center', uppercase: true });
  drawTemplateText(contact, `@${contactInstagram}`, 529, 634, 17, { font: helvetica, color: gold, maxWidth: 420, align: 'center', uppercase: true });
  drawTemplateText(contact, 'WHATSAPP', 529, 584, 18, { font: helveticaBold, color: gold, maxWidth: 360, align: 'center', uppercase: true });
  drawTemplateText(contact, contactWhatsapp, 529, 552, 17, { font: helvetica, color: gold, maxWidth: 420, align: 'center', uppercase: true });

  const buffer = Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
  return {
    buffer,
    template: 'studio',
    warnings: [],
    imageSources: [],
    imageAudit: [],
    mayraPortraitSource: null,
  };
};

const buildPdf = (pages: PageSpec[], images: PreparedImage[]) => {
  const objects: Buffer[] = [];
  const addObject = (content: Buffer | string) => {
    objects.push(Buffer.isBuffer(content) ? content : Buffer.from(content, 'latin1'));
    return objects.length;
  };

  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontRegularId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const fontItalicId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
  const graphicsId = addObject(graphicsStateResources());

  const imageObjectIds = new Map<string, number>();
  for (const image of images) {
    const header = Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.data.length} >>\nstream\n`, 'latin1');
    const footer = Buffer.from('\nendstream', 'latin1');
    imageObjectIds.set(image.id, addObject(Buffer.concat([header, image.data, footer])));
  }

  const pageIds: number[] = [];
  for (const page of pages) {
    const content = page.ops.join('\n');
    const contentId = addObject(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    const xObjects = images.map((image) => `/${image.id} ${imageObjectIds.get(image.id)} 0 R`).join(' ');
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontItalicId} 0 R >> /XObject << ${xObjects} >> /ExtGState ${graphicsId} 0 R >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`, 'latin1');
  objects[pagesId - 1] = Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`, 'latin1');

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = [0];
  let cursor = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(cursor);
    const prefix = Buffer.from(`${index + 1} 0 obj\n`, 'latin1');
    const suffix = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(prefix, object, suffix);
    cursor += prefix.length + object.length + suffix.length;
  });
  const xrefAt = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
};

export const createEditorialQuoteProposalPdf = async (prisma: PrismaLike, quote: any): Promise<PdfBuildResult> => {
  const pkg = inferSelectedPackage(quote);
  const template = inferTemplate(quote, pkg);
  const warnings: string[] = [];
  const siteSettingsPromise = prisma.siteSettings?.findFirst
    ? prisma.siteSettings.findFirst().catch(() => null)
    : Promise.resolve(null);
  const [currentCommercialSnapshot, siteSettings] = await Promise.all([
    commercialSnapshot(prisma),
    siteSettingsPromise,
  ]);
  const settingsSnapshot = quote.commercialSnapshot ?? currentCommercialSnapshot;
  const commercialInfo = buildCommercialInfo(settingsSnapshot, quote);

  if (template === 'studio') {
    const templatePdf = await createStudioTemplateQuoteProposalPdf(quote, pkg, commercialInfo, siteSettings);
    if (templatePdf) return templatePdf;
    warnings.push('Template Studio Canva não encontrado. Usando renderizador editorial antigo como fallback.');
  }

  const [portfolioImages, mayraPortrait] = await Promise.all([
    getAllowedPortfolioImagesForQuote(prisma, quote, template),
    getMayraPortraitForProposal(prisma),
  ]);

  if (!portfolioImages.length) warnings.push(`Faltam fotos publicadas do portfólio para template ${template}.`);
  if (portfolioImages.length && portfolioImages.every((image) => image.keywordScore <= 0)) warnings.push(`Faltam fotos categorizadas para template ${template}. Usando somente fotos públicas publicadas do portfólio.`);
  if (!mayraPortrait) warnings.push('Foto institucional da Mayra não configurada. A página "Quem é a May?" foi gerada sem retrato para evitar uso indevido de foto de cliente/modelo.');
  if (!hasTemplateSignal(quote, pkg)) warnings.push('Template não identificado pelo pacote/briefing. Usando Studio como fallback visual.');

  const coverUsed = new Set<string>();
  const coverHero = pickValidPortfolioImage(portfolioImages, coverUsed, { preferredRatio: 'portrait' });
  const takeImage = imageSequence(portfolioImages, coverUsed);
  const pages = [
    coverPage(template, coverHero, quote, pkg),
    mayPage(template, mayraPortrait),
    directionPage(quote, pkg, template, takeImage),
    selectedPackagePage(quote, pkg, commercialInfo, template, takeImage),
    importantInfoPage(commercialInfo, takeImage),
    contactPage(template, takeImage),
  ];

  const pdfImages = mayraPortrait ? [mayraPortrait, ...portfolioImages] : portfolioImages;

  return {
    buffer: buildPdf(pages, pdfImages),
    template,
    warnings,
    imageSources: portfolioImages.map((image) => image.source),
    imageAudit: portfolioImages.map((image) => ({
      sourceType: image.sourceType,
      projectId: image.projectId,
      projectTitle: image.projectTitle,
      category: image.category,
      tags: image.tags,
      isPublished: image.isPublished,
      isActive: image.isActive,
      publicPath: image.publicPath,
      filePath: image.filePath,
      reason: image.reason,
    })),
    mayraPortraitSource: mayraPortrait?.source ?? null,
  };
};
