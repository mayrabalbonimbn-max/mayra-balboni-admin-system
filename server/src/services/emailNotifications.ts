import { isPortfolioSessionContract } from './portfolioSession.js';
import { AutomationRuleKey, isAutomationEnabled, logAutomation } from './automation.js';
import { getEmailConfig, sendTemplateEmail } from './emailService.js';
import { officialContacts } from '../config/officialContacts.js';
import {
  ensureAppointmentPdf,
  ensureContractFormResponsePdf,
  ensureContractPdf,
  ensureForm1ResponsePdf,
  ensureGallerySelectionPdf,
  ensurePortfolioSessionFormResponsePdf,
  ensureQuotePdf,
  latestClientSignedUploadPdf,
} from './documents.js';
import { attachDocumentPdf } from './emailAttachments.js';

type PrismaLike = any;

const CONTRACT_HOST = 'https://contrato.mayrabalboni.com.br';
const GALLERY_HOST = 'https://galeria.mayrabalboni.com.br';
const ADMIN_HOST = process.env.PUBLIC_SITE_URL || process.env.APP_PUBLIC_URL || 'https://mayrabalboni.com.br';

const adminLink = (path: string) => `${ADMIN_HOST}${path.startsWith('/') ? path : `/${path}`}`;
const contractPortalLink = (token?: string | null) => (token ? `${CONTRACT_HOST}/${encodeURIComponent(token)}` : adminLink('/admin/contracts'));
const galleryPortalLink = (token?: string | null, final = false) =>
  token ? `${GALLERY_HOST}${final ? '/entrega' : ''}/${encodeURIComponent(token)}` : adminLink('/admin/client-galleries');

const moneyCents = (value: any) => Number.isFinite(Number(value)) ? Number(value) : null;
const text = (...values: any[]) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || null;
const clientNameFrom = (value: any) => text(value?.client?.name, value?.quote?.client?.name, value?.quote?.lead?.name, value?.lead?.name, value?.name, 'Cliente');
const clientEmailFrom = (value: any) => text(value?.client?.email, value?.quote?.client?.email, value?.quote?.lead?.email, value?.lead?.email, value?.email);
const quoteClientNameFrom = (value: any) => text(value?.client?.name, value?.lead?.name, 'Cliente');

const compactAttachments = (...groups: Array<{ attachments?: any[] } | any[] | null | undefined>) =>
  groups.flatMap((group: any) => Array.isArray(group) ? group : group?.attachments ?? []);

const CONTRACT_REVIEW_DOCUMENT_TYPES = ['CONTRACT_REVIEW_PDF', 'PORTFOLIO_CONTRACT_REVIEW_PDF', 'CONTRACT_APPROVED_PDF', 'PORTFOLIO_CONTRACT_APPROVED_PDF'];
const CONTRACT_ADMIN_DOCUMENT_TYPES = [
  'CONTRACT_APPROVED_PDF',
  'PORTFOLIO_CONTRACT_APPROVED_PDF',
  'CONTRACT_REVIEW_PDF',
  'PORTFOLIO_CONTRACT_REVIEW_PDF',
  'CONTRACT_SIGNED_PDF',
  'CONTRACT_STUDIO_SIGNED_PDF',
];

const documentSummary = (...documents: any[]) => ({
  documentTypes: documents.filter(Boolean).map((document) => document.kind),
  documentIds: documents.filter(Boolean).map((document) => document.id),
  documentType: documents.filter(Boolean)[0]?.kind ?? null,
  documentId: documents.filter(Boolean)[0]?.id ?? null,
});

const fetchContract = (prisma: PrismaLike, id: number) =>
  prisma.contract.findUnique({
    where: { id },
    include: { client: true, lead: true, quote: { include: { client: true, lead: true, items: true } }, payments: true, gallery: true } as any,
  } as any);

