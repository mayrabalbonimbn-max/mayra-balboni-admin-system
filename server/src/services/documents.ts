import crypto from 'crypto';
import fsSync from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { recordActivityEvent } from './workflow.js';
import { createEditorialQuoteProposalPdf } from './quoteProposalPdf.js';
import { isPortfolioSessionContract } from './portfolioSession.js';
import { CONTRACT_TEMPLATE_PORTFOLIO, renderTemplateForContract } from './contractTemplates.js';
import { decorateSelectedGalleryPhotosForDisplay } from './gallerySelectionOrdering.js';
import { formatCep, formatCpf, formatPhone, formatRg, sanitizePdfText } from '../lib/brDocuments.js';

type PrismaLike = any;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const documentsRoot = path.resolve(__dirname, '../../private_documents');
const privateUploadsRoot = path.resolve(__dirname, '../../private_uploads');

const missing = 'A definir';
const OFFICIAL_SERVICE_CONTRACT_RE =
  /CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS|CONTRATO DE PRESTACAO DE SERVICOS FOTOGRAFICOS/i;
const OFFICIAL_PORTFOLIO_CONTRACT_RE =
  /CONTRATO DE (?:AUTORIZAÇÃO DE )?USO DE IMAGEM (?:E|-)\s*ENSAIO DE PORTFÓLIO|CONTRATO DE (?:AUTORIZACAO DE )?USO DE IMAGEM (?:E|-)\s*ENSAIO DE PORTFOLIO/i;

const asText = (value: any, fallback = missing) => {
  const text = sanitizePdfText(value);
  return text || fallback;
};

const firstText = (...values: any[]) => values.map((value) => sanitizePdfText(value)).find((value) => value.trim())?.trim() || null;
const objectValue = (value: any) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const portfolioResponseFromContract = (contract: any = {}) => {
  const leadData = objectValue(contract?.quote?.lead?.data ?? contract?.lead?.data);
  return objectValue(leadData.portfolioSessionFormResponse);
};

const missingPortfolioContractFields = (contract: any = {}) => {
  const response = portfolioResponseFromContract(contract);
  const personal = objectValue(response.personalData);
  const contact = objectValue(response.contactData);
  const address = objectValue(response.addressData);
  const service = objectValue(response.serviceData);
  const witness = objectValue(response.witnessData);
  const consents = objectValue(response.consents);
  const missingFields: string[] = [];

  if (!firstText(personal.fullName, contract?.quote?.client?.name, contract?.quote?.lead?.name)) missingFields.push('nome da modelo');
  if (!firstText(personal.cpf)) missingFields.push('CPF da modelo');
  if (!firstText(personal.rg)) missingFields.push('RG da modelo');
  if (!firstText(personal.birthDate)) missingFields.push('data de nascimento da modelo');
  if (!firstText(address.fullAddress, address.street)) missingFields.push('endereço da modelo');
  if (!firstText(contact.whatsapp, contact.phone)) missingFields.push('WhatsApp da modelo');
  if (!firstText(contact.email)) missingFields.push('e-mail da modelo');
  if (!firstText(contact.instagram)) missingFields.push('Instagram da modelo');
  if (!firstText(service.serviceType)) missingFields.push('tipo de ensaio');
  if (!firstText(service.desiredDate, service.availability)) missingFields.push('disponibilidade/data do ensaio');
  if (!firstText(service.desiredTime)) missingFields.push('horário do ensaio');
  if (!firstText(service.location, service.local)) missingFields.push('local combinado');
  if (!firstText(witness.fullName, witness.name)) missingFields.push('nome da testemunha da modelo');
  if (!firstText(witness.cpf)) missingFields.push('CPF da testemunha da modelo');
  if (!firstText(witness.email)) missingFields.push('e-mail da testemunha da modelo');

  const requiredConsentKeys = [
    'truthfulData',
    'privacyAccepted',
    'dataTreatmentAccepted',
    'portfolioSessionAware',
    'noCacheAware',
    'includedPhotosAware',
    'extrasAware',
    'imageUseAuthorization',
    'privateGalleryAware',
    'noPreviewDownloadAware',
    'contractReviewAware',
    'portfolioSessionTermsAccepted',
  ];
  if (requiredConsentKeys.some((key) => consents[key] !== true)) missingFields.push('12 aceites obrigatórios do Formulário 3');

  return missingFields;
};

const assertOfficialContractHtml = (html: string, portfolioSession: boolean) => {
  const valid = portfolioSession
    ? OFFICIAL_PORTFOLIO_CONTRACT_RE.test(html)
    : OFFICIAL_SERVICE_CONTRACT_RE.test(html);
  if (!valid) {
    throw Object.assign(new Error('Contrato visual oficial indisponível para geração de PDF.'), { statusCode: 409 });
  }
};

const resolveMayraWitness = (response: any = {}) => {
  const override = response?.signers?.mayraWitness ?? response?.mayraWitness ?? {};
  return {
    name: firstText(override.name, override.fullName, process.env.ZAPSIGN_MAYRA_WITNESS_NAME, process.env.MAYRA_WITNESS_NAME),
    email: firstText(override.email, process.env.ZAPSIGN_MAYRA_WITNESS_EMAIL, process.env.MAYRA_WITNESS_EMAIL),
    cpf: formatCpf(firstText(override.cpf, process.env.ZAPSIGN_MAYRA_WITNESS_CPF, process.env.MAYRA_WITNESS_CPF)) || firstText(override.cpf, process.env.ZAPSIGN_MAYRA_WITNESS_CPF, process.env.MAYRA_WITNESS_CPF),
    whatsapp: formatPhone(firstText(override.whatsapp, override.phone, process.env.ZAPSIGN_MAYRA_WITNESS_WHATSAPP, process.env.MAYRA_WITNESS_WHATSAPP)) || firstText(override.whatsapp, override.phone, process.env.ZAPSIGN_MAYRA_WITNESS_WHATSAPP, process.env.MAYRA_WITNESS_WHATSAPP),
  };
};

const asPdfText = (value: any) =>
  asText(value, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const formatMoney = (cents: number, currency = 'BRL') => {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  if (currency === 'BRL') return (safe / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return `${currency} ${(safe / 100).toFixed(2)}`;
};

const formatDate = (value: any) => {
  if (!value) return missing;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return missing;
  return date.toLocaleDateString('pt-BR');
};

const slugify = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'documento';

const escapePdf = (value: string) => asPdfText(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const escapeHtml = (value: any) =>
  sanitizePdfText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const optionalWitnessLine = (label: string, value: any) => {
  const text = firstText(value);
  return text ? `<br/>${label}: ${escapeHtml(text)}` : '';
};

const contractFormResponseFromContract = (contract: any) => {
  const quoteId = contract?.quoteId ?? contract?.quote?.id;
  const data = contract?.quote?.lead?.data ?? contract?.lead?.data ?? {};
  const byQuote = quoteId ? data?.contractForms?.[String(quoteId)] : null;
  return byQuote || data?.contractFormResponse || {};
};

const mayraWitnessHtmlFromContract = (contract: any) => {
  const witness = resolveMayraWitness(contractFormResponseFromContract(contract));
  if (!witness.name) return '';
  return `<div class="line"><strong>Testemunha da contratada</strong><br/>Nome: ${escapeHtml(witness.name)}${optionalWitnessLine('CPF', witness.cpf)}${optionalWitnessLine('E-mail', witness.email)}</div>`;
};

const ensureMayraWitnessInContractHtml = (html: string, contract: any) => {
  if (/Testemunha da (?:contratada|fot[oó]grafa|Mayra)/i.test(html)) return html;
  const mayraWitnessHtml = mayraWitnessHtmlFromContract(contract);
  if (!mayraWitnessHtml) return html;
  const witnessGrid = /(<h2[^>]*>\s*Testemunhas\s*<\/h2>\s*)<div class="signatures"[^>]*>([\s\S]*?)<\/div>\s*(?=<\/div>\s*<\/body>)/i;
  if (witnessGrid.test(html)) {
    return html.replace(witnessGrid, (_match, heading, inner) => `${heading}<div class="signatures">${inner}${mayraWitnessHtml}</div>\n`);
  }
  return html.replace(
    /(<h2[^>]*>\s*Testemunhas\s*<\/h2>)/i,
    `$1\n    <div class="signatures">${mayraWitnessHtml}</div>`,
  );
};

const wrapLine = (value: string, limit = 92) => {
  const text = asPdfText(value);
  if (text.length <= limit) return [text || missing];
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }
    if (`${current} ${word}`.length > limit) {
      lines.push(current);
      current = word;
    } else {
      current = `${current} ${word}`;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [missing];
};

const htmlToLines = (html: string | null | undefined) => {
  const normalized = asText(html, '')
    .replace(/<\/(p|div|h1|h2|h3|li|section|article|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return normalized.length ? normalized : [missing];
};

const renderContractHtmlToPdf = async (html: string, stage: 'review' | 'approved_for_signature') => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 1 });
    const stageLabel = stage === 'review' ? 'Documento para revisão — ainda não assinado' : 'Contrato aprovado para assinatura';
    const cleanedHtml = html
      .replace(/\s*·\s*Rascunho para revisão administrativa/gi, ` · ${stageLabel}`)
      .replace(/<p>\s*(?:<strong>)?\s*Origem técnica do envio:\s*(?:<\/strong>)?[\s\S]*?<\/p>/gi, '');
    const printableHtml = cleanedHtml.replace(
      '</style>',
      `
    @page { size: A4; margin: 12mm; }
    @media print {
      html, body { background: #ffffff !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .page { max-width: none !important; margin: 0 auto !important; box-shadow: none !important; }
    }
  </style>`,
    );

    await page.setContent(printableHtml, { waitUntil: 'networkidle' });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });
  } finally {
    await browser.close();
  }
};

const renderPrivateHtmlToPdf = async (html: string) => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
    });
  } finally {
    await browser.close();
  }
};

const section = (title: string, lines: string[]) => ['', title.toUpperCase(), ...lines];

