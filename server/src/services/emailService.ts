import fs from 'fs';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { brandConfig, officialContacts } from '../config/officialContacts.js';
import { recordActivityEvent } from './workflow.js';

type PrismaLike = any;

export type EmailEventType =
  | 'EMAIL_FORM1_RECEIVED_SENT'
  | 'EMAIL_FORM2_RECEIVED_SENT'
  | 'EMAIL_PORTFOLIO_FORM_RECEIVED_SENT'
  | 'EMAIL_QUOTE_GENERATED_SENT'
  | 'EMAIL_CONTRACT_REVIEW_GENERATED_SENT'
  | 'EMAIL_CONTRACT_APPROVED_ADMIN_SENT'
  | 'EMAIL_STUDIO_SIGNED_UPLOAD_SAVED'
  | 'EMAIL_PORTFOLIO_CONTRACT_ADMIN_SENT'
  | 'EMAIL_APPOINTMENT_DATE_SENT'
  | 'EMAIL_CONTRACT_READY_SENT'
  | 'EMAIL_CONTRACT_SIGNED_UPLOAD_RECEIVED'
  | 'EMAIL_SIGNATURE_VALIDATED_SENT'
  | 'EMAIL_PAYMENT_CONFIRMED_SENT'
  | 'EMAIL_GALLERY_SELECTION_RECEIVED_SENT'
  | 'EMAIL_FINAL_GALLERY_PUBLISHED_SENT'
  | 'EMAIL_TEST_SENT'
  | 'EMAIL_SEND_FAILED'
  | 'EMAIL_SEND_DISABLED'
  | 'EMAIL_SEND_SKIPPED';

export type EmailTemplateKey =
  | 'form1Received'
  | 'form2Received'
  | 'portfolioFormReceived'
  | 'quoteGenerated'
  | 'contractAdminPdf'
  | 'studioSignedUploadSaved'
  | 'portfolioContractAdminPdf'
  | 'appointmentDateAdmin'
  | 'contractReady'
  | 'clientSignedUploadReceived'
  | 'signatureValidated'
  | 'paymentConfirmed'
  | 'gallerySelectionReceived'
  | 'finalGalleryPublished'
  | 'test';

export type EmailAttachment = {
  filename: string;
  path: string;
  contentType?: string;
};

type SendEmailInput = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | null;
  attachments?: EmailAttachment[];
  eventType: EmailEventType;
  ruleKey?: string | null;
  leadId?: number | null;
  clientId?: number | null;
  related?: Record<string, any> | null;
  dedupeKey?: string | null;
};

const parseBool = (value: string | undefined) => ['true', '1', 'yes', 'sim'].includes(String(value || '').toLowerCase());
const parsePort = (value: string | undefined) => {
  const port = Number(value || '');
  return Number.isFinite(port) && port > 0 ? port : 587;
};

const firstEmail = (...values: Array<string | undefined | null>) =>
  values.find((value) => typeof value === 'string' && value.trim())?.trim() || officialContacts.generalEmail;

const normalizeRecipients = (to: string | string[]) =>
  (Array.isArray(to) ? to : [to])
    .map((value) => String(value || '').trim())
    .filter(Boolean);

const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const maskEmailAddress = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  const [user, domain] = text.split('@');
  if (!user || !domain) return text ? `***${text.slice(-3)}` : null;
  return `${user.slice(0, Math.min(2, user.length))}${'*'.repeat(Math.max(2, user.length - 2))}@${domain}`;
};

const stripHtml = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const formatMoney = (cents: unknown) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Math.max(0, Number(cents || 0)) / 100);

const button = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:6px">${escapeHtml(label)}</a>`;

const row = (label: string, value: unknown) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return `<p style="margin:0 0 8px"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(text)}</p>`;
};