const runEmailAutomation = async (
  prisma: PrismaLike,
  key: AutomationRuleKey,
  input: {
    action: () => Promise<any>;
    leadId?: number | null;
    clientId?: number | null;
    message: string;
    skipMessage?: string;
    data?: Record<string, any> | null;
  },
) => {
  const enabled = await isAutomationEnabled(prisma, key);
  if (!enabled) {
    await logAutomation(prisma, {
      key,
      status: 'SKIPPED',
      message: input.skipMessage || 'Automação de e-mail desligada pela admin.',
      leadId: input.leadId,
      clientId: input.clientId,
      data: input.data,
    });
    return { executed: false, skipped: true };
  }

  try {
    const result = await input.action();
    await logAutomation(prisma, {
      key,
      status: result?.reason === 'send_failed' ? 'FAILED' : result?.skipped ? 'SKIPPED' : 'RUN',
      message: result?.reason === 'smtp_not_configured'
        ? 'SMTP não configurado; e-mail não enviado e fluxo principal preservado.'
        : result?.reason === 'duplicate'
          ? 'E-mail duplicado evitado.'
          : result?.reason === 'send_failed'
            ? 'Falha sanitizada ao enviar e-mail.'
            : input.message,
      leadId: input.leadId,
      clientId: input.clientId,
      data: { ...(input.data ?? {}), emailResult: result?.reason || 'sent' },
    });
    return { executed: !result?.skipped, result };
  } catch (error) {
    await logAutomation(prisma, {
      key,
      status: 'FAILED',
      message: error instanceof Error ? error.message : 'Falha ao executar automação de e-mail.',
      leadId: input.leadId,
      clientId: input.clientId,
      data: input.data,
    });
    return { executed: false, error };
  }
};