const createPdfBuffer = (rawLines: string[]) => {
  const lines = rawLines.flatMap((line) => wrapLine(line));
  const pageSize = 46;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += pageSize) pages.push(lines.slice(i, i + pageSize));
  if (!pages.length) pages.push([missing]);

  const objects: string[] = [];
  const pageRefs: number[] = [];
  const fontId = 3 + pages.length * 2;

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = '';

  pages.forEach((pageLines, index) => {
    const pageObjId = 3 + index * 2;
    const contentObjId = pageObjId + 1;
    pageRefs.push(pageObjId);
    const content = [
      'BT',
      '/F1 11 Tf',
      '50 792 Td',
      '14 TL',
      ...pageLines.map((line) => `(${escapePdf(line)}) Tj T*`),
      'ET',
    ].join('\n');

    objects[pageObjId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentObjId} 0 R >>`;
    objects[contentObjId - 1] = `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });

  objects[1] = `<< /Type /Pages /Kids [${pageRefs.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[fontId - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
};

const storePdf = async (kind: string, fileBaseName: string, pdf: Buffer) => {
  const now = new Date();
  const relativeDir = path.join(kind.toLowerCase(), String(now.getUTCFullYear()));
  const dir = path.resolve(documentsRoot, relativeDir);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const fileName = `${slugify(fileBaseName)}-${Date.now()}.pdf`;
  const absolutePath = path.resolve(dir, fileName);
  if (!absolutePath.startsWith(`${documentsRoot}${path.sep}`)) {
    throw Object.assign(new Error('Caminho de documento inválido.'), { statusCode: 400 });
  }
  await fs.writeFile(absolutePath, pdf, { mode: 0o600 });
  await fs.chmod(absolutePath, 0o600).catch(() => undefined);
  return {
    fileName,
    relativePath: path.join(relativeDir, fileName),
    sizeBytes: pdf.length,
    checksum: crypto.createHash('sha256').update(pdf).digest('hex'),
  };
};

const storeJson = async (kind: string, fileBaseName: string, payload: any) => {
  const now = new Date();
  const relativeDir = path.join('contract-form-responses', String(now.getUTCFullYear()));
  const dir = path.resolve(documentsRoot, relativeDir);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(dir, 0o700).catch(() => undefined);

  const json = `${JSON.stringify(payload, null, 2)}\n`;
  const fileName = `${slugify(fileBaseName)}-${Date.now()}.json`;
  const absolutePath = path.resolve(dir, fileName);
  if (!absolutePath.startsWith(`${documentsRoot}${path.sep}`)) {
    throw Object.assign(new Error('Caminho de documento inválido.'), { statusCode: 400 });
  }
  await fs.writeFile(absolutePath, json, { mode: 0o600 });
  await fs.chmod(absolutePath, 0o600).catch(() => undefined);
  return {
    fileName,
    relativePath: path.join(relativeDir, fileName),
    sizeBytes: Buffer.byteLength(json, 'utf8'),
    checksum: crypto.createHash('sha256').update(json).digest('hex'),
  };
};

const formatDateTime = (value: any) => {
  if (!value) return missing;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return missing;
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

const humanValue = (value: any, fallback = missing) => {
  if (value == null || value === '') return fallback;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (Array.isArray(value)) return value.map((item) => humanValue(item, '')).filter(Boolean).join(', ') || fallback;
  if (typeof value === 'object') return fallback;
  return sanitizePdfText(value) || fallback;
};

const formatDocumentValue = (label: string, value: any) => {
  const text = humanValue(value, '');
  if (!text) return text;
  const normalized = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (normalized.includes('cpf')) return formatCpf(text) || text;
  if (normalized === 'rg' || normalized.includes('rg ')) return formatRg(text) || text;
  if (normalized.includes('cep')) return formatCep(text) || text;
  if (normalized.includes('telefone') || normalized.includes('whatsapp')) return formatPhone(text) || text;
  if (normalized.includes('endereco')) return text.replace(/\b(\d{5})[-.\s]?(\d{3})\b/g, '$1-$2');
  return text;
};

const isAffirmative = (value: any) => {
  const text = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return value === true || text === 'sim' || text.startsWith('sim ') || text.includes('autorizo') || text.includes('aceito') || text.includes('confirmo');
};

const infoRows = (items: Array<[string, any]>) =>
  items
    .filter(([, value]) => humanValue(value, '') !== '')
    .map(([label, value]) => `<div class="row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(formatDocumentValue(label, value))}</dd></div>`)
    .join('');

const sectionHtml = (title: string, rows: Array<[string, any]>, emptyText = 'Não informado') => {
  const content = infoRows(rows);
  return `<section><h2>${escapeHtml(title)}</h2>${content || `<p class="empty">${escapeHtml(emptyText)}</p>`}</section>`;
};

const adminPdfContactEmail = () => process.env.CONTACT_EMAIL || 'mayra_balboni@icloud.com';

const adminPdfStyles = (extraCss = '') => `
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; background: #050505; color: #f5f0f2; }
    body {
      font-family: Inter, "Helvetica Neue", Arial, sans-serif;
      font-size: 11px;
      line-height: 1.48;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .admin-page {
      min-height: 297mm;
      padding: 13mm 12mm 11mm;
      background:
        radial-gradient(circle at 18% 0%, rgba(139, 38, 61, .26), transparent 34%),
        linear-gradient(180deg, #080607 0%, #050505 52%, #070707 100%);
    }
    header.admin-hero {
      padding: 18px 18px 16px;
      border: 1px solid rgba(255,255,255,.10);
      border-radius: 16px;
      background: linear-gradient(135deg, rgba(255,255,255,.06), rgba(255,255,255,.025));
      box-shadow: 0 24px 70px rgba(0,0,0,.42);
      break-inside: avoid;
    }
    .brand {
      color: #f3bfd0;
      font-size: 9px;
      font-weight: 900;
      letter-spacing: .24em;
      text-transform: uppercase;
    }
    h1 {
      margin: 8px 0 0;
      max-width: 92%;
      color: #fff9fb;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 25px;
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: .02em;
      text-transform: uppercase;
    }
    .hero-meta {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 16px;
      margin-top: 14px;
      color: rgba(255,255,255,.68);
      font-size: 9.5px;
    }
    .hero-meta strong { color: #f5f0f2; font-weight: 800; }
    .summary {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 9px;
      margin: 12px 0;
      break-inside: avoid;
    }
    .stat {
      min-height: 58px;
      padding: 10px;
      border: 1px solid rgba(255,255,255,.10);
      border-radius: 12px;
      background: #111111;
    }
    .stat span, dt {
      display: block;
      color: rgba(255,255,255,.58);
      font-size: 7.8px;
      font-weight: 900;
      letter-spacing: .14em;
      text-transform: uppercase;
    }
    .stat strong {
      display: block;
      margin-top: 6px;
      color: #fff9fb;
      font-size: 12px;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    section {
      margin: 0 0 10px;
      padding: 12px;
      border: 1px solid rgba(255,255,255,.10);
      border-radius: 14px;
      background: #111111;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    h2 {
      margin: 0 0 9px;
      color: #f3bfd0;
      font-size: 9px;
      font-weight: 900;
      letter-spacing: .18em;
      text-transform: uppercase;
    }
    .row {
      display: grid;
      grid-template-columns: 158px minmax(0, 1fr);
      gap: 10px;
      padding: 7px 0;
      border-top: 1px solid rgba(255,255,255,.075);
    }
    .row:first-of-type { border-top: 0; padding-top: 0; }
    dd {
      margin: 0;
      color: #f5f0f2;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .empty { margin: 0; color: rgba(255,255,255,.58); }
    ul { margin: 0; padding-left: 16px; }
    li { margin: 0 0 5px; color: #f5f0f2; }
    .technical, .technical dd { color: rgba(255,255,255,.66); font-size: 9px; }
    .note {
      margin: 0;
      color: rgba(255,255,255,.74);
      font-size: 11px;
      line-height: 1.6;
    }
    footer {
      margin-top: 12px;
      padding-top: 9px;
      border-top: 1px solid rgba(255,255,255,.10);
      color: rgba(255,255,255,.55);
      font-size: 8.5px;
      letter-spacing: .03em;
    }
    ${extraCss}
  </style>`;

const adminStat = (label: string, value: any) =>
  humanValue(value, '') ? `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(humanValue(value))}</strong></div>` : '';

const adminSummary = (cards: Array<[string, any]>) => {
  const content = cards.map(([label, value]) => adminStat(label, value)).filter(Boolean).join('');
  return content ? `<section class="summary">${content}</section>` : '';
};

const adminPdfLayout = (input: {
  title: string;
  documentLabel?: string;
  subjectName?: string | null;
  generatedAt?: any;
  status?: string | null;
  reference?: string | null;
  cards?: Array<[string, any]>;
  body: string;
  extraCss?: string;
}) => `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.title)}</title>
  ${adminPdfStyles(input.extraCss)}
</head>
<body>
  <main class="admin-page">
    <header class="admin-hero">
      <div class="brand">Mayra Balboni</div>
      <h1>${escapeHtml(input.title)}</h1>
      <div class="hero-meta">
        ${input.documentLabel ? `<div>Documento: <strong>${escapeHtml(input.documentLabel)}</strong></div>` : ''}
        ${input.subjectName ? `<div>Cliente/modelo: <strong>${escapeHtml(input.subjectName)}</strong></div>` : ''}
        <div>Gerado em: <strong>${escapeHtml(formatDateTime(input.generatedAt || new Date()))}</strong></div>
        ${input.status ? `<div>Status: <strong>${escapeHtml(input.status)}</strong></div>` : ''}
        ${input.reference ? `<div>Referência: <strong>${escapeHtml(input.reference)}</strong></div>` : ''}
      </div>
    </header>
    ${adminSummary(input.cards ?? [])}
    ${input.body}
    <footer>Documento administrativo privado · Contato: ${escapeHtml(adminPdfContactEmail())}</footer>
  </main>
</body>
</html>`;

const acceptanceItemsFromSnapshot = (snapshot: any) => {
  const acceptedTexts = Array.isArray(snapshot?.acceptances?.acceptedTexts) ? snapshot.acceptances.acceptedTexts.filter(Boolean) : [];
  const items = new Set<string>(acceptedTexts.map((item: any) => humanValue(item, '')).filter(Boolean));
  const addWhen = (condition: any, label: string) => {
    if (isAffirmative(condition)) items.add(label);
  };
  const budget = snapshot?.acceptances?.budget ?? {};
  const agenda = snapshot?.acceptances?.agendaAndDelivery ?? {};
  const final = snapshot?.acceptances?.final ?? {};
  const legacy = snapshot?.acceptances?.legacy ?? {};
  addWhen(budget.truthfulData ?? final.truthfulData ?? legacy.truthfulData, 'A cliente confirmou que os dados informados são verdadeiros.');
  addWhen(budget.dataUse ?? final.dataUse ?? legacy.dataUse, 'A cliente autorizou o uso dos dados para elaboração do contrato.');
  addWhen(budget.privacyPolicy ?? final.privacyPolicy ?? legacy.privacyPolicy, 'A cliente aceitou a Política de Privacidade.');
  addWhen(budget.packageAware ?? legacy.packageAware, 'A cliente confirmou ciência sobre o pacote e fotos inclusas.');
  addWhen(budget.paymentAware ?? legacy.paymentAware, 'A cliente confirmou ciência sobre as condições de pagamento.');
  addWhen(agenda.dateConfirmation ?? legacy.dateConfirmation, 'A cliente confirmou ciência de que a data só será confirmada após contrato assinado e pagamento confirmado.');
  addWhen(agenda.selectionGalleryAware ?? legacy.selectionGalleryAware, 'A cliente confirmou ciência de que a seleção será feita em galeria de escolha.');
  addWhen(agenda.deliveryDeadlineAware ?? legacy.deliveryDeadlineAware, 'A cliente confirmou ciência do prazo de entrega.');
  return [...items];
};

