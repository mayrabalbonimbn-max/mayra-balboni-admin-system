import { defaultEndFor, hasScheduleConflict } from './scheduling.js';
import { isAutomationEnabled, logAutomation } from './automation.js';
import { isPortfolioSessionContract } from './portfolioSession.js';

type PrismaLike = any;

const terminalContractStatuses = new Set(['CANCELLED']);
const sensitiveExactKeys = new Set([
  'accessToken',
  'accessCode',
  'apiKey',
  'authorization',
  'cpf',
  'rg',
  'document',
  'documentUrl',
  'endereco',
  'externalRef',
  'fileUrl',
  'formUrl',
  'galleryAccessToken',
  'order_nsu',
  'orderNsu',
  'password',
  'paymentId',
  'providerDocumentId',
  'providerSignUrl',
  'recipient',
  'recipients',
  'returnUrl',
  'signedFileUrl',
  'signedPdfPath',
  'signedPdfUrl',
  'signedUrl',
  'to',
  'token',
  'webhookUrl',
]);

const nonSensitiveExactKeys = new Set([
  'dedupeKey',
  'emailType',
  'eventKey',
  'ruleKey',
  'ruleName',
]);

const sensitiveKeyFragments = [
  'accesscode',
  'accesstoken',
  'address',
  'cpf',
  'email',
  'key',
  'password',
  'phone',
  'rg',
  'secret',
  'signedurl',
  'token',
  'url',
  'whatsapp',
];

const privateUrlKeys = new Set([
  'documentUrl',
  'fileUrl',
  'formUrl',
  'providerSignUrl',
  'returnUrl',
  'signedFileUrl',
  'signedPdfPath',
  'signedPdfUrl',
  'signedUrl',
  'webhookUrl',
]);

export const maskedSuffix = (value: unknown, size = 4) => {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  return text ? text.slice(-size) : null;
};

const maskEmail = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  const [user, domain] = text.split('@');
  if (!user || !domain) return maskedSuffix(text);
  const head = user.slice(0, Math.min(2, user.length));
  return `${head}${'*'.repeat(Math.max(2, user.length - head.length))}@${domain}`;
};

const maskDigits = (value: unknown) => {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  const digits = text.replace(/\D/g, '');
  if (!digits) return maskedSuffix(text);
  if (digits.length <= 4) return `***${digits.slice(-2)}`;
  return `${digits.slice(0, 2)}***${digits.slice(-4)}`;
};

const keyKind = (key: string) => {
  if (nonSensitiveExactKeys.has(key)) return null;
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized.endsWith('suffix') || normalized.endsWith('masked')) return null;
  if (normalized.includes('email')) return 'email';
  if (normalized.includes('cpf') || normalized.includes('rg') || normalized.includes('phone') || normalized.includes('whatsapp') || normalized.includes('telefone')) return 'digits';
  if (privateUrlKeys.has(key) || normalized.includes('url') || normalized.includes('path')) return 'private';
  if (sensitiveExactKeys.has(key) || sensitiveKeyFragments.some((fragment) => normalized.includes(fragment))) return 'suffix';
  return null;
};

export const sanitizeActivityEventData = (value: any): any => {
  if (!value || typeof value !== 'object') return value ?? null;
  if (Array.isArray(value)) return value.map(sanitizeActivityEventData);

  const sanitized: Record<string, any> = {};
  for (const [key, raw] of Object.entries(value)) {
    const kind = keyKind(key);
    if (kind) {
      if (kind === 'email') sanitized[`${key}Masked`] = maskEmail(raw);
      else if (kind === 'digits') sanitized[`${key}Masked`] = maskDigits(raw);
      else sanitized[`${key}Suffix`] = maskedSuffix(raw, kind === 'private' ? 8 : 4);
      continue;
    }
    sanitized[key] = sanitizeActivityEventData(raw);
  }
  return sanitized;
};

export const isContractActuallySigned = (contract: any) => {
  return Boolean(contract?.signedAt) && !terminalContractStatuses.has(String(contract?.status || ''));
};

export const isPaymentPaid = (payment: any) => {
  return payment?.status === 'PAID';
};