export const notifyForm1Submitted = async (prisma: PrismaLike, input: { lead: any; payload: any; recommendation?: any }) => {
  const config = getEmailConfig();
  const service = input.payload?.service ?? {};
  const quote = input.recommendation?.quote ?? input.payload?.quote ?? null;
  return runEmailAutomation(prisma, 'EMAIL_ON_FORM1_SUBMITTED', {
    leadId: input.lead?.id ?? null,
    clientId: input.lead?.clientId ?? null,
    message: 'E-mail de Formulário 1 recebido enviado para Mayra.',
    data: { leadId: input.lead?.id ?? null },
    action: async () => {
      const formDocument = await ensureForm1ResponsePdf(prisma, input.lead);
      const formAttachment = await attachDocumentPdf({
        prisma,
        documentId: formDocument.id,
        expectedType: 'FORM1_RESPONSE_PDF',
        relatedClientId: input.lead?.clientId ?? null,
        emailType: 'EMAIL_FORM1_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      let quoteDocument = null;
      let quoteAttachment = { attachments: [] as any[] };
      if (quote?.id) {
        quoteDocument = await ensureQuotePdf(prisma, quote.id);
        quoteAttachment = await attachDocumentPdf({
          prisma,
          documentId: quoteDocument.id,
          expectedType: 'QUOTE_PDF',
          relatedQuoteId: quote.id,
          relatedClientId: input.lead?.clientId ?? null,
          emailType: 'EMAIL_FORM1_RECEIVED_SENT',
          recipient: config.adminEmail,
        });
      }
      const docs = [formDocument, quoteDocument].filter(Boolean);
      return sendTemplateEmail(prisma, 'form1Received', {
        to: config.adminEmail,
        subject: 'Nova consulta recebida pelo site',
        eventType: 'EMAIL_FORM1_RECEIVED_SENT',
        ruleKey: 'EMAIL_ON_FORM1_SUBMITTED',
        leadId: input.lead?.id ?? null,
        clientId: input.lead?.clientId ?? null,
        related: { sourceId: input.lead?.id ?? null, ...documentSummary(...docs) },
        dedupeKey: `form1:${input.lead?.id}`,
        attachments: compactAttachments(formAttachment, quoteAttachment),
        data: {
          clientName: input.lead?.name,
          serviceType: service.serviceType,
          objective: service.objective,
          packageName: input.recommendation?.package?.name,
          quoteWarning: quoteDocument ? null : 'O orçamento ainda não pôde ser gerado automaticamente. Abra no admin para revisar.',
          adminLink: adminLink(`/admin/leads?leadId=${input.lead?.id}`),
        },
      });
    },
  });
};

export const notifyForm2Submitted = async (prisma: PrismaLike, contract: any) => {
  if (!contract?.id) return null;
  const config = getEmailConfig();
  return runEmailAutomation(prisma, 'EMAIL_ON_FORM2_SUBMITTED', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de Formulário 2 recebido enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: async () => {
      const document = await ensureContractFormResponsePdf(prisma, contract);
      const contractDocument = await ensureContractPdf(prisma, contract.id, { preferReview: true });
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: 'CONTRACT_FORM_RESPONSE_PDF',
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_FORM2_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      const contractAttachment = await attachDocumentPdf({
        prisma,
        documentId: contractDocument.id,
        expectedType: CONTRACT_REVIEW_DOCUMENT_TYPES,
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_FORM2_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'form2Received', {
        to: config.adminEmail,
        subject: 'Novo formulário contratual recebido',
        eventType: 'EMAIL_FORM2_RECEIVED_SENT',
        ruleKey: 'EMAIL_ON_FORM2_SUBMITTED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document, contractDocument) },
        dedupeKey: `form2:${contract.id}`,
        attachments: compactAttachments(attachment, contractAttachment),
        data: {
          clientName: clientNameFrom(contract),
          packageName: text(contract.quote?.selectedPackageSnapshot?.name, contract.quote?.items?.[0]?.name),
          totalCents: moneyCents(contract.quote?.totalCents),
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyPortfolioFormSubmitted = async (prisma: PrismaLike, contractInput: any) => {
  const contract = contractInput?.quote ? contractInput : await fetchContract(prisma, Number(contractInput?.id || contractInput));
  if (!contract?.id) return null;
  const config = getEmailConfig();
  const response = contract.quote?.lead?.data?.portfolioSessionFormResponse ?? contract.lead?.data?.portfolioSessionFormResponse ?? {};
  const personal = response.personalData ?? {};
  const contact = response.contactData ?? {};
  const service = response.serviceData ?? {};
  return runEmailAutomation(prisma, 'EMAIL_ON_PORTFOLIO_FORM_SUBMITTED', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de Formulário 3 recebido enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: async () => {
      const document = await ensurePortfolioSessionFormResponsePdf(prisma, contract);
      const contractDocument = await ensureContractPdf(prisma, contract.id, { preferReview: true });
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: 'PORTFOLIO_FORM_RESPONSE_PDF',
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_PORTFOLIO_FORM_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      const contractAttachment = await attachDocumentPdf({
        prisma,
        documentId: contractDocument.id,
        expectedType: CONTRACT_REVIEW_DOCUMENT_TYPES,
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_PORTFOLIO_FORM_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'portfolioFormReceived', {
        to: config.adminEmail,
        subject: 'Nova solicitação de Ensaio de Portfólio',
        eventType: 'EMAIL_PORTFOLIO_FORM_RECEIVED_SENT',
        ruleKey: 'EMAIL_ON_PORTFOLIO_FORM_SUBMITTED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document, contractDocument) },
        dedupeKey: `portfolio-form:${contract.id}`,
        attachments: compactAttachments(attachment, contractAttachment),
        data: {
          clientName: text(personal.fullName, contract.client?.name, contract.quote?.client?.name, contract.lead?.name, contract.quote?.lead?.name),
          clientEmail: text(contact.email, contract.client?.email, contract.quote?.client?.email, contract.lead?.email, contract.quote?.lead?.email),
          clientWhatsapp: text(contact.whatsapp, contact.phone, contract.client?.phone, contract.quote?.client?.phone, contract.lead?.phone, contract.quote?.lead?.phone),
          instagram: contact.instagram,
          serviceType: service.serviceType,
          availability: text(service.desiredDate, service.availability),
          location: text(service.location, service.local),
          includedPhotosCount: response.includedPhotosCount,
          extraPhotoPriceCents: moneyCents(response.extraPhotoPriceCents),
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyPortfolioContractAdmin = async (
  prisma: PrismaLike,
  contractInput: any,
  stage: 'created' | 'approved' = 'created',
) => {
  const contract = contractInput?.quote ? contractInput : await fetchContract(prisma, Number(contractInput?.id || contractInput));
  if (!contract?.id) return null;
  const config = getEmailConfig();
  const ruleKey = stage === 'approved' ? 'EMAIL_ON_PORTFOLIO_CONTRACT_APPROVED' : 'EMAIL_ON_PORTFOLIO_CONTRACT_CREATED';
  return runEmailAutomation(prisma, ruleKey, {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de contrato de Ensaio de Portfólio enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId, stage },
    action: async () => {
      const document = await ensureContractPdf(prisma, contract.id, { preferReview: stage === 'created', requireApproved: stage === 'approved' });
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: CONTRACT_ADMIN_DOCUMENT_TYPES,
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_PORTFOLIO_CONTRACT_ADMIN_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'portfolioContractAdminPdf', {
        to: config.adminEmail,
        subject: 'Contrato de Ensaio de Portfólio gerado',
        eventType: 'EMAIL_PORTFOLIO_CONTRACT_ADMIN_SENT',
        ruleKey,
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document) },
        dedupeKey: `portfolio-contract:${stage}:${contract.id}:${contract.status}`,
        attachments: attachment.attachments,
        data: {
          clientName: clientNameFrom(contract).replace(/^Cliente$/, 'Modelo'),
          contractStatus: contract.status || 'DRAFT',
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyQuoteGenerated = async (prisma: PrismaLike, quoteInput: any) => {
  const quote = quoteInput?.items
    ? quoteInput
    : await prisma.quote.findUnique({ where: { id: Number(quoteInput?.id || quoteInput) }, include: { client: true, lead: true, items: true } } as any);
  if (!quote?.id) return null;
  const config = getEmailConfig();
  return runEmailAutomation(prisma, 'EMAIL_ON_QUOTE_GENERATED', {
    leadId: quote.leadId ?? null,
    clientId: quote.clientId ?? null,
    message: 'E-mail de orçamento gerado enviado para Mayra.',
    data: { quoteId: quote.id },
    action: async () => {
      const document = await ensureQuotePdf(prisma, quote.id);
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: 'QUOTE_PDF',
        relatedQuoteId: quote.id,
        relatedClientId: quote.clientId ?? null,
        emailType: 'EMAIL_QUOTE_GENERATED_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'quoteGenerated', {
        to: config.adminEmail,
        subject: 'Orçamento gerado pelo site',
        eventType: 'EMAIL_QUOTE_GENERATED_SENT',
        ruleKey: 'EMAIL_ON_QUOTE_GENERATED',
        leadId: quote.leadId ?? null,
        clientId: quote.clientId ?? null,
        related: { sourceId: quote.id, ...documentSummary(document) },
        dedupeKey: `quote-generated:${quote.id}`,
        attachments: attachment.attachments,
        data: {
          clientName: quoteClientNameFrom(quote),
          totalCents: moneyCents(quote.totalCents),
          adminLink: adminLink(`/admin/quotes?quoteId=${quote.id}`),
        },
      });
    },
  });
};

export const notifyContractGeneratedForReview = async (prisma: PrismaLike, contract: any) => {
  if (!contract?.id) return null;
  const config = getEmailConfig();
  return runEmailAutomation(prisma, 'EMAIL_ON_CONTRACT_REVIEW_GENERATED', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de contrato gerado para revisão enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: async () => {
      const document = await ensureContractPdf(prisma, contract.id, { preferReview: true });
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: CONTRACT_REVIEW_DOCUMENT_TYPES,
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_CONTRACT_REVIEW_GENERATED_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'contractAdminPdf', {
        to: config.adminEmail,
        subject: 'Contrato gerado para revisão',
        eventType: 'EMAIL_CONTRACT_REVIEW_GENERATED_SENT',
        ruleKey: 'EMAIL_ON_CONTRACT_REVIEW_GENERATED',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document) },
        dedupeKey: `contract-review:${contract.id}`,
        attachments: attachment.attachments,
        data: {
          title: 'Contrato gerado para revisão',
          message: 'Um contrato foi gerado para revisão. O PDF está anexado.',
          clientName: clientNameFrom(contract),
          contractLabel: `Contrato #${contract.id}`,
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyContractApprovedToAdmin = async (prisma: PrismaLike, contract: any) => {
  if (!contract?.id) return null;
  const config = getEmailConfig();
  return runEmailAutomation(prisma, 'EMAIL_ON_CONTRACT_APPROVED_ADMIN', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de contrato aprovado enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: async () => {
      const document = await ensureContractPdf(prisma, contract.id);
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: CONTRACT_ADMIN_DOCUMENT_TYPES,
        relatedContractId: contract.id,
        relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
        relatedQuoteId: contract.quoteId ?? null,
        emailType: 'EMAIL_CONTRACT_APPROVED_ADMIN_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'contractAdminPdf', {
        to: config.adminEmail,
        subject: 'Contrato aprovado',
        eventType: 'EMAIL_CONTRACT_APPROVED_ADMIN_SENT',
        ruleKey: 'EMAIL_ON_CONTRACT_APPROVED_ADMIN',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document) },
        dedupeKey: `contract-approved-admin:${contract.id}:${contract.status}`,
        attachments: attachment.attachments,
        data: {
          title: 'Contrato aprovado',
          message: 'Um contrato foi gerado para revisão. O PDF está anexado.',
          clientName: clientNameFrom(contract),
          contractLabel: `Contrato #${contract.id}`,
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyContractApproved = async (prisma: PrismaLike, contract: any) => {
  if (!contract?.id) return null;
  const email = clientEmailFrom(contract);
  return runEmailAutomation(prisma, 'EMAIL_ON_CONTRACT_APPROVED', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de contrato pronto enviado para cliente.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: () => sendTemplateEmail(prisma, 'contractReady', {
      to: email || '',
      subject: 'Seu contrato está pronto',
      eventType: 'EMAIL_CONTRACT_READY_SENT',
      ruleKey: 'EMAIL_ON_CONTRACT_APPROVED',
      leadId: contract.leadId ?? null,
      clientId: contract.clientId ?? null,
      related: { contractId: contract.id, quoteId: contract.quoteId },
      dedupeKey: `contract-ready:${contract.id}`,
      data: { portalLink: contractPortalLink(contract.accessToken) },
    }),
  });
};

export const notifyStudioSignedUploadSaved = async (prisma: PrismaLike, contract: any, documentInput?: any) => {
  if (!contract?.id) return null;
  const recipient = officialContacts.contractsEmail || getEmailConfig().adminEmail;
  return runEmailAutomation(prisma, 'EMAIL_ON_STUDIO_SIGNED_UPLOAD', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de PDF assinado pela Mayra salvo foi enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId, documentId: documentInput?.id ?? null },
    action: async () => {
      const document = documentInput?.id
        ? documentInput
        : await prisma.documentRecord.findFirst({
            where: {
              contractId: contract.id,
              kind: 'CONTRACT_STUDIO_SIGNED_PDF',
              storagePath: { not: null },
              status: { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] },
            } as any,
            orderBy: { createdAt: 'desc' },
          } as any);
      const attachment = document
        ? await attachDocumentPdf({
            prisma,
            documentId: document.id,
            expectedType: 'CONTRACT_STUDIO_SIGNED_PDF',
            relatedContractId: contract.id,
            relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
            relatedQuoteId: contract.quoteId ?? null,
            emailType: 'EMAIL_STUDIO_SIGNED_UPLOAD_SAVED',
            recipient,
          })
        : { attachments: [], skippedReason: 'document_not_found' };
      const attachmentMessage = attachment.attachments.length
        ? 'O PDF assinado pela Mayra está anexado. O mesmo arquivo já substitui o PDF aprovado no portal da cliente.'
        : attachment.skippedReason === 'too_large'
          ? 'O PDF ficou salvo no sistema, mas é grande para anexo. Use o link protegido do admin para abrir ou baixar.'
          : 'O PDF ficou salvo no sistema. Use o link protegido do admin para abrir ou baixar.';
      return sendTemplateEmail(prisma, 'studioSignedUploadSaved', {
        to: recipient,
        subject: 'Contrato assinado pela Mayra salvo no sistema',
        eventType: 'EMAIL_STUDIO_SIGNED_UPLOAD_SAVED',
        ruleKey: 'EMAIL_ON_STUDIO_SIGNED_UPLOAD',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document) },
        dedupeKey: `studio-signed-upload:${contract.id}:${document?.id ?? 'missing'}`,
        attachments: attachment.attachments,
        data: {
          clientName: clientNameFrom(contract),
          contractLabel: `Contrato #${contract.id}`,
          statusText: 'PDF assinado pela Mayra recebido e salvo',
          attachmentMessage,
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifyClientSignedUploadReceived = async (prisma: PrismaLike, contract: any) => {
  if (!contract?.id) return null;
  const config = getEmailConfig();
  return runEmailAutomation(prisma, 'EMAIL_ON_CLIENT_SIGNED_UPLOAD', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de contrato assinado enviado para validação foi enviado para Mayra.',
    data: { contractId: contract.id, quoteId: contract.quoteId },
    action: async () => {
      const document = await prisma.documentRecord.findFirst({
        where: {
          contractId: contract.id,
          kind: { in: ['CONTRACT_CLIENT_SIGNED_PARTIAL_PDF', 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF', 'CONTRACT_SIGNED_UPLOAD_PENDING', 'CONTRACT_SIGNED_PDF'] },
          storagePath: { not: null },
          status: { notIn: ['INVALID', 'DEPRECATED', 'REJECTED'] },
        } as any,
        orderBy: { createdAt: 'desc' },
      } as any) ?? await latestClientSignedUploadPdf(prisma, contract.id);
      const attachment = document
        ? await attachDocumentPdf({
            prisma,
            documentId: document.id,
            expectedType: ['CONTRACT_CLIENT_SIGNED_PARTIAL_PDF', 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF', 'CONTRACT_SIGNED_UPLOAD_PENDING', 'CONTRACT_SIGNED_PDF'],
            relatedContractId: contract.id,
            relatedClientId: contract.clientId ?? contract.quote?.clientId ?? null,
            relatedQuoteId: contract.quoteId ?? null,
            emailType: 'EMAIL_CONTRACT_SIGNED_UPLOAD_RECEIVED',
            recipient: config.adminEmail,
          })
        : { attachments: [], skippedReason: 'document_not_found' };
      const attachmentMessage = attachment.attachments.length
        ? document?.kind === 'CONTRACT_SIGNED_PDF'
          ? document?.status === 'FULLY_SIGNED_PENDING_ADMIN_REVIEW'
            ? 'O PDF final completo está anexado para conferência. A validação oficial deve ser feita pelo admin.'
            : 'O PDF assinado validado está anexado. O registro completo permanece no admin.'
          : 'O PDF assinado está anexado para uma conferência rápida. A validação oficial deve ser feita pelo admin.'
        : 'Use o link protegido do admin para abrir e validar o PDF assinado.';
      const signerRole = document?.metadata?.signerRole || document?.metadata?.role;
      const isClientPartial = document?.kind === 'CONTRACT_CLIENT_SIGNED_PARTIAL_PDF';
      const isWitnessPartial = document?.kind === 'CONTRACT_WITNESS_SIGNED_PARTIAL_PDF';
      const isFinal = document?.kind === 'CONTRACT_SIGNED_PDF' || document?.status === 'FULLY_SIGNED_PENDING_ADMIN_REVIEW';
      const subject = isFinal
        ? 'Contrato completo enviado para validação'
        : isWitnessPartial || signerRole === 'witness'
          ? 'Testemunha assinou o contrato — aguardando cliente/modelo'
          : isClientPartial || signerRole === 'client'
            ? 'Cliente assinou o contrato — aguardando testemunha'
            : 'Contrato assinado recebido';
      const statusText = isFinal
        ? 'Contrato completo aguardando validação'
        : isWitnessPartial || signerRole === 'witness'
          ? 'Testemunha assinou; aguardando cliente/modelo'
          : isClientPartial || signerRole === 'client'
            ? 'Cliente/modelo assinou; aguardando testemunha'
            : document?.kind === 'CONTRACT_SIGNED_PDF'
              ? 'Validado'
              : 'Aguardando validação';
      return sendTemplateEmail(prisma, 'clientSignedUploadReceived', {
        to: config.adminEmail,
        subject,
        eventType: 'EMAIL_CONTRACT_SIGNED_UPLOAD_RECEIVED',
        ruleKey: 'EMAIL_ON_CLIENT_SIGNED_UPLOAD',
        leadId: contract.leadId ?? null,
        clientId: contract.clientId ?? null,
        related: { sourceId: contract.id, ...documentSummary(document) },
        dedupeKey: `signed-upload:${contract.id}:${document?.id ?? 'missing'}`,
        attachments: attachment.attachments,
        data: {
          clientName: clientNameFrom(contract),
          contractLabel: `Contrato #${contract.id}`,
          statusText,
          attachmentMessage,
          adminLink: adminLink(`/admin/contracts?contractId=${contract.id}`),
        },
      });
    },
  });
};

export const notifySignatureValidated = async (prisma: PrismaLike, contractInput: any) => {
  const contract = contractInput?.quote ? contractInput : await fetchContract(prisma, Number(contractInput?.id || contractInput));
  if (!contract?.id) return null;
  return runEmailAutomation(prisma, 'EMAIL_ON_SIGNATURE_VALIDATED', {
    leadId: contract.leadId ?? null,
    clientId: contract.clientId ?? null,
    message: 'E-mail de assinatura validada enviado para cliente.',
    data: { contractId: contract.id, quoteId: contract.quoteId, isPortfolio: isPortfolioSessionContract(contract) },
    action: () => sendTemplateEmail(prisma, 'signatureValidated', {
      to: clientEmailFrom(contract) || '',
      subject: isPortfolioSessionContract(contract) ? 'Contrato validado' : 'Contrato validado — pagamento liberado',
      eventType: 'EMAIL_SIGNATURE_VALIDATED_SENT',
      ruleKey: 'EMAIL_ON_SIGNATURE_VALIDATED',
      leadId: contract.leadId ?? null,
      clientId: contract.clientId ?? null,
      related: { contractId: contract.id, quoteId: contract.quoteId },
      dedupeKey: `signature-validated:${contract.id}:${contract.validatedAt || contract.signedAt || 'signed'}`,
      data: { portalLink: contractPortalLink(contract.accessToken), isPortfolio: isPortfolioSessionContract(contract) },
    }),
  });
};

export const notifyPaymentConfirmed = async (prisma: PrismaLike, paymentInput: any) => {
  const payment = paymentInput?.contract || paymentInput?.order
    ? paymentInput
    : await prisma.payment.findUnique({
        where: { id: Number(paymentInput?.id || paymentInput) },
        include: {
          contract: { include: { client: true, lead: true, quote: { include: { client: true, lead: true } } } },
          order: { include: { client: true, gallery: true } },
        } as any,
      } as any);
  if (!payment?.id) return null;

  const contract = payment.contract ?? null;
  const gallery = payment.order?.gallery ?? null;
  const to = contract ? clientEmailFrom(contract) : text(payment.order?.client?.email);
  return runEmailAutomation(prisma, 'EMAIL_ON_PAYMENT_CONFIRMED', {
    leadId: contract?.leadId ?? gallery?.leadId ?? null,
    clientId: contract?.clientId ?? gallery?.clientId ?? payment.order?.clientId ?? null,
    message: 'E-mail de pagamento confirmado enviado para cliente.',
    data: { paymentId: payment.id, contractId: contract?.id ?? null, orderId: payment.orderId ?? null },
    action: () => sendTemplateEmail(prisma, 'paymentConfirmed', {
      to: to || '',
      subject: 'Pagamento confirmado',
      eventType: 'EMAIL_PAYMENT_CONFIRMED_SENT',
      ruleKey: 'EMAIL_ON_PAYMENT_CONFIRMED',
      leadId: contract?.leadId ?? gallery?.leadId ?? null,
      clientId: contract?.clientId ?? gallery?.clientId ?? payment.order?.clientId ?? null,
      related: { paymentId: payment.id, contractId: contract?.id ?? null, orderId: payment.orderId ?? null, amountCents: payment.amountCents },
      dedupeKey: `payment-confirmed:${payment.id}:${payment.paidAt || payment.updatedAt || 'paid'}`,
      data: {
        portalLink: contract ? contractPortalLink(contract.accessToken) : galleryPortalLink(gallery?.accessToken),
        appointmentText: contract ? 'Se houver data pré-reservada e os critérios estiverem completos, ela será confirmada no portal.' : 'Pagamento de extras confirmado na galeria.',
      },
    }),
  });
};

export const notifyAppointmentDate = async (prisma: PrismaLike, appointmentInput: any) => {
  const appointmentId = Number(appointmentInput?.id || appointmentInput);
  const appointment = Number.isFinite(appointmentId)
    ? await prisma.appointment.findUnique({ where: { id: appointmentId }, include: { lead: true, client: true } } as any) ?? appointmentInput
    : appointmentInput;
  if (!appointment?.id || ['BLOCKED', 'CANCELLED'].includes(String(appointment.status))) return null;
  const confirmed = appointment.status === 'CONFIRMED';
  const config = getEmailConfig();
  const start = appointment.startAt ? new Date(appointment.startAt) : null;
  const end = appointment.endAt ? new Date(appointment.endAt) : null;
  const clientName = appointment.client?.name || appointment.lead?.name || 'Cliente';
  return runEmailAutomation(prisma, confirmed ? 'EMAIL_ON_APPOINTMENT_CONFIRMED' : 'EMAIL_ON_APPOINTMENT_TENTATIVE', {
    leadId: appointment.leadId ?? null,
    clientId: appointment.clientId ?? null,
    message: confirmed ? 'E-mail de data confirmada enviado para Mayra.' : 'E-mail de data marcada enviado para Mayra.',
    data: { appointmentId: appointment.id, status: appointment.status },
    action: async () => {
      const document = await ensureAppointmentPdf(prisma, appointment, confirmed);
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: confirmed ? 'APPOINTMENT_CONFIRMED_PDF' : 'APPOINTMENT_TENTATIVE_CONFIRMATION_PDF',
        relatedClientId: appointment.clientId ?? null,
        emailType: 'EMAIL_APPOINTMENT_DATE_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'appointmentDateAdmin', {
        to: config.adminEmail,
        subject: confirmed ? `Data confirmada — ${clientName}` : `Data escolhida pela cliente — ${clientName}`,
        eventType: 'EMAIL_APPOINTMENT_DATE_SENT',
        ruleKey: confirmed ? 'EMAIL_ON_APPOINTMENT_CONFIRMED' : 'EMAIL_ON_APPOINTMENT_TENTATIVE',
        leadId: appointment.leadId ?? null,
        clientId: appointment.clientId ?? null,
        related: { sourceId: appointment.id, ...documentSummary(document) },
        dedupeKey: `appointment-date:${appointment.id}:${appointment.status}:${appointment.updatedAt || appointment.startAt}`,
        attachments: attachment.attachments,
        data: {
          title: confirmed ? 'Data confirmada' : 'Data marcada',
          clientName,
          date: start && !Number.isNaN(start.getTime()) ? start.toLocaleDateString('pt-BR') : null,
          time: start && !Number.isNaN(start.getTime())
            ? `${start.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${end && !Number.isNaN(end.getTime()) ? ` - ${end.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`
            : null,
          status: confirmed ? 'Confirmado' : 'Pré-reserva',
          adminLink: adminLink('/admin/agenda'),
        },
      });
    },
  });
};

export const notifyGallerySelectionSubmitted = async (prisma: PrismaLike, galleryInput: any, orderInput: any) => {
  const gallery = galleryInput?.client
    ? galleryInput
    : await prisma.clientGallery.findUnique({ where: { id: Number(galleryInput?.id || galleryInput) }, include: { client: true, contract: true } } as any);
  const order = orderInput?.items
    ? orderInput
    : await prisma.galleryOrder.findUnique({ where: { id: Number(orderInput?.id || orderInput) }, include: { items: true } } as any);
  if (!gallery?.id || !order?.id) return null;
  const config = getEmailConfig();
  const selectedCount = (order.items ?? []).reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);
  const extrasCount = Math.max(0, selectedCount - Number(gallery.includedPhotosCount || 0));
  return runEmailAutomation(prisma, 'EMAIL_ON_GALLERY_SELECTION_SUBMITTED', {
    leadId: gallery.leadId ?? null,
    clientId: gallery.clientId ?? null,
    message: 'E-mail de seleção de fotos recebida enviado para Mayra.',
    data: { galleryId: gallery.id, orderId: order.id, extrasCount },
    action: async () => {
      const document = await ensureGallerySelectionPdf(prisma, gallery.id, order.id);
      const attachment = await attachDocumentPdf({
        prisma,
        documentId: document.id,
        expectedType: 'GALLERY_SELECTION_PDF',
        relatedGalleryId: gallery.id,
        relatedClientId: gallery.clientId ?? null,
        emailType: 'EMAIL_GALLERY_SELECTION_RECEIVED_SENT',
        recipient: config.adminEmail,
      });
      return sendTemplateEmail(prisma, 'gallerySelectionReceived', {
        to: config.adminEmail,
        subject: 'Seleção de fotos recebida',
        eventType: 'EMAIL_GALLERY_SELECTION_RECEIVED_SENT',
        ruleKey: 'EMAIL_ON_GALLERY_SELECTION_SUBMITTED',
        leadId: gallery.leadId ?? null,
        clientId: gallery.clientId ?? null,
        related: { sourceId: gallery.id, ...documentSummary(document) },
        dedupeKey: `gallery-selection:${gallery.id}:${order.id}:${order.submittedAt || order.updatedAt || 'submitted'}`,
        attachments: attachment.attachments,
        data: {
          clientName: gallery.client?.name,
          galleryTitle: gallery.title,
          selectedCount,
          extrasCount,
          totalExtrasCents: order.totalCents,
          adminLink: adminLink(`/admin/client-galleries?galleryId=${gallery.id}`),
        },
      });
    },
  });
};

export const notifyFinalGalleryPublished = async (prisma: PrismaLike, galleryInput: any) => {
  const gallery = galleryInput?.client
    ? galleryInput
    : await prisma.clientGallery.findUnique({ where: { id: Number(galleryInput?.id || galleryInput) }, include: { client: true } } as any);
  if (!gallery?.id) return null;
  return runEmailAutomation(prisma, 'EMAIL_ON_FINAL_GALLERY_PUBLISHED', {
    leadId: gallery.leadId ?? null,
    clientId: gallery.clientId ?? null,
    message: 'E-mail de galeria final publicada enviado para cliente.',
    data: { galleryId: gallery.id },
    action: () => sendTemplateEmail(prisma, 'finalGalleryPublished', {
      to: gallery.client?.email || '',
      subject: 'Sua galeria final está disponível',
      eventType: 'EMAIL_FINAL_GALLERY_PUBLISHED_SENT',
      ruleKey: 'EMAIL_ON_FINAL_GALLERY_PUBLISHED',
      leadId: gallery.leadId ?? null,
      clientId: gallery.clientId ?? null,
      related: { galleryId: gallery.id },
      dedupeKey: `final-gallery:${gallery.id}:${gallery.finalPublishedAt || 'published'}`,
      data: { galleryLink: galleryPortalLink(gallery.accessToken, true) },
    }),
  });
};