const buildContractFormResponsePdfHtml = (snapshot: any, contract: any) => {
  const client = snapshot.client ?? {};
  const legal = snapshot.legalData ?? {};
  const address = snapshot.address ?? {};
  const service = snapshot.service ?? {};
  const payment = snapshot.payment ?? {};
  const imageUse = snapshot.imageUse ?? {};
  const minors = snapshot.minors ?? {};
  const witnesses = snapshot.witnesses ?? {};
  const evidence = snapshot.privacyAndEvidence ?? {};
  const acceptances = acceptanceItemsFromSnapshot(snapshot);
  const contractStatus = contract?.status ? `Contrato ${contract.status}` : humanValue(snapshot.status, 'Aguardando revisão');
  const minorRows = isAffirmative(minors.hasMinor)
    ? [
        ['Nome do menor', minors.minorName],
        ['Data de nascimento', minors.minorBirthDate],
        ['RG do menor', minors.minorRg],
        ['Responsável legal', minors.responsibleName],
        ['CPF do responsável', minors.responsibleCpf],
        ['RG do responsável', minors.responsibleRg],
        ['Telefone do responsável', minors.responsiblePhone],
        ['E-mail do responsável', minors.responsibleEmail],
        ['Grau de parentesco', minors.relationship],
        ['Uso de imagem do menor', minors.minorImageAuthorization],
        ['Acompanhamento do responsável', minors.guardianAttendanceAware],
      ] as Array<[string, any]>
    : [];

  const body = `
  ${sectionHtml('Dados pessoais', [
    ['Nome completo', client.name],
    ['CPF', legal.cpf],
    ['RG', legal.rg],
    ['Data de nascimento', legal.birthDate],
    ['Nacionalidade', legal.nationality],
    ['Estado civil', legal.civilStatus],
    ['Profissão', legal.profession],
  ])}
  ${sectionHtml('Contato', [
    ['E-mail', client.email],
    ['WhatsApp', client.whatsapp],
    ['Telefone alternativo', client.alternatePhone],
    ['Instagram', client.instagram],
  ])}
  ${sectionHtml('Endereço', [
    ['CEP', address.cep],
    ['Rua', address.street],
    ['Número', address.number],
    ['Complemento', address.complement],
    ['Bairro', address.neighborhood],
    ['Cidade', address.city],
    ['Estado', address.state],
  ])}
  ${sectionHtml('Serviço contratado', [
    ['Tipo de serviço', service.serviceType],
    ['Pacote escolhido', service.packageName],
    ['Valor aprovado', service.totalAmount],
    ['Quantidade de fotos inclusas', service.photosIncluded],
    ['Duração', service.duration],
    ['Local', service.location],
    ['Endereço do local', service.locationAddress],
    ['Data desejada', service.desiredDate],
    ['Período desejado', service.desiredPeriod],
    ['Horário desejado', service.desiredTime],
    ['Pessoas fotografadas', service.photographedPeople],
    ['Quantidade de pessoas', service.peopleCount],
    ['Objetivo do ensaio/evento', service.objective],
    ['Observações', service.observations],
  ])}
  ${sectionHtml('Pagamento', [
    ['Forma de pagamento escolhida', payment.method],
    ['Valor total', payment.originalValue || service.originalAmount],
    ['Desconto', payment.discountValue || service.discountAmount],
    ['Valor final', payment.totalValue || service.totalAmount],
    ['Reserva/sinal', payment.reservationValue || service.reservationAmount],
    ['Valor restante', payment.remainingValue || service.remainingAmount],
    ['Condições acordadas', payment.conditions],
  ])}
  ${sectionHtml('Uso de imagem', [
    ['Autorização de uso de imagem', imageUse.allowsImageUse],
    ['Autorização para marcação no Instagram', imageUse.allowsInstagramTag],
    ['Instagram para marcação', imageUse.instagramForTag],
    ['Observações sobre uso de imagem', imageUse.observations],
  ])}
  ${minorRows.length ? sectionHtml('Menores de idade', minorRows) : '<section><h2>Menores de idade</h2><p class="empty">Não há pessoa menor de idade informada para este serviço.</p></section>'}
  ${sectionHtml('Testemunha da contratante', [
    ['Nome', witnesses.clientWitness?.name],
    ['E-mail', witnesses.clientWitness?.email],
    ['WhatsApp', witnesses.clientWitness?.whatsapp],
    ['CPF', witnesses.clientWitness?.cpf],
  ])}
  ${sectionHtml('Testemunha da fotógrafa', [
    ['Nome', witnesses.mayraWitness?.name],
    ['E-mail', witnesses.mayraWitness?.email],
    ['WhatsApp', witnesses.mayraWitness?.whatsapp],
    ['CPF', witnesses.mayraWitness?.cpf],
  ])}
  <section>
    <h2>Aceites e declarações</h2>
    ${acceptances.length ? `<ul>${acceptances.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="empty">Nenhum aceite registrado no snapshot privado.</p>'}
  </section>
  <section class="technical">
    <h2>Registro técnico mínimo</h2>
    ${infoRows([
      ['Data/hora do envio', formatDateTime(snapshot.submittedAt || evidence.acceptedAt)],
      ['IP', evidence.ipAddress],
      ['User-agent', evidence.userAgent],
      ['Origem', 'Formulário 2'],
      ['Contrato interno', contract?.id ?? snapshot.links?.contractId],
      ['Quote interna', contract?.quoteId ?? snapshot.links?.quoteId],
    ])}
  </section>
`;

  return adminPdfLayout({
    title: 'Registro do Formulário Contratual',
    documentLabel: 'Formulário 2',
    subjectName: humanValue(client.name),
    generatedAt: snapshot.submittedAt || evidence.acceptedAt,
    status: contractStatus,
    reference: `Contrato #${humanValue(contract?.id ?? snapshot.links?.contractId)} · Quote #${humanValue(contract?.quoteId ?? snapshot.links?.quoteId)}`,
    cards: [
      ['Serviço', service.serviceType],
      ['Pacote', service.packageName],
      ['Valor', payment.totalValue || service.totalAmount],
      ['Pagamento', payment.method],
      ['Uso de imagem', imageUse.allowsImageUse],
      ['Menores', isAffirmative(minors.hasMinor) ? 'Informado' : 'Não informado'],
      ['Testemunha', witnesses.clientWitness?.name],
      ['Status', contractStatus],
    ],
    body,
  });
};

export const resolveDocumentPath = (storagePath: string | null | undefined) => {
  if (!storagePath) return null;
  const fullPath = path.resolve(documentsRoot, storagePath);
  if (!fullPath.startsWith(`${documentsRoot}${path.sep}`)) return null;
  return fullPath;
};

const compactObject = (value: Record<string, any>) =>
  Object.fromEntries(Object.entries(value).filter(([, raw]) => raw !== undefined));

export const documentRecordNamingInclude = {
  client: true,
  lead: true,
  quote: { include: { client: true, lead: true } },
  contract: { include: { client: true, lead: true, quote: { include: { client: true, lead: true } } } },
  gallery: { include: { client: true, lead: true } },
  payment: {
    include: {
      contract: { include: { client: true, lead: true, quote: { include: { client: true, lead: true } } } },
      order: { include: { gallery: { include: { client: true, lead: true } } } },
    },
  },
} as any;

const documentKindLabels: Record<string, string> = {
  FORM1_RESPONSE_PDF: 'Respostas Formulário 1',
  CONTRACT_FORM_RESPONSE_PDF: 'Respostas Formulário 2',
  CONTRACT_FORM_RESPONSE_JSON: 'Respostas Formulário 2',
  PORTFOLIO_FORM_RESPONSE_PDF: 'Respostas Ensaio de Portfólio',
  QUOTE_PDF: 'Proposta de ensaio',
  CONTRACT_REVIEW_PDF: 'Contrato',
  PORTFOLIO_CONTRACT_REVIEW_PDF: 'Contrato',
  CONTRACT_APPROVED_PDF: 'Contrato aprovado',
  PORTFOLIO_CONTRACT_APPROVED_PDF: 'Contrato aprovado',
  CONTRACT_SIGNED_PDF: 'Contrato assinado',
  CONTRACT_SIGNED_UPLOAD_PENDING: 'Contrato assinado',
  CONTRACT_CLIENT_SIGNED_PARTIAL_PDF: 'Contrato assinado pela cliente/modelo',
  CONTRACT_WITNESS_SIGNED_PARTIAL_PDF: 'Contrato assinado pela testemunha',
  CONTRACT_STUDIO_SIGNED_PDF: 'Contrato assinado pela Mayra',
  GALLERY_SELECTION_PDF: 'Seleção de fotos',
  APPOINTMENT_TENTATIVE_CONFIRMATION_PDF: 'Pré-reserva de data',
  APPOINTMENT_CONFIRMED_PDF: 'Confirmação de data',
  GALLERY_FINAL_DOWNLOAD: 'Galeria final',
  GALLERY_FINAL_ZIP: 'Galeria final',
  PAYMENT_RECEIPT: 'Recibo',
};

const sanitizeDocumentPersonName = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const firstDocumentName = (...values: unknown[]) => {
  for (const value of values) {
    const text = sanitizeDocumentPersonName(value);
    if (text) return text.slice(0, 90);
  }
  return '';
};

export const getDocumentHumanType = (document: any) => documentKindLabels[String(document?.kind || '')] || humanValue(document?.kind, 'Documento');

export const getDocumentPersonName = (document: any) => {
  const metadata = document?.metadata && typeof document.metadata === 'object' ? document.metadata : {};
  return firstDocumentName(
    document?.client?.fullName,
    document?.client?.name,
    document?.contract?.client?.fullName,
    document?.contract?.client?.name,
    document?.contract?.quote?.client?.fullName,
    document?.contract?.quote?.client?.name,
    document?.quote?.client?.fullName,
    document?.quote?.client?.name,
    document?.gallery?.client?.fullName,
    document?.gallery?.client?.name,
    document?.lead?.name,
    document?.contract?.lead?.name,
    document?.contract?.quote?.lead?.name,
    document?.quote?.lead?.name,
    document?.gallery?.lead?.name,
    document?.payment?.contract?.client?.name,
    document?.payment?.contract?.quote?.client?.name,
    document?.payment?.order?.gallery?.client?.name,
    metadata.clientName,
    metadata.modelName,
    metadata.subjectName,
    typeof document?.title === 'string' && document.title.includes('—') ? document.title.split('—').pop() : null,
  ) || 'Cliente';
};

export const getDocumentDisplayName = (document: any) => `${getDocumentHumanType(document)} — ${getDocumentPersonName(document)}`;

const documentDownloadExtension = (document: any) =>
  String(document?.mimeType || '').toLowerCase().includes('json') || String(document?.kind || '').toUpperCase().endsWith('_JSON') ? 'json' : 'pdf';

export const getDocumentDownloadFileName = (document: any) => `${slugify(`${getDocumentHumanType(document)} ${getDocumentPersonName(document)}`)}.${documentDownloadExtension(document)}`;