export const hasPaidPayment = (payments: any[] | undefined | null) => {
  return (payments ?? []).some(isPaymentPaid);
};

export const recordActivityEvent = async (
  prisma: PrismaLike,
  input: {
    type: string;
    leadId?: number | null;
    clientId?: number | null;
    data?: Record<string, any> | null;
  },
) => {
  return prisma.activityEvent.create({
    data: {
      type: input.type,
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: sanitizeActivityEventData(input.data ?? null),
    } as any,
  });
};

const appointmentLinkWhere = (leadId?: number | null, clientId?: number | null) => {
  const OR = [];
  if (typeof leadId === 'number') OR.push({ leadId });
  if (typeof clientId === 'number') OR.push({ clientId });
  return OR.length ? { OR } : null;
};

const contractLinkWhere = (leadId?: number | null, clientId?: number | null) => {
  const OR = [];
  if (typeof leadId === 'number') OR.push({ leadId });
  if (typeof clientId === 'number') OR.push({ clientId });
  return OR.length ? { OR } : null;
};

export const findEligibleContractForAppointment = async (prisma: PrismaLike, appointment: any) => {
  const linkWhere = contractLinkWhere(appointment?.leadId, appointment?.clientId);
  if (!linkWhere) return null;

  const contracts = await prisma.contract.findMany({
    where: {
      ...linkWhere,
      signedAt: { not: null },
      status: { not: 'CANCELLED' },
    } as any,
    include: { payments: true, quote: { include: { lead: true } } },
    orderBy: { signedAt: 'desc' },
    take: 20,
  } as any);

  return (contracts ?? []).find((contract: any) => isPortfolioSessionContract(contract) || hasPaidPayment(contract.payments)) ?? null;
};

export const canConfirmAppointment = async (prisma: PrismaLike, appointment: any) => {
  if (!appointment) return { allowed: false, reason: 'APPOINTMENT_NOT_FOUND', contract: null };
  const contract = await findEligibleContractForAppointment(prisma, appointment);
  if (!contract) return { allowed: false, reason: 'MISSING_SIGNED_CONTRACT_OR_PAID_PAYMENT', contract: null };
  return { allowed: true, reason: isPortfolioSessionContract(contract) ? 'OK_PORTFOLIO_SESSION' : 'OK', contract };
};

export const blockAppointmentConfirmation = async (
  prisma: PrismaLike,
  appointment: any,
  reason: string,
  data: Record<string, any> = {},
) => {
  await recordActivityEvent(prisma, {
    type: 'APPOINTMENT_CONFIRMATION_BLOCKED',
    leadId: appointment?.leadId ?? null,
    clientId: appointment?.clientId ?? null,
    data: {
      appointmentId: appointment?.id ?? null,
      reason,
      ...data,
    },
  });
};