const layout = (title: string, body: string) => `
<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;background:#f7f3f0;font-family:Arial,Helvetica,sans-serif;color:#211b19">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f3f0;padding:24px 12px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fff;border:1px solid #eadfdb;border-radius:10px;overflow:hidden">
          <tr>
            <td style="background:#111;padding:22px 24px;color:#fff">
              <p style="margin:0;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#f4c7d7">Mayra Balboni</p>
              <h1 style="margin:8px 0 0;font-size:24px;line-height:1.2">${escapeHtml(title)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:15px;line-height:1.65">${body}</td>
          </tr>
          <tr>
            <td style="padding:18px 24px;border-top:1px solid #eadfdb;color:#756965;font-size:12px">
              E-mail automático do sistema Mayra Balboni. Contato: ${escapeHtml(brandConfig.emails.contact)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const adminUrl = (path: string) => `${brandConfig.publicUrl}${path.startsWith('/') ? path : `/${path}`}`;

export const getEmailConfig = () => {
  const fromEmail = firstEmail(process.env.SMTP_FROM_EMAIL, officialContacts.generalEmail);
  const adminEmail = firstEmail(process.env.ADMIN_NOTIFICATION_EMAIL, officialContacts.generalEmail);
  return {
    host: process.env.SMTP_HOST?.trim() || '',
    port: parsePort(process.env.SMTP_PORT),
    secure: parseBool(process.env.SMTP_SECURE),
    user: process.env.SMTP_USER?.trim() || '',
    pass: process.env.SMTP_PASS || '',
    fromName: process.env.SMTP_FROM_NAME?.trim() || brandConfig.name,
    fromEmail,
    adminEmail,
    emails: {
      contact: firstEmail(process.env.CONTACT_EMAIL, brandConfig.emails.contact),
      quotes: firstEmail(process.env.QUOTES_EMAIL, brandConfig.emails.quotes),
      contracts: firstEmail(process.env.CONTRACTS_EMAIL, brandConfig.emails.contracts),
      gallery: firstEmail(process.env.GALLERY_EMAIL, brandConfig.emails.gallery),
      support: firstEmail(process.env.SUPPORT_EMAIL, brandConfig.emails.support),
      finance: firstEmail(process.env.FINANCE_EMAIL, brandConfig.emails.finance),
      privacy: firstEmail(process.env.PRIVACY_EMAIL, brandConfig.emails.privacy),
    },
  };
};

export const isEmailConfigured = () => {
  const config = getEmailConfig();
  return Boolean(config.host && config.port && config.user && config.pass && config.fromEmail);
};

export const getEmailStatus = () => {
  const config = getEmailConfig();
  return {
    configured: isEmailConfigured(),
    fromName: config.fromName,
    fromEmail: config.fromEmail,
    adminEmail: config.adminEmail,
    contactEmail: config.emails.contact,
    smtp: {
      hostConfigured: Boolean(config.host),
      portConfigured: Boolean(config.port),
      secure: config.secure,
      userConfigured: Boolean(config.user),
      passConfigured: Boolean(config.pass),
    },
  };
};

export const sanitizeEmailLog = (input: SendEmailInput, status: string, error?: unknown) => {
  const recipients = normalizeRecipients(input.to).map(maskEmailAddress);
  const related = input.related ?? {};
  return {
    emailType: input.eventType,
    recipientMasked: recipients.length === 1 ? recipients[0] : recipients,
    documentType: related.documentType ?? related.kind ?? null,
    documentId: related.documentId ?? null,
    documentTypes: related.documentTypes ?? null,
    documentIds: related.documentIds ?? null,
    sourceId: related.sourceId ?? null,
    status,
    ...(error ? { error: error instanceof Error ? error.message.slice(0, 180) : String(error).slice(0, 180) } : {}),
  };
};

const safeAttachments = (attachments: EmailAttachment[] | undefined) => {
  if (!attachments?.length) return [];
  return attachments
    .map((attachment) => ({
      filename: String(attachment.filename || 'documento.pdf').replace(/[^\w.\-() ]/g, '_'),
      path: attachment.path,
      contentType: attachment.contentType,
    }))
    .filter((attachment) => attachment.path && fs.existsSync(attachment.path));
};

const createTransporter = () => {
  const config = getEmailConfig();
  const options: SMTPTransport.Options = {
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  };
  return nodemailer.createTransport(options);
};

export const sendEmail = async (prisma: PrismaLike, input: SendEmailInput) => {
  const recipients = normalizeRecipients(input.to);
  const validRecipients = recipients.filter(isValidEmail);
  if (!validRecipients.length) {
    await recordActivityEvent(prisma, {
      type: 'EMAIL_SEND_SKIPPED',
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: sanitizeEmailLog(input, 'skipped_invalid_recipient'),
    });
    return { sent: false, skipped: true, reason: 'invalid_recipient' };
  }

  if (input.dedupeKey) {
    const existing = await prisma.activityEvent.findFirst({
      where: {
        type: input.eventType,
        data: { path: ['dedupeKey'], equals: input.dedupeKey },
      } as any,
      select: { id: true },
    } as any);
    if (existing) {
      await recordActivityEvent(prisma, {
        type: 'EMAIL_SEND_SKIPPED',
        leadId: input.leadId ?? null,
        clientId: input.clientId ?? null,
        data: sanitizeEmailLog(input, 'skipped_duplicate'),
      });
      return { sent: false, skipped: true, reason: 'duplicate' };
    }
  }

  if (!isEmailConfigured()) {
    await recordActivityEvent(prisma, {
      type: 'EMAIL_SEND_DISABLED',
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: sanitizeEmailLog(input, 'disabled_smtp_not_configured'),
    });
    return { sent: false, skipped: true, reason: 'smtp_not_configured' };
  }

  try {
    const config = getEmailConfig();
    const transporter = createTransporter();
    await transporter.sendMail({
      from: `"${config.fromName}" <${config.fromEmail}>`,
      to: validRecipients,
      replyTo: input.replyTo || config.fromEmail,
      subject: input.subject,
      html: input.html,
      text: input.text || stripHtml(input.html),
      attachments: safeAttachments(input.attachments),
    });
    await recordActivityEvent(prisma, {
      type: input.eventType,
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: sanitizeEmailLog(input, 'sent'),
    });
    return { sent: true, skipped: false };
  } catch (error) {
    await recordActivityEvent(prisma, {
      type: 'EMAIL_SEND_FAILED',
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: sanitizeEmailLog(input, 'failed', error),
    });
    return { sent: false, skipped: false, reason: 'send_failed' };
  }
};

export const renderTemplate = (key: EmailTemplateKey, data: Record<string, any>) => {
  if (key === 'form1Received') {
    return layout('Nova consulta recebida pelo site', `
      <p>${escapeHtml(data.quoteWarning || 'Recebi uma nova consulta pelo site. Os PDFs gerados automaticamente estão anexados para conferência.')}</p>
      ${row('Nome', data.clientName)}
      ${row('Tipo de ensaio', data.serviceType)}
      ${row('Objetivo resumido', data.objective)}
      ${row('Pacote sugerido', data.packageName)}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/leads'), 'Abrir no admin')}</p>
    `);
  }
  if (key === 'form2Received') {
    return layout('Novo formulário contratual recebido', `
      <p>Recebi um novo formulário contratual. O PDF das respostas está anexado para conferência.</p>
      ${row('Cliente', data.clientName)}
      ${row('Pacote', data.packageName)}
      ${row('Valor', data.totalCents == null ? null : formatMoney(data.totalCents))}
      ${row('Status', 'Aguardando revisão')}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Abrir contrato no admin')}</p>
    `);
  }
  if (key === 'quoteGenerated') {
    return layout('Orçamento gerado pelo site', `
      <p>Um orçamento foi gerado pelo sistema. O PDF está anexado.</p>
      ${row('Cliente', data.clientName)}
      ${row('Valor', data.totalCents == null ? null : formatMoney(data.totalCents))}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/quotes'), 'Abrir orçamento no admin')}</p>
    `);
  }
  if (key === 'portfolioFormReceived') {
    return layout('Nova solicitação de Ensaio de Portfólio', `
      ${row('Nome da modelo', data.clientName)}
      ${row('E-mail', data.clientEmail)}
      ${row('WhatsApp', data.clientWhatsapp)}
      ${row('Instagram', data.instagram)}
      ${row('Tipo de ensaio', data.serviceType)}
      ${row('Disponibilidade de data', data.availability)}
      ${row('Local combinado', data.location)}
      ${row('Fotos inclusas', data.includedPhotosCount)}
      ${row('Valor padrão da foto extra', data.extraPhotoPriceCents == null ? null : formatMoney(data.extraPhotoPriceCents))}
      ${row('Status', 'Aguardando revisão')}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Abrir no admin')}</p>
    `);
  }
  if (key === 'contractAdminPdf') {
    return layout(data.title || 'Contrato gerado para revisão', `
      <p>${escapeHtml(data.message || 'Um contrato foi gerado para revisão. O PDF está anexado.')}</p>
      ${row('Cliente', data.clientName)}
      ${row('Contrato', data.contractLabel)}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Abrir contrato no admin')}</p>
    `);
  }
  if (key === 'studioSignedUploadSaved') {
    return layout('Contrato assinado pela Mayra salvo no sistema', `
      ${row('Cliente/modelo', data.clientName)}
      ${row('Contrato', data.contractLabel)}
      ${row('Status', data.statusText)}
      <p>${escapeHtml(data.attachmentMessage || 'O PDF está salvo no sistema e disponível pelo link protegido do admin.')}</p>
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Abrir contrato no admin')}</p>
    `);
  }
  if (key === 'portfolioContractAdminPdf') {
    return layout('Contrato de Ensaio de Portfólio gerado', `
      ${row('Nome da modelo', data.clientName)}
      ${row('Status do contrato', data.contractStatus)}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Abrir no admin')}</p>
    `);
  }
  if (key === 'appointmentDateAdmin') {
    return layout(data.title || 'Data marcada', `
      ${row('Cliente', data.clientName)}
      ${row('Data', data.date)}
      ${row('Horário', data.time)}
      ${row('Status', data.status)}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/agenda'), 'Abrir no admin')}</p>
    `);
  }
  if (key === 'contractReady') {
    return layout('Seu contrato está pronto', `
      <p>Seu contrato já está disponível no portal privado. Pelo portal você pode baixar o PDF, assinar pelo gov.br e anexar o arquivo final.</p>
      <p style="margin:20px 0">${button(data.portalLink, 'Abrir portal do contrato')}</p>
      <p>Por segurança, o contrato não vai anexado por padrão.</p>
    `);
  }
  if (key === 'clientSignedUploadReceived') {
    return layout('Contrato assinado enviado para validação', `
      ${row('Cliente', data.clientName)}
      ${row('Contrato', data.contractLabel)}
      ${row('Status', data.statusText)}
      <p>${escapeHtml(data.attachmentMessage || 'Abra o PDF assinado pelo admin para validação segura.')}</p>
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/contracts'), 'Validar no admin')}</p>
    `);
  }
  if (key === 'signatureValidated') {
    return layout(data.isPortfolio ? 'Contrato validado' : 'Contrato validado — pagamento liberado', `
      <p>${data.isPortfolio ? 'Seu contrato foi validado. A data escolhida será confirmada sem etapa de pagamento contratual.' : 'Seu contrato foi validado. A etapa de pagamento está liberada no portal.'}</p>
      <p style="margin:20px 0">${button(data.portalLink, 'Abrir portal')}</p>
    `);
  }
  if (key === 'paymentConfirmed') {
    return layout('Pagamento confirmado', `
      <p>Recebemos a confirmação do pagamento.</p>
      ${data.appointmentText ? `<p>${escapeHtml(data.appointmentText)}</p>` : ''}
      <p style="margin:20px 0">${button(data.portalLink, 'Abrir portal')}</p>
    `);
  }
  if (key === 'gallerySelectionReceived') {
    return layout('Seleção de fotos recebida', `
      <p>A cliente enviou a seleção de fotos. O PDF da seleção está anexado.</p>
      ${row('Cliente', data.clientName)}
      ${row('Galeria', data.galleryTitle)}
      ${row('Selecionadas', data.selectedCount)}
      ${row('Extras', data.extrasCount)}
      ${row('Valor de extras', data.totalExtrasCents == null ? null : formatMoney(data.totalExtrasCents))}
      <p style="margin:20px 0 0">${button(data.adminLink || adminUrl('/admin/client-galleries'), 'Abrir galeria no admin')}</p>
    `);
  }
  if (key === 'finalGalleryPublished') {
    return layout('Sua galeria final está disponível', `
      <p>Sua galeria final foi publicada e já pode ser acessada pelo link privado.</p>
      <p>Você pode fazer download individual das fotos ou baixar o ZIP quando disponível.</p>
      <p style="margin:20px 0">${button(data.galleryLink, 'Abrir galeria final')}</p>
    `);
  }
  return layout('Teste de e-mail — Mayra Balboni', `
    <p>SMTP funcionando para o sistema Mayra Balboni.</p>
    <p>Este teste não usa dados reais de cliente.</p>
  `);
};

export const sendTemplateEmail = async (
  prisma: PrismaLike,
  key: EmailTemplateKey,
  input: Omit<SendEmailInput, 'html'> & { data?: Record<string, any> },
) =>
  sendEmail(prisma, {
    ...input,
    html: renderTemplate(key, input.data ?? {}),
  });

export const sendEmailWithAttachments = sendEmail;

export const sendTestEmail = async (prisma: PrismaLike) => {
  const config = getEmailConfig();
  return sendTemplateEmail(prisma, 'test', {
    to: config.adminEmail,
    subject: 'Teste de e-mail — Mayra Balboni',
    eventType: 'EMAIL_TEST_SENT',
    ruleKey: 'EMAIL_TEST_SENT',
    data: {},
    dedupeKey: `email-test-${Date.now()}`,
  });
};