export const buildContractFormResponseSnapshot = (contract: any, response: any) => {
  const quote = contract?.quote ?? {};
  const lead = quote?.lead ?? contract?.lead ?? {};
  const client = quote?.client ?? contract?.client ?? {};
  const personalData = response?.personalData ?? {};
  const contactData = response?.contactData ?? {};
  const service = response?.serviceConfirmation ?? {};
  const payment = response?.paymentData ?? {};
  const imageUse = response?.imageUseConsent ?? {};
  const minors = response?.minorData ?? {};
  const witness = response?.witnessData ?? {};
  const mayraWitness = resolveMayraWitness(response);
  const acceptanceLog = response?.acceptanceLog ?? null;

  return {
    type: 'contract_form_response',
    version: '1.0',
    submittedAt: response?.submittedAt ?? null,
    status: response?.status ?? null,
    client: {
      name: personalData.fullName || client.name || lead.name || null,
      email: contactData.email || client.email || lead.email || null,
      whatsapp: contactData.phone || client.phone || lead.phone || null,
      alternatePhone: contactData.alternatePhone || null,
      instagram: contactData.instagram || null,
    },
    legalData: {
      cpf: personalData.cpf || null,
      rg: personalData.rg || null,
      birthDate: personalData.birthDate || null,
      nationality: personalData.nationality || null,
      civilStatus: personalData.civilStatus || null,
      profession: personalData.profession || null,
    },
    address: {
      cep: response?.addressData?.zipCode || null,
      street: response?.addressData?.street || null,
      number: response?.addressData?.number || null,
      complement: response?.addressData?.complement || null,
      neighborhood: response?.addressData?.neighborhood || null,
      city: response?.addressData?.city || null,
      state: response?.addressData?.state || null,
    },
    service: {
      packageId: service.selectedPackageId || null,
      packageName: service.packageName || null,
      serviceType: service.serviceType || null,
      photosIncluded: service.photosIncluded || null,
      originalAmount: service.originalValue || payment.originalValue || null,
      discountPercent: service.discountPercent || payment.discountPercent || null,
      discountAmount: service.discountValue || payment.discountValue || null,
      totalAmount: service.approvedValue || payment.totalValue || null,
      reservationAmount: service.reservationValue || payment.reservationValue || null,
      remainingAmount: service.remainingValue || payment.remainingValue || null,
      paymentMethod: service.paymentMethod || payment.method || null,
      desiredDate: service.desiredDate || null,
      desiredPeriod: service.desiredPeriod || null,
      desiredTime: service.desiredTime || null,
      location: service.location || null,
      locationAddress: service.locationAddress || null,
      peopleCount: service.peopleCount || null,
      photographedPeople: service.photographedNames || null,
      objective: service.objective || null,
      observations: service.observations || null,
      extraPhotos: service.extraPhotos || null,
      extraHours: service.extraHours || null,
    },
    payment: {
      method: payment.method || service.paymentMethod || null,
      originalValue: payment.originalValue || service.originalValue || null,
      discountPercent: payment.discountPercent || service.discountPercent || null,
      discountValue: payment.discountValue || service.discountValue || null,
      totalValue: payment.totalValue || service.approvedValue || null,
      reservationValue: payment.reservationValue || service.reservationValue || null,
      reservationDueDate: payment.reservationDueDate || null,
      remainingValue: payment.remainingValue || service.remainingValue || null,
      remainingDueDate: payment.remainingDueDate || null,
      conditions: payment.conditions || null,
    },
    imageUse: {
      allowsImageUse: imageUse.authorization || null,
      allowsInstagramTag: imageUse.instagramTag || null,
      instagramForTag: imageUse.tagInstagram || null,
    },
    minors: {
      hasMinor: minors.hasMinors || null,
      minorName: minors.minorName || null,
      minorBirthDate: minors.minorBirthDate || null,
      minorRg: minors.minorRg || null,
      responsibleName: minors.legalGuardianName || null,
      responsibleCpf: minors.legalGuardianCpf || null,
      responsibleRg: minors.legalGuardianRg || null,
      responsiblePhone: minors.legalGuardianPhone || null,
      responsibleEmail: minors.legalGuardianEmail || null,
      relationship: minors.relationship || null,
      minorImageAuthorization: minors.minorImageAuthorization || null,
      guardianAttendanceAware: minors.guardianAttendanceAware || null,
    },
    witnesses: {
      clientWitness: {
        name: witness.fullName || null,
        email: witness.email || null,
        cpf: witness.cpf || null,
        whatsapp: witness.phone || null,
      },
      mayraWitness: {
        name: mayraWitness.name,
        email: mayraWitness.email,
        cpf: mayraWitness.cpf,
        whatsapp: mayraWitness.whatsapp,
      },
    },
    acceptances: {
      budget: response?.budgetConsent ?? {},
      agendaAndDelivery: response?.agendaDeliveryConsent ?? {},
      final: response?.finalConsent ?? {},
      legacy: response?.consentData ?? {},
      acceptedTexts: Array.isArray(acceptanceLog?.items) ? acceptanceLog.items.map((item: any) => item.text).filter(Boolean) : [],
    },
    privacyAndEvidence: {
      acceptedAt: acceptanceLog?.acceptedAt ?? response?.submittedAt ?? null,
      clientName: acceptanceLog?.clientName || personalData.fullName || null,
      clientEmail: acceptanceLog?.clientEmail || contactData.email || null,
      ipAddress: acceptanceLog?.ip || null,
      userAgent: acceptanceLog?.userAgent || null,
      acceptanceVersion: acceptanceLog?.version || null,
    },
    links: {
      leadId: contract?.leadId ?? quote?.leadId ?? null,
      clientId: contract?.clientId ?? quote?.clientId ?? null,
      quoteId: contract?.quoteId ?? quote?.id ?? null,
      contractId: contract?.id ?? null,
      accessToken: contract?.accessToken ?? null,
      formToken: contract?.accessToken ?? null,
    },
    packageSnapshot: response?.packageSnapshot ?? service.packageSnapshot ?? null,
    clientNotes: response?.clientNotes ?? null,
    originalResponse: response ?? null,
  };
};

export const saveContractFormResponseDocument = async (prisma: PrismaLike, contract: any, response: any) => {
  if (!contract?.id || !response) {
    throw Object.assign(new Error('Resposta do Formulário 2 indisponível para salvar.'), { statusCode: 409 });
  }
  const snapshot = buildContractFormResponseSnapshot(contract, response);
  const clientName = snapshot.client?.name || contract.client?.name || contract.quote?.client?.name || contract.lead?.name || contract.quote?.lead?.name || 'Cliente';
  const stored = await storeJson('CONTRACT_FORM_RESPONSE_JSON', `respostas-formulario-2-${clientName}`, snapshot);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'CONTRACT_FORM_RESPONSE_JSON',
      status: 'GENERATED',
      title: `Respostas Formulário 2 — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/json',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      contractId: contract.id,
      quoteId: contract.quoteId ?? contract.quote?.id ?? null,
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      metadata: compactObject({
        type: 'contract_form_response',
        version: snapshot.version,
        submittedAt: snapshot.submittedAt,
        responseStatus: snapshot.status,
        hasAcceptanceEvidence: Boolean(snapshot.privacyAndEvidence.acceptedAt),
      }),
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'CONTRACT_FORM_RESPONSE_SAVED',
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: {
      documentId: document.id,
      contractId: contract.id,
      quoteId: contract.quoteId ?? contract.quote?.id ?? null,
      kind: document.kind,
    },
  });

  return { document, snapshot };
};

export const generateContractFormResponsePdf = async (prisma: PrismaLike, contract: any, response: any) => {
  if (!contract?.id || !response) {
    throw Object.assign(new Error('Resposta do Formulário 2 indisponível para gerar PDF.'), { statusCode: 409 });
  }
  const snapshot = buildContractFormResponseSnapshot(contract, response);
  const html = buildContractFormResponsePdfHtml(snapshot, contract);
  const pdf = await renderPrivateHtmlToPdf(html);
  const clientName = snapshot.client?.name || contract.client?.name || contract.quote?.client?.name || contract.lead?.name || contract.quote?.lead?.name || 'Cliente';
  const stored = await storePdf('CONTRACT_FORM_RESPONSE_PDF', `respostas-formulario-2-${clientName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'CONTRACT_FORM_RESPONSE_PDF',
      status: 'GENERATED',
      title: `Respostas Formulário 2 — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      contractId: contract.id,
      quoteId: contract.quoteId ?? contract.quote?.id ?? null,
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      metadata: compactObject({
        type: 'contract_form_response_pdf',
        version: snapshot.version,
        submittedAt: snapshot.submittedAt,
        responseStatus: snapshot.status,
        source: 'formulario_2',
      }),
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'CONTRACT_FORM_RESPONSE_PDF_GENERATED',
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: {
      documentId: document.id,
      contractId: contract.id,
      quoteId: contract.quoteId ?? contract.quote?.id ?? null,
      kind: document.kind,
    },
  });

  return { document, snapshot };
};

export const publicDocument = (document: any) => ({
  id: document.id,
  kind: document.kind,
  kindLabel: getDocumentHumanType(document),
  status: document.status,
  title: getDocumentDisplayName(document),
  originalTitle: document.title,
  fileName: getDocumentDownloadFileName(document),
  originalFileName: document.fileName,
  mimeType: document.mimeType,
  sizeBytes: document.sizeBytes,
  quoteId: document.quoteId,
  contractId: document.contractId,
  clientId: document.clientId,
  leadId: document.leadId,
  galleryId: document.galleryId,
  paymentId: document.paymentId,
  metadata: document.metadata ?? null,
  createdAt: document.createdAt,
  updatedAt: document.updatedAt,
  downloadable: Boolean(document.storagePath),
});

export const CONTRACT_PDF_PRIORITY = [
  'CONTRACT_SIGNED_PDF',
  'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF',
  'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF',
  'CONTRACT_CLIENT_SIGNED_PENDING',
  'CONTRACT_SIGNED_UPLOAD_PENDING',
  'CONTRACT_STUDIO_SIGNED_PDF',
  'CONTRACT_MAYRA_SIGNED_PDF',
  'PORTFOLIO_CONTRACT_APPROVED_PDF',
  'CONTRACT_APPROVED_PDF',
  'PORTFOLIO_CONTRACT_REVIEW_PDF',
  'CONTRACT_REVIEW_PDF',
];

const contractPdfPriorityRank = new Map(CONTRACT_PDF_PRIORITY.map((kind, index) => [kind, index]));

export const findPreferredContractPdf = async (prisma: PrismaLike, contractId: number, include: any = undefined) => {
  const documents = await prisma.documentRecord.findMany({
    where: {
      contractId: Number(contractId),
      kind: { in: CONTRACT_PDF_PRIORITY },
      status: { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] },
      storagePath: { not: null },
    } as any,
    ...(include ? { include } : {}),
    orderBy: { createdAt: 'desc' },
  } as any);

  return documents.sort((a: any, b: any) => {
    const rankA = contractPdfPriorityRank.get(String(a.kind)) ?? CONTRACT_PDF_PRIORITY.length;
    const rankB = contractPdfPriorityRank.get(String(b.kind)) ?? CONTRACT_PDF_PRIORITY.length;
    if (rankA !== rankB) return rankA - rankB;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  })[0] ?? null;
};

const latestLocalContractDocument = (prisma: PrismaLike, contractId: number, kinds: string[]) =>
  prisma.documentRecord.findFirst({
    where: {
      contractId,
      kind: { in: kinds },
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);

const quoteInclude = {
  lead: true,
  client: true,
  items: true,
  contract: true,
} as any;

export const generateQuotePdf = async (prisma: PrismaLike, quoteId: number) => {
  const quote = await prisma.quote.findUnique({ where: { id: quoteId }, include: quoteInclude } as any);
  if (!quote) throw Object.assign(new Error('Orçamento não encontrado.'), { statusCode: 404 });

  const clientName = quote.client?.name || quote.lead?.name || 'Cliente';
  const proposal = await createEditorialQuoteProposalPdf(prisma, quote);
  const pdf = proposal.buffer;
  const stored = await storePdf('QUOTE_PDF', `proposta-de-ensaio-${clientName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'QUOTE_PDF',
      status: 'GENERATED',
      title: `Proposta de ensaio — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      quoteId: quote.id,
      leadId: quote.leadId ?? null,
      clientId: quote.clientId ?? null,
      metadata: {
        quoteStatus: quote.status,
        totalCents: quote.totalCents,
        currency: quote.currency,
        template: proposal.template,
        imageSources: proposal.imageSources,
        warnings: proposal.warnings,
      },
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'DOCUMENT_GENERATED',
    leadId: quote.leadId ?? null,
    clientId: quote.clientId ?? null,
    data: { documentId: document.id, kind: document.kind, quoteId: quote.id, template: proposal.template, warnings: proposal.warnings },
  });

  return document;
};

const contractInclude = {
  quote: { include: { lead: true, client: true, items: true } },
  client: true,
  lead: true,
} as any;

export const generateContractApprovedPdf = async (prisma: PrismaLike, contractId: number) => {
  const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });
  if (contract.status === 'CANCELLED') {
    throw Object.assign(new Error('Contrato cancelado não gera PDF oficial.'), { statusCode: 409 });
  }
  if (contract.status === 'SIGNED' || contract.status === 'LOCKED' || contract.signedAt) {
    const signed = await latestLocalContractDocument(prisma, contractId, ['CONTRACT_SIGNED_PDF']);
    if (signed) return signed;
    throw Object.assign(new Error('Contrato assinado não deve ser regenerado. Baixe o PDF assinado quando ele estiver salvo localmente.'), { statusCode: 409 });
  }

  const quote = contract.quote;
  const clientName = contract.client?.name || contract.lead?.name || quote?.client?.name || quote?.lead?.name || missing;
  const isReview = contract.status === 'DRAFT';
  const portfolioSession = isPortfolioSessionContract(contract);
  const kind = portfolioSession
    ? isReview ? 'PORTFOLIO_CONTRACT_REVIEW_PDF' : 'PORTFOLIO_CONTRACT_APPROVED_PDF'
    : isReview ? 'CONTRACT_REVIEW_PDF' : 'CONTRACT_APPROVED_PDF';
  const documentStatus = isReview ? 'REVIEW' : 'APPROVED';
  const documentTitle = portfolioSession
    ? `${isReview ? 'Contrato de Ensaio de Portfólio' : 'Contrato de Ensaio de Portfólio aprovado'} — ${clientName}`
    : `${isReview ? 'Contrato' : 'Contrato aprovado'} — ${clientName}`;
  const documentNotice = isReview ? 'Documento para revisão — ainda não assinado' : 'Documento aprovado para assinatura — ainda não assinado';
  let html = '';
  let templateSnapshot: any = null;
  if (portfolioSession) {
    const missingFields = missingPortfolioContractFields(contract);
    if (missingFields.length) {
      throw Object.assign(
        new Error(`Não foi possível gerar o contrato: faltam dados da modelo/testemunha/etc. (${missingFields.join(', ')}).`),
        { statusCode: 409, missingFields },
      );
    }
    const rendered = await renderTemplateForContract(prisma, CONTRACT_TEMPLATE_PORTFOLIO, quote, contract);
    html = rendered.html;
    templateSnapshot = rendered.templateSnapshot;
    await prisma.contract.update({
      where: { id: contract.id },
      data: { contentHtml: html } as any,
    } as any);
  } else {
    html = ensureMayraWitnessInContractHtml(asText(contract.contentHtml, ''), contract);
  }
  assertOfficialContractHtml(html, portfolioSession);

  const pdf = await renderContractHtmlToPdf(html, isReview ? 'review' : 'approved_for_signature');
  const stored = await storePdf(
    kind,
    portfolioSession
      ? `${isReview ? 'contrato-ensaio-portfolio' : 'contrato-ensaio-portfolio-aprovado'}-${clientName}`
      : `${isReview ? 'contrato' : 'contrato-aprovado'}-${clientName}`,
    pdf,
  );
  const document = await prisma.documentRecord.create({
    data: {
      kind,
      status: documentStatus,
      title: documentTitle,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      contractId: contract.id,
      quoteId: contract.quoteId,
      leadId: contract.leadId ?? quote?.leadId ?? null,
      clientId: contract.clientId ?? quote?.clientId ?? null,
      metadata: {
        contractStatus: contract.status,
        pdfStage: isReview ? 'review' : 'approved_for_signature',
        notice: documentNotice,
        quoteTotalCents: quote?.totalCents ?? null,
        currency: quote?.currency ?? 'BRL',
        ...(portfolioSession ? { contractType: 'PORTFOLIO_SESSION_CONTRACT', templateSnapshot } : {}),
      },
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'DOCUMENT_GENERATED',
    leadId: contract.leadId ?? quote?.leadId ?? null,
    clientId: contract.clientId ?? quote?.clientId ?? null,
    data: { documentId: document.id, kind: document.kind, contractId: contract.id, quoteId: contract.quoteId },
  });

  return document;
};

export const registerSignedContractDocument = async (
  prisma: PrismaLike,
  contractId: number,
  input: { provider?: string | null; providerDocumentId?: string | null; signedPdfPath?: string | null },
) => {
  const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });

  const externalReference = asText(input.signedPdfPath, '');
  const existing = await prisma.documentRecord.findFirst({
    where: { contractId, kind: 'CONTRACT_SIGNED_PDF', metadata: { path: ['providerDocumentId'], equals: input.providerDocumentId ?? '' } } as any,
  });
  if (existing) return existing;

  const document = await prisma.documentRecord.create({
    data: {
      kind: 'CONTRACT_SIGNED_PDF',
      status: 'SIGNED',
      title: `Contrato assinado — ${contract.client?.name || contract.lead?.name || contract.quote?.client?.name || contract.quote?.lead?.name || 'Cliente'}`,
      fileName: `${slugify(`contrato-assinado-${contract.client?.name || contract.lead?.name || contract.quote?.client?.name || contract.quote?.lead?.name || 'cliente'}`)}.pdf`,
      storagePath: null,
      sizeBytes: 0,
      contractId: contract.id,
      quoteId: contract.quoteId,
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      metadata: {
        provider: input.provider || 'signature-provider',
        providerDocumentId: input.providerDocumentId || null,
        externalReferenceRegistered: Boolean(externalReference),
        externalReferenceSuffix: externalReference ? externalReference.slice(-8) : null,
        requiresProviderDownload: true,
      },
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'SIGNED_DOCUMENT_REGISTERED',
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: { documentId: document.id, contractId, provider: input.provider || 'signature-provider' },
  });

  return document;
};

export const storeSignedContractPdf = async (
  prisma: PrismaLike,
  contractId: number,
  input: { provider?: string | null; providerDocumentId?: string | null; pdf: Buffer; sourceUrl?: string | null },
) => {
  const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });

  const existing = await prisma.documentRecord.findFirst({
    where: { contractId, kind: 'CONTRACT_SIGNED_PDF', metadata: { path: ['providerDocumentId'], equals: input.providerDocumentId ?? '' } } as any,
  });

  const clientName = contract.client?.name || contract.lead?.name || contract.quote?.client?.name || contract.quote?.lead?.name || 'Cliente';
  const stored = await storePdf('CONTRACT_SIGNED_PDF', `contrato-assinado-${clientName}`, input.pdf);
  const metadata = {
    provider: input.provider || 'signature-provider',
    providerDocumentId: input.providerDocumentId || null,
    externalReferenceRegistered: Boolean(input.sourceUrl),
    externalReferenceSuffix: input.sourceUrl ? input.sourceUrl.slice(-8) : null,
    downloadedFromProvider: true,
  };

  const document = existing
    ? await prisma.documentRecord.update({
        where: { id: existing.id },
        data: {
          status: 'SIGNED',
          fileName: stored.fileName,
          storagePath: stored.relativePath,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          metadata,
        } as any,
      })
    : await prisma.documentRecord.create({
        data: {
          kind: 'CONTRACT_SIGNED_PDF',
          status: 'SIGNED',
          title: `Contrato assinado — ${clientName}`,
          fileName: stored.fileName,
          storagePath: stored.relativePath,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          contractId: contract.id,
          quoteId: contract.quoteId,
          leadId: contract.leadId ?? contract.quote?.leadId ?? null,
          clientId: contract.clientId ?? contract.quote?.clientId ?? null,
          metadata,
        } as any,
      });

  await recordActivityEvent(prisma, {
    type: 'SIGNED_PDF_SAVED',
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: { documentId: document.id, contractId, provider: input.provider || 'signature-provider', providerDocumentId: input.providerDocumentId || null },
  });

  return document;
};

const storeManualContractPdfUpload = async (
  prisma: PrismaLike,
  contractId: number,
  input: {
    pdf: Buffer;
    originalName?: string | null;
    uploadedBy?: string | null;
    ip?: string | null;
    kind: string;
    status: string;
    title: string;
    fileBaseName: string;
    source: string;
    eventType: string;
    signerRole?: string | null;
    baseDocumentId?: number | null;
    previousDocumentId?: number | null;
    chainStatus?: string | null;
    completedWithRole?: string | null;
  },
) => {
  const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });

  const clientName = contract.client?.name || contract.lead?.name || contract.quote?.client?.name || contract.quote?.lead?.name || 'Cliente';
  const stored = await storePdf(input.kind, `${input.fileBaseName}-${clientName}`, input.pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: input.kind,
      status: input.status,
      title: `${input.title} — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      contractId: contract.id,
      quoteId: contract.quoteId,
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      metadata: compactObject({
        source: input.source,
        provider: 'govbr-manual',
        originalName: input.originalName ? slugify(input.originalName).slice(0, 120) : null,
        uploadedBy: input.uploadedBy || 'client-portal',
        uploadedAt: new Date().toISOString(),
        signerRole: input.signerRole ?? null,
        role: input.signerRole ?? null,
        baseDocumentId: input.baseDocumentId ?? null,
        previousDocumentId: input.previousDocumentId ?? null,
        chainStatus: input.chainStatus ?? input.status,
        completedWithRole: input.completedWithRole ?? null,
        ipSuffix: input.ip ? input.ip.slice(-8) : null,
      }),
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: input.eventType,
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: {
      documentId: document.id,
      contractId,
      quoteId: document.quoteId ?? null,
      status: document.status,
      source: input.source,
      signerRole: input.signerRole ?? null,
      baseDocumentId: input.baseDocumentId ?? null,
      previousDocumentId: input.previousDocumentId ?? null,
    },
  });

  return document;
};