export const tryConfirmAppointmentForContract = async (
  prisma: PrismaLike,
  contractId: number | null | undefined,
  trigger: 'payment_paid' | 'contract_signed',
) => {
  if (!contractId) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      data: { trigger, reason: 'NO_CONTRACT_ID' },
    });
    return { confirmed: false, reason: 'NO_CONTRACT_ID', appointment: null };
  }

  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: { payments: true, quote: { include: { lead: true } } },
  } as any);

  if (!contract) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      data: { trigger, contractId, reason: 'CONTRACT_NOT_FOUND' },
    });
    return { confirmed: false, reason: 'CONTRACT_NOT_FOUND', appointment: null };
  }

  const portfolioSession = isPortfolioSessionContract(contract);
  const automationKey = portfolioSession ? 'PORTFOLIO_SIGNED_CONFIRM_APPOINTMENT' : 'SIGNED_PAID_CONFIRM_APPOINTMENT';
  const automationEnabled = await isAutomationEnabled(prisma, automationKey);
  if (!automationEnabled) {
    await logAutomation(prisma, {
      key: automationKey,
      status: 'SKIPPED',
      message: portfolioSession
        ? 'Confirmação automática de agenda de Ensaio de Portfólio desligada pela admin.'
        : 'Confirmação automática de agenda por assinatura + pagamento desligada pela admin.',
      data: { trigger, contractId },
    });
    return { confirmed: false, reason: 'AUTOMATION_DISABLED', appointment: null };
  }

  if (!isContractActuallySigned(contract)) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      data: { trigger, contractId, reason: 'CONTRACT_NOT_SIGNED' },
    });
    return { confirmed: false, reason: 'CONTRACT_NOT_SIGNED', appointment: null };
  }

  if (!portfolioSession && !hasPaidPayment(contract.payments)) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      leadId: contract.leadId ?? contract.quote?.leadId ?? null,
      clientId: contract.clientId ?? contract.quote?.clientId ?? null,
      data: { trigger, contractId, reason: 'PAYMENT_NOT_PAID' },
    });
    return { confirmed: false, reason: 'PAYMENT_NOT_PAID', appointment: null };
  }

  const leadId = contract.leadId ?? contract.quote?.leadId ?? null;
  const clientId = contract.clientId ?? contract.quote?.clientId ?? null;
  const linkWhere = appointmentLinkWhere(leadId, clientId);

  if (!linkWhere) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      leadId,
      clientId,
      data: { trigger, contractId, reason: 'NO_APPOINTMENT_LINK' },
    });
    return { confirmed: false, reason: 'NO_APPOINTMENT_LINK', appointment: null };
  }

  const appointment = await prisma.appointment.findFirst({
    where: {
      ...linkWhere,
      status: 'TENTATIVE',
    } as any,
    orderBy: { startAt: 'asc' },
  } as any);

  if (!appointment) {
    await recordActivityEvent(prisma, {
      type: 'WORKFLOW_TRANSITION_SKIPPED',
      leadId,
      clientId,
      data: { trigger, contractId, reason: 'NO_TENTATIVE_APPOINTMENT' },
    });
    return { confirmed: false, reason: 'NO_TENTATIVE_APPOINTMENT', appointment: null };
  }

  const appointmentStart = new Date(appointment.startAt);
  const appointmentEnd = defaultEndFor(appointmentStart, appointment.endAt ? new Date(appointment.endAt) : null);
  const conflict = await hasScheduleConflict(prisma, appointmentStart, appointmentEnd, appointment.id);
  if (conflict) {
    await recordActivityEvent(prisma, {
      type: 'APPOINTMENT_CONFIRMATION_BLOCKED',
      leadId,
      clientId,
      data: { trigger, contractId, appointmentId: appointment.id, reason: 'SCHEDULE_CONFLICT' },
    });
    return { confirmed: false, reason: 'SCHEDULE_CONFLICT', appointment: null };
  }

  const updated = await prisma.appointment.update({
    where: { id: appointment.id },
    data: { status: 'CONFIRMED' },
    include: { lead: true, client: true },
  } as any);

  await recordActivityEvent(prisma, {
    type: portfolioSession ? 'PORTFOLIO_SESSION_APPOINTMENT_CONFIRMED' : 'APPOINTMENT_CONFIRMED_BY_WORKFLOW',
    leadId,
    clientId,
    data: {
      trigger,
      contractId,
      appointmentId: updated.id,
      startAt: updated.startAt,
      paymentRequirement: portfolioSession ? 'NOT_APPLICABLE' : 'PAID',
      confirmationRule: portfolioSession ? 'SIGNED_CONTRACT_ONLY' : 'SIGNED_CONTRACT_AND_PAID_PAYMENT',
    },
  });

  try {
    const { notifyAppointmentDate } = await import('./emailNotifications.js');
    await notifyAppointmentDate(prisma, updated);
  } catch {
    // E-mail de agenda não pode quebrar a confirmação do fluxo principal.
  }

  try {
    const { syncConfirmedAppointmentToGoogleCalendar } = await import('./googleCalendar.js');
    await syncConfirmedAppointmentToGoogleCalendar(prisma, updated);
  } catch {
    // Google Calendar nao pode quebrar a confirmação do fluxo principal.
  }

  return { confirmed: true, reason: portfolioSession ? 'OK_PORTFOLIO_SESSION' : 'OK', appointment: updated };
};