export const storeStudioSignedContractUpload = (
  prisma: PrismaLike,
  contractId: number,
  input: { pdf: Buffer; originalName?: string | null; uploadedBy?: string | null; ip?: string | null },
) =>
  storeManualContractPdfUpload(prisma, contractId, {
    ...input,
    kind: 'CONTRACT_STUDIO_SIGNED_PDF',
    status: 'STUDIO_SIGNED',
    title: 'Contrato assinado pela Mayra',
    fileBaseName: 'contrato-assinado-pela-mayra',
    source: 'manual-govbr-studio-upload',
    eventType: 'CONTRACT_STUDIO_SIGNED_UPLOAD_SUBMITTED',
    uploadedBy: input.uploadedBy || 'admin',
  });

export const storeManualSignedContractUpload = (
  prisma: PrismaLike,
  contractId: number,
  input: { pdf: Buffer; originalName?: string | null; uploadedBy?: string | null; ip?: string | null; baseDocumentId?: number | null; previousDocumentId?: number | null },
) =>
  storeManualContractPdfUpload(prisma, contractId, {
    ...input,
    kind: 'CONTRACT_SIGNED_PDF',
    status: 'FULLY_SIGNED_PENDING_ADMIN_REVIEW',
    title: 'Contrato assinado',
    fileBaseName: 'contrato-assinado',
    source: 'manual-govbr-client-final-upload',
    eventType: 'CONTRACT_SIGNED_UPLOAD_SUBMITTED',
    uploadedBy: input.uploadedBy || 'client-portal',
    signerRole: 'client',
    chainStatus: 'FULLY_SIGNED_PENDING_ADMIN_REVIEW',
  });

export const storeSequentialManualContractUpload = (
  prisma: PrismaLike,
  contractId: number,
  input: {
    pdf: Buffer;
    originalName?: string | null;
    uploadedBy?: string | null;
    ip?: string | null;
    signerRole: 'client' | 'witness';
    finalUpload: boolean;
    baseDocumentId?: number | null;
    previousDocumentId?: number | null;
  },
) => {
  const clientRole = input.signerRole === 'client';
  const finalUpload = Boolean(input.finalUpload);
  return storeManualContractPdfUpload(prisma, contractId, {
    ...input,
    kind: finalUpload
      ? 'CONTRACT_SIGNED_PDF'
      : clientRole
        ? 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF'
        : 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF',
    status: finalUpload
      ? 'FULLY_SIGNED_PENDING_ADMIN_REVIEW'
      : clientRole
        ? 'CLIENT_SIGNED_PENDING_WITNESS'
        : 'WITNESS_SIGNED_PENDING_CLIENT',
    title: finalUpload
      ? 'Contrato completo assinado'
      : clientRole
        ? 'Contrato assinado pela cliente/modelo'
        : 'Contrato assinado pela testemunha',
    fileBaseName: finalUpload
      ? 'contrato-completo-assinado'
      : clientRole
        ? 'contrato-assinado-pela-cliente-modelo'
        : 'contrato-assinado-pela-testemunha',
    source: finalUpload
      ? 'manual-govbr-sequential-final-upload'
      : clientRole
        ? 'manual-govbr-client-partial-upload'
        : 'manual-govbr-witness-partial-upload',
    eventType: finalUpload
      ? 'CONTRACT_FULLY_SIGNED_UPLOAD_SUBMITTED'
      : clientRole
        ? 'CONTRACT_CLIENT_SIGNED_PARTIAL_UPLOAD_SUBMITTED'
        : 'CONTRACT_WITNESS_SIGNED_PARTIAL_UPLOAD_SUBMITTED',
    uploadedBy: input.uploadedBy || 'client-portal',
    signerRole: input.signerRole,
    chainStatus: finalUpload
      ? 'FULLY_SIGNED_PENDING_ADMIN_REVIEW'
      : clientRole
        ? 'CLIENT_SIGNED_PENDING_WITNESS'
        : 'WITNESS_SIGNED_PENDING_CLIENT',
    completedWithRole: finalUpload ? input.signerRole : null,
  });
};

const latestLocalDocument = (prisma: PrismaLike, where: Record<string, any>) =>
  prisma.documentRecord.findFirst({
    where: { ...where, status: { notIn: ['INVALID', 'DEPRECATED'] }, storagePath: { not: null } } as any,
    orderBy: { createdAt: 'desc' },
  } as any);

const documentFileExists = async (document: any) => {
  const fullPath = resolveDocumentPath(document?.storagePath);
  if (!fullPath) return false;
  try {
    const stats = await fs.stat(fullPath);
    return stats.isFile() && stats.size > 0;
  } catch {
    return false;
  }
};

const form1ResponseFromLead = (lead: any) => {
  const data = lead?.data && typeof lead.data === 'object' ? lead.data : {};
  return data;
};

const buildForm1ResponsePdfHtml = (lead: any) => {
  const data = form1ResponseFromLead(lead);
  const contractor = data.contractor ?? {};
  const service = data.service ?? {};
  const budget = data.budget ?? {};
  const consent = data.consent ?? {};
  const accepted = Array.isArray(consent.items) ? consent.items.map((item: any) => humanValue(item?.text ?? item, '')).filter(Boolean) : [];
  const clientName = humanValue(contractor.fullName || lead?.name);
  const body = `
  ${sectionHtml('Contato', [
    ['Nome', contractor.fullName || lead?.name],
    ['E-mail', contractor.email || lead?.email],
    ['WhatsApp', contractor.phone || lead?.phone],
    ['Instagram', contractor.instagram],
  ])}
  ${sectionHtml('Briefing do ensaio', [
    ['Tipo de ensaio', service.serviceType],
    ['Objetivo', service.objective],
    ['Como quer se enxergar', service.selfImage],
    ['Expectativa', service.expectation],
    ['Preferências/estilo', service.style || service.settingPreference],
    ['Referências', service.references || service.creativeReferences],
    ['Quantidade de fotos', service.photoQuantity || service.peopleCount],
    ['Data/período desejado', service.desiredDate],
    ['Local desejado', service.location],
    ['Companhia', service.company],
    ['Investimento informado', service.investment || budget.investment || budget.paymentPreference],
    ['Observações', service.observations || service.extras],
  ])}
  ${sectionHtml('Recomendação automática', [
    ['Pacote sugerido', data.recommendedPackageName],
    ['Preço sugerido', data.recommendedPrice == null ? null : `R$ ${data.recommendedPrice}`],
    ['Motivo', data.recommendedReason],
    ['Confiança', data.recommendedConfidence == null ? null : `${Math.round(Number(data.recommendedConfidence || 0) * 100)}%`],
  ])}
  <section>
    <h2>Aceites</h2>
    ${accepted.length ? `<ul>${accepted.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="empty">Não informado</p>'}
  </section>
  <section class="technical">
    <h2>Registro técnico mínimo</h2>
    ${infoRows([
      ['Data/hora do envio', formatDateTime(consent.acceptedAt || lead?.createdAt)],
      ['IP', consent.ip],
      ['User-agent', consent.userAgent],
      ['Origem', data.formName || 'Formulário 1'],
      ['Lead interno', lead?.id],
    ])}
  </section>
`;

  return adminPdfLayout({
    title: 'Registro do Formulário de Consulta',
    documentLabel: 'Formulário 1',
    subjectName: clientName,
    generatedAt: consent.acceptedAt || lead?.createdAt,
    status: 'Consulta recebida',
    reference: `Lead #${humanValue(lead?.id)}`,
    cards: [
      ['Tipo de ensaio', service.serviceType],
      ['Objetivo', service.objective],
      ['Pacote sugerido', data.recommendedPackageName],
      ['Preço sugerido', data.recommendedPrice == null ? null : `R$ ${data.recommendedPrice}`],
      ['Data desejada', service.desiredDate],
      ['Local', service.location],
      ['Investimento', service.investment || budget.investment || budget.paymentPreference],
      ['Confiança', data.recommendedConfidence == null ? null : `${Math.round(Number(data.recommendedConfidence || 0) * 100)}%`],
    ],
    body,
  });
};

export const generateForm1ResponsePdf = async (prisma: PrismaLike, leadInput: any) => {
  const leadId = Number(leadInput?.id || leadInput);
  if (!Number.isFinite(leadId)) throw Object.assign(new Error('Lead inválido para PDF do Formulário 1.'), { statusCode: 400 });
  const lead = leadInput?.data ? leadInput : await prisma.lead.findUnique({ where: { id: leadId }, include: { client: true } } as any);
  if (!lead?.id) throw Object.assign(new Error('Lead não encontrado.'), { statusCode: 404 });
  const html = buildForm1ResponsePdfHtml(lead);
  const pdf = await renderPrivateHtmlToPdf(html);
  const clientName = lead.client?.name || lead.name || 'Cliente';
  const stored = await storePdf('FORM1_RESPONSE_PDF', `respostas-formulario-1-${clientName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'FORM1_RESPONSE_PDF',
      status: 'GENERATED',
      title: `Respostas Formulário 1 — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      leadId: lead.id,
      clientId: lead.clientId ?? null,
      metadata: compactObject({ type: 'form1_response_pdf', source: 'formulario_1_site', submittedAt: lead.data?.consent?.acceptedAt ?? lead.createdAt }),
    } as any,
  });
  await recordActivityEvent(prisma, {
    type: 'FORM1_RESPONSE_PDF_GENERATED',
    leadId: lead.id,
    clientId: lead.clientId ?? null,
    data: { documentId: document.id, kind: document.kind, leadId: lead.id },
  });
  return document;
};

export const ensureForm1ResponsePdf = async (prisma: PrismaLike, leadInput: any) => {
  const leadId = Number(leadInput?.id || leadInput);
  if (!Number.isFinite(leadId)) throw Object.assign(new Error('Lead inválido para PDF do Formulário 1.'), { statusCode: 400 });
  const existing = await latestLocalDocument(prisma, { leadId, kind: 'FORM1_RESPONSE_PDF' });
  return existing && await documentFileExists(existing) ? existing : generateForm1ResponsePdf(prisma, leadInput);
};

export const ensureContractFormResponsePdf = async (prisma: PrismaLike, contractInput: any) => {
  const contractId = Number(contractInput?.id || contractInput);
  if (!Number.isFinite(contractId)) throw Object.assign(new Error('Contrato inválido para PDF do Formulário 2.'), { statusCode: 400 });

  const existing = await latestLocalDocument(prisma, { contractId, kind: 'CONTRACT_FORM_RESPONSE_PDF' });
  if (existing && await documentFileExists(existing)) return existing;

  const contract = contractInput?.quote
    ? contractInput
    : await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  const response = contractFormResponseFromContract(contract);
  return (await generateContractFormResponsePdf(prisma, contract, response)).document;
};

const portfolioSessionFormResponseFromContract = (contract: any) => {
  const leadData = contract?.quote?.lead?.data ?? contract?.lead?.data ?? {};
  return leadData?.portfolioSessionFormResponse ?? {};
};

const portfolioSectionHtml = (title: string, rows: Array<[string, any]>, emptyText = 'Não informado') =>
  sectionHtml(title, rows, emptyText);

const acceptedPortfolioTexts = (response: any) => {
  const items = Array.isArray(response?.acceptanceLog?.items) ? response.acceptanceLog.items : [];
  return items.map((item: any) => humanValue(item?.text ?? item, '')).filter(Boolean);
};

const buildPortfolioSessionFormResponsePdfHtml = (response: any, contract: any) => {
  const personal = response?.personalData ?? {};
  const contact = response?.contactData ?? {};
  const address = response?.addressData ?? {};
  const service = response?.serviceData ?? {};
  const witness = response?.witnessData ?? {};
  const acceptedTexts = acceptedPortfolioTexts(response);
  const technical = response?.acceptanceLog ?? {};
  const modelName = humanValue(personal.fullName || contract?.client?.name || contract?.quote?.client?.name || contract?.lead?.name || contract?.quote?.lead?.name);
  const yesNo = (value: any) => value === true ? 'Sim' : value === false ? 'Não' : humanValue(value);

  const body = `
  ${portfolioSectionHtml('Dados pessoais', [
    ['Nome completo', personal.fullName],
    ['CPF', personal.cpf],
    ['RG', personal.rg],
    ['Data de nascimento', personal.birthDate],
    ['Nacionalidade', personal.nationality],
    ['Estado civil', personal.maritalStatus],
    ['Profissão', personal.profession],
  ])}
  ${portfolioSectionHtml('Contato', [
    ['E-mail', contact.email],
    ['WhatsApp', contact.whatsapp || contact.phone],
    ['Instagram', contact.instagram],
  ])}
  ${portfolioSectionHtml('Endereço', [
    ['CEP', address.zipCode],
    ['Rua', address.street],
    ['Número', address.number],
    ['Complemento', address.complement],
    ['Bairro', address.neighborhood],
    ['Cidade', address.city],
    ['Estado', address.state],
    ['Endereço completo', address.fullAddress],
  ])}
  ${portfolioSectionHtml('Dados do ensaio', [
    ['Tipo de ensaio', service.serviceType],
    ['Disponibilidade de data', service.desiredDate || service.availability],
    ['Horário desejado', service.desiredTime],
    ['Local combinado', service.location || service.local],
    ['Observações', service.observations],
  ])}
  ${portfolioSectionHtml('Autorização de uso de imagem', [
    ['Autorizou uso de imagem', yesNo(response?.consents?.imageUseAuthorization)],
    ['Ciente de que é Ensaio de Portfólio', yesNo(response?.consents?.portfolioSessionAware)],
    ['Ciente de que não há cachê', yesNo(response?.consents?.noCacheAware)],
  ])}
  ${portfolioSectionHtml('Fotos inclusas e fotos extras', [
    ['Fotos inclusas', response?.includedPhotosCount],
    ['Valor padrão da foto extra', response?.extraPhotoPriceCents == null ? null : formatMoney(Number(response.extraPhotoPriceCents || 0), 'BRL')],
    ['Observação promocional', service.promotionNote],
  ])}
  ${portfolioSectionHtml('Testemunha da modelo', [
    ['Nome completo', witness.fullName || witness.name],
    ['CPF', witness.cpf],
    ['E-mail', witness.email],
    ['WhatsApp', witness.whatsapp || witness.phone],
  ])}
  <section>
    <h2>Aceites obrigatórios</h2>
    ${acceptedTexts.length ? `<ul>${acceptedTexts.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="empty">Não informado</p>'}
  </section>
  <section class="technical">
    <h2>Registro técnico mínimo</h2>
    ${infoRows([
      ['Data/hora do envio', formatDateTime(response?.submittedAt || technical.acceptedAt)],
      ['IP', technical.ip],
      ['User-agent', technical.userAgent],
      ['Origem', 'Formulário 3 - Ensaio de Portfólio'],
      ['Contrato interno', contract?.id],
      ['Quote interna', contract?.quoteId],
    ])}
  </section>
`;

  return adminPdfLayout({
    title: 'Registro do Ensaio de Portfólio',
    documentLabel: 'Formulário 3',
    subjectName: modelName,
    generatedAt: response?.submittedAt || technical.acceptedAt,
    status: 'Aguardando revisão',
    reference: `Contrato #${humanValue(contract?.id)} · Quote #${humanValue(contract?.quoteId)}`,
    cards: [
      ['Tipo de ensaio', service.serviceType],
      ['Data/disponibilidade', service.desiredDate || service.availability],
      ['Horário', service.desiredTime],
      ['Local', service.location || service.local],
      ['Fotos inclusas', response?.includedPhotosCount],
      ['Foto extra', response?.extraPhotoPriceCents == null ? null : formatMoney(Number(response.extraPhotoPriceCents || 0), 'BRL')],
      ['Uso de imagem', yesNo(response?.consents?.imageUseAuthorization)],
      ['Testemunha', witness.fullName || witness.name],
    ],
    body,
  });
};

export const generatePortfolioSessionFormResponsePdf = async (prisma: PrismaLike, contractInput: any) => {
  const contractId = Number(contractInput?.id || contractInput);
  if (!Number.isFinite(contractId)) throw Object.assign(new Error('Contrato inválido para PDF do Formulário 3.'), { statusCode: 400 });
  const contract = contractInput?.quote
    ? contractInput
    : await prisma.contract.findUnique({ where: { id: contractId }, include: contractInclude } as any);
  if (!contract?.id) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });
  const response = portfolioSessionFormResponseFromContract(contract);
  if (!response?.submittedAt) {
    throw Object.assign(new Error('Respostas do Formulário 3 indisponíveis para gerar PDF.'), { statusCode: 409 });
  }

  const html = buildPortfolioSessionFormResponsePdfHtml(response, contract);
  const pdf = await renderPrivateHtmlToPdf(html);
  const modelName = response?.personalData?.fullName || contract.client?.name || contract.quote?.client?.name || contract.lead?.name || contract.quote?.lead?.name || 'Cliente';
  const stored = await storePdf('PORTFOLIO_FORM_RESPONSE_PDF', `respostas-ensaio-de-portfolio-${modelName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'PORTFOLIO_FORM_RESPONSE_PDF',
      status: 'GENERATED',
      title: `Respostas Ensaio de Portfólio — ${modelName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      contractId: contract.id,
      quoteId: contract.quoteId ?? contract.quote?.id ?? null,
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      metadata: compactObject({
        type: 'portfolio_form_response_pdf',
        source: 'formulario_3_portfolio',
        submittedAt: response.submittedAt,
        contractType: response.contractType ?? 'PORTFOLIO_SESSION_CONTRACT',
      }),
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'PORTFOLIO_FORM_RESPONSE_PDF_GENERATED',
    leadId: document.leadId ?? null,
    clientId: document.clientId ?? null,
    data: {
      documentId: document.id,
      contractId: contract.id,
      quoteId: contract.quoteId ?? null,
      kind: document.kind,
    },
  });

  return document;
};

export const ensurePortfolioSessionFormResponsePdf = async (prisma: PrismaLike, contractInput: any) => {
  const contractId = Number(contractInput?.id || contractInput);
  if (!Number.isFinite(contractId)) throw Object.assign(new Error('Contrato inválido para PDF do Formulário 3.'), { statusCode: 400 });
  const existing = await latestLocalDocument(prisma, { contractId, kind: 'PORTFOLIO_FORM_RESPONSE_PDF' });
  return existing && await documentFileExists(existing) ? existing : generatePortfolioSessionFormResponsePdf(prisma, contractInput);
};

export const ensureQuotePdf = async (prisma: PrismaLike, quoteId: number) => {
  if (!Number.isFinite(Number(quoteId))) throw Object.assign(new Error('Orçamento inválido para PDF.'), { statusCode: 400 });
  const existing = await latestLocalDocument(prisma, { quoteId: Number(quoteId), kind: 'QUOTE_PDF' });
  return existing && await documentFileExists(existing) ? existing : generateQuotePdf(prisma, Number(quoteId));
};

export const ensureContractPdf = async (prisma: PrismaLike, contractId: number, options: { preferReview?: boolean; requireApproved?: boolean } = {}) => {
  if (!Number.isFinite(Number(contractId))) throw Object.assign(new Error('Contrato inválido para PDF.'), { statusCode: 400 });
  const kinds = options.requireApproved
    ? ['CONTRACT_SIGNED_PDF', 'CONTRACT_SIGNED_UPLOAD_PENDING', 'CONTRACT_STUDIO_SIGNED_PDF', 'CONTRACT_MAYRA_SIGNED_PDF', 'PORTFOLIO_CONTRACT_APPROVED_PDF', 'CONTRACT_APPROVED_PDF']
    : options.preferReview
      ? ['PORTFOLIO_CONTRACT_REVIEW_PDF', 'CONTRACT_REVIEW_PDF', 'PORTFOLIO_CONTRACT_APPROVED_PDF', 'CONTRACT_APPROVED_PDF', 'CONTRACT_SIGNED_PDF']
      : CONTRACT_PDF_PRIORITY;
  for (const kind of kinds) {
    const existing = await latestLocalDocument(prisma, { contractId: Number(contractId), kind });
    if (existing && await documentFileExists(existing)) return existing;
  }
  return generateContractApprovedPdf(prisma, Number(contractId));
};

export const latestClientSignedUploadPdf = (prisma: PrismaLike, contractId: number) =>
  prisma.documentRecord.findFirst({
    where: {
      contractId: Number(contractId),
      OR: [
        { kind: 'CONTRACT_SIGNED_PDF', status: 'FULLY_SIGNED_PENDING_ADMIN_REVIEW' },
        { kind: 'CONTRACT_SIGNED_UPLOAD_PENDING', status: 'PENDING_ADMIN_VALIDATION' },
      ],
      storagePath: { not: null },
    } as any,
    orderBy: { createdAt: 'desc' },
  } as any);

const cleanFileText = (value: unknown, maxLength = 180) => (typeof value === 'string' ? value.trim().slice(0, maxLength) : '');

const safeDownloadName = (value: unknown, fallback: string) => {
  const raw = cleanFileText(value) || fallback;
  return path
    .basename(raw)
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
};

const gallerySelectionPdfOrderVersion = 3;

const galleryLatestSelectionOrder = (gallery: any) => {
  const orders = Array.isArray(gallery?.orders) ? gallery.orders : [];
  return orders.find((order: any) => (order.items ?? []).some((item: any) => item.photoId)) ?? null;
};

const galleryPhotoFileName = (photo: any, index = 0) => {
  const fallbackExt = path.extname(String(photo?.url || '')) || '.jpg';
  const fallback = photo?.id ? `Foto #${photo.id}${fallbackExt}` : `Foto #${String(index + 1).padStart(3, '0')}${fallbackExt}`;
  return safeDownloadName(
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

const firstSortText = (...values: unknown[]) => {
  for (const value of values) {
    const text = cleanFileText(value, 180);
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
    firstSortText(left?.reference, left?.referenceNumber, left?.number),
    firstSortText(right?.reference, right?.referenceNumber, right?.number),
  );
  if (referenceOrder) return referenceOrder;

  const nameOrder = naturalCompare(galleryPhotoFileName(left), galleryPhotoFileName(right));
  if (nameOrder) return nameOrder;

  return compareOptionalNumber(firstFiniteNumber(left?.id), firstFiniteNumber(right?.id));
};

const compareSelectionItemsForDisplay = (left: any, right: any) => {
  const photoOrder = compareGalleryPhotosForSelection(left?.photo, right?.photo);
  if (photoOrder) return photoOrder;
  return compareOptionalNumber(firstFiniteNumber(left?.photoId), firstFiniteNumber(right?.photoId));
};

const privatePhotoPath = (photo: any) => {
  const filePath = path.resolve(privateUploadsRoot, String(photo?.url || ''));
  if (!filePath.startsWith(`${privateUploadsRoot}${path.sep}`)) return null;
  return filePath;
};

const galleryThumbnailDataUri = async (photo: any) => {
  const filePath = privatePhotoPath(photo);
  if (!filePath || !fsSync.existsSync(filePath)) return null;
  try {
    await fs.access(filePath);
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

const galleryStatusLabelForPdf = (status: string) => {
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

const buildGallerySelectionPdfHtml = (input: {
  gallery: any;
  order: any;
  rows: Array<{ index: number; fileName: string; thumbnail: string | null; isExtra: boolean; unitPriceCents: number }>;
  selectionPhotosCount: number;
  extrasCount: number;
  totalExtrasCents: number;
  paymentStatus: string;
  submittedAt: unknown;
}) => {
  const { gallery, order, rows, selectionPhotosCount, extrasCount, totalExtrasCents, paymentStatus, submittedAt } = input;
  const currency = order.currency || 'BRL';
  const cards = rows
    .map((row) => {
      const thumb = row.thumbnail
        ? `<img src="${row.thumbnail}" alt="${escapeHtml(row.fileName)}" />`
        : '<div class="placeholder">Preview indisponível</div>';
      return `<article class="photo-card"><div class="thumb">${thumb}</div><div class="photo-meta"><p class="name">${escapeHtml(row.index)}. ${escapeHtml(row.fileName)}</p><p class="${row.isExtra ? 'badge extra' : 'badge'}">${row.isExtra ? `Extra · ${escapeHtml(formatMoney(row.unitPriceCents, currency))}` : 'Inclusa'}</p></div></article>`;
    })
    .join('');

  const body = `
    <section>
      <h2>Fotos selecionadas</h2>
      <div class="photo-grid">${cards}</div>
    </section>`;

  return adminPdfLayout({
    title: 'Seleção de Fotos Recebida',
    documentLabel: 'Galeria de seleção',
    subjectName: gallery.client?.name || 'Cliente',
    generatedAt: submittedAt,
    status: galleryStatusLabelForPdf(gallery.status),
    reference: `Galeria #${humanValue(gallery.id)} · Pedido #${humanValue(order.id)}`,
    cards: [
      ['Fotos enviadas', selectionPhotosCount],
      ['Fotos inclusas', gallery.includedPhotosCount ?? 0],
      ['Selecionadas', rows.length],
      ['Extras', extrasCount],
      ['Valor por extra', formatMoney(gallery.extraPhotoPriceCents ?? 0, currency)],
      ['Total extras', extrasCount ? formatMoney(totalExtrasCents, currency) : 'Não aplicável'],
      ['Pagamento extras', extrasCount ? paymentStatus : 'Não aplicável'],
      ['Galeria', gallery.title],
    ],
    body,
    extraCss: `
      .photo-grid { display: grid; grid-template-columns: 1fr; gap: 9px; }
      .photo-card {
        display: grid;
        grid-template-columns: 104px minmax(0, 1fr);
        min-height: 82px;
        overflow: hidden;
        border: 1px solid rgba(255,255,255,.10);
        border-radius: 14px;
        background: #151515;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .thumb {
        height: 82px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #0a0a0a;
      }
      .thumb img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
      .placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: rgba(255,255,255,.48);
        font-size: 8px;
        font-weight: 900;
        letter-spacing: .12em;
        text-transform: uppercase;
      }
      .photo-meta { padding: 12px; min-height: 82px; }
      .name { margin: 0; color: #fff9fb; font-size: 11px; font-weight: 800; line-height: 1.3; overflow-wrap: anywhere; }
      .badge {
        display: inline-block;
        margin-top: 8px;
        border-radius: 999px;
        border: 1px solid rgba(243,191,208,.38);
        color: #f3bfd0;
        padding: 4px 8px;
        font-size: 7px;
        font-weight: 900;
        letter-spacing: .12em;
        text-transform: uppercase;
      }
      .badge.extra { border-color: rgba(179, 126, 85, .55); color: #d9a778; }
    `,
  });
};

const paymentStatusLabelForSelectionPdf = (status?: string | null) => {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'PAID') return 'Pago';
  if (normalized === 'FAILED') return 'Falhou';
  if (normalized === 'CANCELLED' || normalized === 'CANCELED') return 'Cancelado';
  if (normalized === 'PENDING') return 'Pendente';
  return status || 'Pendente';
};

export const generateGallerySelectionPdf = async (prisma: PrismaLike, galleryId: number, orderId?: number | null) => {
  const gallery = await prisma.clientGallery.findUnique({
    where: { id: Number(galleryId) },
    include: {
      client: true,
      contract: { select: { id: true, quoteId: true } },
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
  if (!gallery) throw Object.assign(new Error('Galeria não encontrada.'), { statusCode: 404 });

  const order = orderId
    ? (gallery.orders ?? []).find((item: any) => Number(item.id) === Number(orderId))
    : galleryLatestSelectionOrder(gallery);
  const selectedItems = (order?.items ?? [])
    .filter((item: any) => item.photoId && item.photo);
  if (!order || !selectedItems.length) {
    throw Object.assign(new Error('A seleção ainda não foi enviada pela cliente.'), { statusCode: 409 });
  }

  const displayItems = decorateSelectedGalleryPhotosForDisplay(selectedItems, gallery);
  const rows = await Promise.all(
    displayItems.map(async (display: any) => ({
      index: display.index,
      fileName: galleryPhotoFileName(display.item.photo, display.index - 1),
      thumbnail: await galleryThumbnailDataUri(display.item.photo),
      isExtra: display.isExtra,
      unitPriceCents: display.unitPriceCents,
    })),
  );
  const extrasCount = rows.filter((row) => row.isExtra).length;
  const extraSubtotalCents = rows.reduce((sum, row) => sum + (row.isExtra ? row.unitPriceCents : 0), 0);
  const totalExtrasCents = Math.max(0, Number(order.totalCents || 0)) || extraSubtotalCents;
  const payment = (order.payments ?? [])[0] ?? null;
  const selectionPhotosCount = (gallery.photos ?? []).filter((photo: any) => String(photo.kind || 'SELECTION').toUpperCase() !== 'FINAL').length;
  const submittedAt = order.submittedAt || gallery.selectionSubmittedAt || order.createdAt;
  const html = buildGallerySelectionPdfHtml({
    gallery,
    order,
    rows,
    selectionPhotosCount,
    extrasCount,
    totalExtrasCents,
    paymentStatus: paymentStatusLabelForSelectionPdf(payment?.status),
    submittedAt,
  });
  const pdf = await renderPrivateHtmlToPdf(html);
  const clientName = gallery.client?.name || gallery.lead?.name || 'Cliente';
  const stored = await storePdf('GALLERY_SELECTION_PDF', `selecao-de-fotos-${clientName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind: 'GALLERY_SELECTION_PDF',
      status: 'GENERATED',
      title: `Seleção de fotos — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      galleryId: gallery.id,
      contractId: gallery.contractId ?? null,
      quoteId: gallery.contract?.quoteId ?? null,
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId ?? null,
      metadata: compactObject({
        type: 'gallery_selection_pdf',
        orderId: order.id,
        selectedCount: rows.length,
        extrasCount,
        totalExtrasCents,
        missingPreviewCount: rows.filter((row) => !row.thumbnail).length,
        selectionOrderVersion: gallerySelectionPdfOrderVersion,
        selectionSort: 'gallery-selection-pdf-v3-natural-filename',
      }),
    } as any,
  });

  await recordActivityEvent(prisma, {
    type: 'GALLERY_SELECTION_PDF_GENERATED',
    leadId: gallery.leadId ?? null,
    clientId: gallery.clientId ?? null,
    data: {
      documentId: document.id,
      galleryId: gallery.id,
      orderId: order.id,
      kind: document.kind,
      selectedCount: rows.length,
      missingPreviewCount: rows.filter((row) => !row.thumbnail).length,
    },
  });

  return document;
};

export const ensureGallerySelectionPdf = async (prisma: PrismaLike, galleryId: number, orderId?: number | null) => {
  const where: Record<string, any> = { galleryId: Number(galleryId), kind: 'GALLERY_SELECTION_PDF' };
  if (orderId) where.metadata = { path: ['orderId'], equals: Number(orderId) };
  const existing = await latestLocalDocument(prisma, where);
  const existingOrderVersion = Number((existing?.metadata as any)?.selectionOrderVersion || 0);
  return existing && existingOrderVersion >= gallerySelectionPdfOrderVersion && await documentFileExists(existing) ? existing : generateGallerySelectionPdf(prisma, Number(galleryId), orderId);
};

const appointmentInclude = {
  lead: true,
  client: true,
} as any;

const appointmentDateParts = (appointment: any) => {
  const start = appointment?.startAt ? new Date(appointment.startAt) : null;
  const end = appointment?.endAt ? new Date(appointment.endAt) : null;
  return {
    date: start && !Number.isNaN(start.getTime()) ? start.toLocaleDateString('pt-BR') : missing,
    time: start && !Number.isNaN(start.getTime())
      ? `${start.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${end && !Number.isNaN(end.getTime()) ? ` - ${end.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`
      : missing,
  };
};

const latestContractForAppointment = async (prisma: PrismaLike, appointment: any) => {
  const OR = [];
  if (typeof appointment?.leadId === 'number') OR.push({ leadId: appointment.leadId });
  if (typeof appointment?.clientId === 'number') OR.push({ clientId: appointment.clientId });
  if (!OR.length) return null;
  return prisma.contract.findFirst({
    where: { OR, status: { not: 'CANCELLED' } } as any,
    include: { quote: { include: { lead: true, client: true, items: true } }, payments: true },
    orderBy: { updatedAt: 'desc' },
  } as any);
};

const buildAppointmentPdfHtml = (appointment: any, contract: any, confirmed: boolean) => {
  const { date, time } = appointmentDateParts(appointment);
  const clientName = appointment?.client?.name || appointment?.lead?.name || contract?.quote?.client?.name || contract?.quote?.lead?.name || 'Cliente';
  const service = contract?.quote?.selectedPackageSnapshot?.name || contract?.quote?.selectedPackageSnapshot?.packageName || contract?.quote?.items?.[0]?.name || appointment?.title || 'Ensaio';
  const portfolio = contract ? isPortfolioSessionContract(contract) : false;
  const chosenAt = formatDateTime(appointment?.createdAt || appointment?.updatedAt || new Date());
  const statusText = confirmed ? 'Confirmado' : 'Pré-reservada';
  const body = `
  ${sectionHtml('Dados da data', [
    ['Cliente', clientName],
    ['Serviço/contrato', contract?.id ? `${service} · contrato #${contract.id}` : service],
    ['Data', date],
    ['Horário', time],
    ['Local', appointment?.location],
    ['Status', statusText],
    [confirmed ? 'Confirmada em' : 'Escolhida em', chosenAt],
  ])}
  <section>
    <h2>Condições importantes</h2>
    <p>${confirmed
      ? 'Esta data foi confirmada no sistema Mayra Balboni após o cumprimento das condições aplicáveis ao contrato.'
      : 'Esta data foi pré-reservada no sistema. A confirmação definitiva dependerá do cumprimento das condições do contrato.'}</p>
    <p>${confirmed
      ? portfolio
        ? 'Contrato assinado e validado. Pagamento contratual não aplicável.'
        : 'Contrato assinado e pagamento confirmado.'
      : portfolio
        ? 'A confirmação definitiva depende da validação do contrato assinado. Pagamento contratual não se aplica.'
        : 'A confirmação definitiva depende de contrato assinado e pagamento confirmado.'}</p>
    ${confirmed ? '<p>Orientações para o dia: chegar com antecedência, acompanhar mensagens da Mayra e avisar qualquer imprevisto pelo contato oficial.</p>' : ''}
    <p class="note">Contato da Mayra: ${escapeHtml(adminPdfContactEmail())}</p>
  </section>
`;

  return adminPdfLayout({
    title: confirmed ? 'Confirmação de Data' : 'Pré-Reserva de Data',
    documentLabel: confirmed ? 'Confirmação definitiva' : 'Pré-reserva',
    subjectName: clientName,
    generatedAt: new Date(),
    status: confirmed ? 'Confirmado' : 'Pré-reserva',
    reference: contract?.id ? `Contrato #${contract.id}` : null,
    cards: [
      ['Data', date],
      ['Horário', time],
      ['Local', appointment?.location],
      ['Cliente', clientName],
      ['Serviço', service],
      ['Status', confirmed ? 'Confirmado' : 'Pré-reserva'],
      ['Fluxo', portfolio ? 'Ensaio de Portfólio' : 'Contrato normal'],
    ],
    body,
  });
};

export const generateAppointmentPdf = async (prisma: PrismaLike, appointmentInput: any, kind: 'APPOINTMENT_TENTATIVE_CONFIRMATION_PDF' | 'APPOINTMENT_CONFIRMED_PDF') => {
  const appointmentId = Number(appointmentInput?.id || appointmentInput);
  if (!Number.isFinite(appointmentId)) throw Object.assign(new Error('Agendamento inválido para PDF.'), { statusCode: 400 });
  const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude } as any) ?? appointmentInput;
  if (!appointment?.id) throw Object.assign(new Error('Agendamento não encontrado.'), { statusCode: 404 });
  const contract = await latestContractForAppointment(prisma, appointment);
  const confirmed = kind === 'APPOINTMENT_CONFIRMED_PDF';
  const pdf = await renderPrivateHtmlToPdf(buildAppointmentPdfHtml(appointment, contract, confirmed));
  const clientName = appointment.client?.name || appointment.lead?.name || 'Cliente';
  const stored = await storePdf(kind, `${confirmed ? 'confirmacao-de-data' : 'pre-reserva-de-data'}-${clientName}`, pdf);
  const document = await prisma.documentRecord.create({
    data: {
      kind,
      status: 'GENERATED',
      title: `${confirmed ? 'Confirmação de data' : 'Pré-reserva de data'} — ${clientName}`,
      fileName: stored.fileName,
      storagePath: stored.relativePath,
      mimeType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      leadId: appointment.leadId ?? null,
      clientId: appointment.clientId ?? null,
      contractId: contract?.id ?? null,
      quoteId: contract?.quoteId ?? null,
      metadata: compactObject({
        type: confirmed ? 'appointment_confirmed_pdf' : 'appointment_tentative_pdf',
        appointmentId: appointment.id,
        appointmentStatus: appointment.status,
        startAt: appointment.startAt,
        endAt: appointment.endAt,
        generatedForStartAt: new Date(appointment.startAt).toISOString(),
        generatedForEndAt: appointment.endAt ? new Date(appointment.endAt).toISOString() : null,
      }),
    } as any,
  });
  await recordActivityEvent(prisma, {
    type: confirmed ? 'APPOINTMENT_CONFIRMED_PDF_GENERATED' : 'APPOINTMENT_TENTATIVE_PDF_GENERATED',
    leadId: appointment.leadId ?? null,
    clientId: appointment.clientId ?? null,
    data: { documentId: document.id, kind: document.kind, appointmentId: appointment.id, contractId: contract?.id ?? null },
  });
  return document;
};

export const ensureAppointmentPdf = async (prisma: PrismaLike, appointmentInput: any, confirmed: boolean) => {
  const appointmentId = Number(appointmentInput?.id || appointmentInput);
  if (!Number.isFinite(appointmentId)) throw Object.assign(new Error('Agendamento inválido para PDF.'), { statusCode: 400 });
  const kind = confirmed ? 'APPOINTMENT_CONFIRMED_PDF' : 'APPOINTMENT_TENTATIVE_CONFIRMATION_PDF';
  const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude } as any) ?? appointmentInput;
  const expectedStartAt = appointment?.startAt ? new Date(appointment.startAt).toISOString() : null;
  const expectedEndAt = appointment?.endAt ? new Date(appointment.endAt).toISOString() : null;
  const existing = await latestLocalDocument(prisma, { kind, metadata: { path: ['appointmentId'], equals: appointmentId } });
  const metadata = existing?.metadata && typeof existing.metadata === 'object' ? existing.metadata : {};
  const existingMatchesAppointment =
    existing &&
    metadata.generatedForStartAt === expectedStartAt &&
    (metadata.generatedForEndAt ?? null) === expectedEndAt &&
    metadata.appointmentStatus === appointment?.status;
  if (existingMatchesAppointment && await documentFileExists(existing)) return existing;
  if (existing && !confirmed) {
    await prisma.documentRecord.updateMany({
      where: {
        kind,
        status: { notIn: ['INVALID', 'DEPRECATED'] },
        metadata: { path: ['appointmentId'], equals: appointmentId },
      } as any,
      data: { status: 'DEPRECATED' },
    } as any);
  }
  return generateAppointmentPdf(prisma, appointment, kind);
};

export const listDocuments = async (prisma: PrismaLike, filters: Record<string, number | undefined>) => {
  const where: Record<string, number> = {};
  for (const key of ['leadId', 'clientId', 'quoteId', 'contractId', 'galleryId', 'paymentId']) {
    const value = filters[key];
    if (Number.isFinite(value)) where[key] = Number(value);
  }
  return prisma.documentRecord.findMany({ where, include: documentRecordNamingInclude, orderBy: { createdAt: 'desc' }, take: 100 } as any);
};

export const documentsStorageRoot = documentsRoot;
