import crypto from 'crypto';
import fs from 'fs/promises';
import { generateContractApprovedPdf, registerSignedContractDocument, resolveDocumentPath, storeSignedContractPdf } from './documents.js';
import { maskedSuffix, recordActivityEvent, tryConfirmAppointmentForContract } from './workflow.js';
import { isPortfolioSessionContract } from './portfolioSession.js';
import { notifySignatureValidated } from './emailNotifications.js';

type PrismaLike = any;

type ZapSignRequestOptions = {
  returnUrl?: string | null;
  webhookUrl?: string | null;
  signers?: Partial<Record<RequiredSignerRole, Partial<SignerIdentity>>>;
};

type RequiredSignerRole = 'client' | 'mayra' | 'clientWitness' | 'mayraWitness';

type SignerIdentity = {
  name: string;
  email?: string | null;
  phone?: string | null;
  cpf?: string | null;
};

const DEFAULT_ZAPSIGN_BASE_URL = 'https://api.zapsign.com.br';
const SANDBOX_ZAPSIGN_BASE_URL = 'https://sandbox.api.zapsign.com.br';
const ZAPSIGN_PROVIDER = 'zapsign';

const firstString = (...values: any[]) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || null;
const cleanDigits = (value: any) => (typeof value === 'string' ? value.replace(/\D/g, '') : '');
const isTruthyFlag = (value: any) => ['1', 'true', 'yes', 'on', 'sandbox'].includes(String(value || '').trim().toLowerCase());
const normalizeZapSignBaseUrl = (value: string) => value.replace(/\/+$/, '').replace(/\/api\/v1$/i, '');

const signerRoles: Record<RequiredSignerRole, { label: string; qualification: string; externalId: string }> = {
  client: { label: 'Cliente / Contratante', qualification: 'contratante', externalId: 'client' },
  mayra: { label: 'Mayra Balboni / Contratada', qualification: 'contratada', externalId: 'mayra' },
  clientWitness: { label: 'Testemunha da Modelo', qualification: 'testemunha', externalId: 'client_witness' },
  mayraWitness: { label: 'Testemunha da Fotógrafa', qualification: 'testemunha', externalId: 'mayra_witness' },
};

const safeEqual = (received: string, expected: string) => {
  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);
  return receivedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
};

export const getZapSignConfig = () => {
  const configuredProvider = (process.env.SIGNATURE_PROVIDER || '').trim().toLowerCase();
  const enabledFlag = (process.env.ZAPSIGN_ENABLED || '').trim().toLowerCase();
  const enabled = enabledFlag === 'true' || (enabledFlag !== 'false' && (!configuredProvider || configuredProvider === ZAPSIGN_PROVIDER));
  const requestedEnv = (process.env.ZAPSIGN_ENV || '').trim().toLowerCase();
  const sandbox = requestedEnv === 'sandbox' || isTruthyFlag(process.env.ZAPSIGN_SANDBOX);
  const environment = sandbox ? 'sandbox' : 'production';
  const token = sandbox
    ? firstString(process.env.ZAPSIGN_SANDBOX_API_TOKEN, process.env.ZAPSIGN_API_TOKEN, process.env.ZAPSIGN_API_KEY)
    : firstString(process.env.ZAPSIGN_API_TOKEN, process.env.ZAPSIGN_API_KEY);
  const baseUrl = normalizeZapSignBaseUrl(sandbox ? SANDBOX_ZAPSIGN_BASE_URL : (process.env.ZAPSIGN_BASE_URL || DEFAULT_ZAPSIGN_BASE_URL));

  return {
    enabled,
    provider: ZAPSIGN_PROVIDER,
    environment,
    sandbox,
    token,
    baseUrl,
    webhookSecret: firstString(process.env.ZAPSIGN_WEBHOOK_SECRET, process.env.SIGNATURE_WEBHOOK_SECRET),
    webhookUrl: firstString(process.env.ZAPSIGN_WEBHOOK_URL, process.env.SIGNATURE_WEBHOOK_URL),
    returnUrl: firstString(process.env.ZAPSIGN_RETURN_URL, process.env.SIGNATURE_RETURN_URL),
    isConfigured: enabled && Boolean(token),
  };
};

const requireZapSignConfig = () => {
  const config = getZapSignConfig();
  if (!config.isConfigured || !config.token) {
    const error: any = new Error('ZapSign não configurado.');
    error.statusCode = 503;
    throw error;
  }
  return config as ReturnType<typeof getZapSignConfig> & { token: string };
};

const zapSignFetch = async (path: string, init: RequestInit = {}) => {
  const config = requireZapSignConfig();
  const normalizedPath = path.startsWith('/api/v1/') ? path : `/api/v1/${path.replace(/^\/+/, '')}`;
  const response = await fetch(`${config.baseUrl}${normalizedPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const raw = await response.text();
  let body: any = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = raw;
  }
  if (!response.ok) {
    const providerMessage = typeof body?.detail === 'string'
      ? body.detail
      : typeof body?.message === 'string'
        ? body.message
        : typeof body === 'string'
          ? body
          : '';
    const message = response.status === 402
      ? 'ZapSign recusou a criação: plano API necessário para produção. Use sandbox para testes ou contrate Plano API.'
      : providerMessage || 'Falha na comunicação com a ZapSign.';
    const error: any = new Error(message);
    error.statusCode = response.status;
    error.providerPayload = typeof body === 'string' ? body.slice(0, 200) : undefined;
    throw error;
  }
  return body;
};

const getLeadData = (contract: any) => contract?.quote?.lead?.data ?? contract?.lead?.data ?? {};

const getContractFormResponse = (contract: any) => {
  const leadData = getLeadData(contract);
  return leadData?.contractForms?.[String(contract?.quoteId)] || leadData?.contractFormResponse || null;
};

const isTestValue = (value: any) => String(value || '').trim().toLowerCase() === 'true' || String(value || '').trim().toLowerCase() === 'test';

const isTestContract = (contract: any) => {
  const leadData = getLeadData(contract);
  return Boolean(
    isTestValue(contract?.metadata?.isTest) ||
    isTestValue(contract?.quote?.metadata?.isTest) ||
    isTestValue(leadData?.metadata?.isTest) ||
    isTestValue(leadData?.isTest) ||
    /(^|\s|\[)teste|test(e)?\b/i.test(`${contract?.quote?.notes || ''} ${contract?.quote?.client?.name || ''} ${contract?.quote?.lead?.name || ''}`),
  );
};

const getClientName = (contract: any) =>
  contract?.client?.name ||
  contract?.lead?.name ||
  contract?.quote?.client?.name ||
  contract?.quote?.lead?.name ||
  getContractFormResponse(contract)?.personalData?.fullName ||
  'Cliente';

const getClientEmail = (contract: any) =>
  contract?.client?.email ||
  contract?.lead?.email ||
  contract?.quote?.client?.email ||
  contract?.quote?.lead?.email ||
  getContractFormResponse(contract)?.contactData?.email ||
  '';

const getClientPhone = (contract: any) => {
  const form = getContractFormResponse(contract);
  const leadData = getLeadData(contract);
  const phone = cleanDigits(form?.contactData?.whatsapp || form?.contactData?.phone || leadData?.whatsapp || leadData?.phone);
  if (!phone) return { phone_country: '', phone_number: '' };
  const withoutBrazil = phone.startsWith('55') && phone.length > 11 ? phone.slice(2) : phone;
  return { phone_country: '55', phone_number: withoutBrazil };
};

const getPhoneParts = (phoneValue: any) => {
  const phone = cleanDigits(phoneValue);
  if (!phone) return { phone_country: '', phone_number: '' };
  const withoutBrazil = phone.startsWith('55') && phone.length > 11 ? phone.slice(2) : phone;
  return { phone_country: '55', phone_number: withoutBrazil };
};

const getEnvSigner = (prefix: string): SignerIdentity => ({
  name: firstString(process.env[`${prefix}_NAME`]) || '',
  email: firstString(process.env[`${prefix}_EMAIL`]),
  phone: firstString(process.env[`${prefix}_PHONE`], process.env[`${prefix}_WHATSAPP`]),
  cpf: firstString(process.env[`${prefix}_CPF`]),
});

const mergeSigner = (...sources: Array<Partial<SignerIdentity> | null | undefined>): SignerIdentity => {
  const merged: SignerIdentity = { name: '' };
  for (const source of sources) {
    if (!source) continue;
    merged.name = firstString(source.name, merged.name) || '';
    merged.email = firstString(source.email, merged.email);
    merged.phone = firstString(source.phone, merged.phone);
    merged.cpf = firstString(source.cpf, merged.cpf);
  }
  return merged;
};

const validateSigner = (role: RequiredSignerRole, signer: SignerIdentity) => {
  const missing: string[] = [];
  if (!firstString(signer.name)) missing.push('nome');
  if (!firstString(signer.email)) missing.push('e-mail');
  if (missing.length) {
    if (role === 'mayraWitness') {
      const error: any = new Error('Adicione a testemunha da fotógrafa antes de enviar o contrato para assinatura.');
      error.statusCode = 409;
      error.missingSignerRole = role;
      throw error;
    }
    const error: any = new Error(`${signerRoles[role].label}: informe ${missing.join(', ')} antes de enviar para ZapSign.`);
    error.statusCode = 409;
    error.missingSignerRole = role;
    throw error;
  }
};

const validateRequiredSigners = (participants: Record<RequiredSignerRole, SignerIdentity>) => {
  (['client', 'mayra', 'clientWitness', 'mayraWitness'] as RequiredSignerRole[]).forEach((role) => validateSigner(role, participants[role]));
};

const buildZapSignSigner = (role: RequiredSignerRole, signer: SignerIdentity, returnUrl: string | null | undefined) => {
  validateSigner(role, signer);
  const phone = getPhoneParts(signer.phone);
  const cpf = cleanDigits(signer.cpf);
  return {
    name: signer.name,
    email: signer.email || '',
    phone_country: phone.phone_country,
    phone_number: phone.phone_number,
    cpf,
    lock_name: Boolean(signer.name),
    lock_email: Boolean(signer.email),
    lock_phone: Boolean(phone.phone_number),
    require_cpf: Boolean(cpf),
    send_automatic_email: false,
    send_automatic_whatsapp: false,
    redirect_link: returnUrl || '',
    qualification: signerRoles[role].qualification,
    external_id: signerRoles[role].externalId,
  };
};

const sanitizeParticipants = (participants: Record<RequiredSignerRole, SignerIdentity>) =>
  Object.fromEntries(
    Object.entries(participants).map(([role, signer]) => [
      role,
      {
        label: signerRoles[role as RequiredSignerRole].label,
        qualification: signerRoles[role as RequiredSignerRole].qualification,
        name: signer.name,
        hasEmail: Boolean(signer.email),
        hasPhone: Boolean(signer.phone),
        hasCpf: Boolean(signer.cpf),
      },
    ]),
  );

const signerStatusesFromDocument = (document: any) => {
  const signers = Array.isArray(document?.signers) ? document.signers : [];
  return signers.map((signer: any) => {
    const role = Object.entries(signerRoles).find(([, config]) => config.externalId === signer?.external_id)?.[0] || null;
    return {
      role,
      label: role ? signerRoles[role as RequiredSignerRole].label : firstString(signer?.qualification) || 'Signatário',
      qualification: firstString(signer?.qualification),
      status: firstString(signer?.status) || 'unknown',
      signedAt: firstString(signer?.signed_at),
      signUrl: firstString(signer?.sign_url),
      token: firstString(signer?.token),
      hasEmail: Boolean(firstString(signer?.email)),
      hasPhone: Boolean(firstString(signer?.phone_number)),
    };
  });
};

const roleStatus = (statuses: any[], role: RequiredSignerRole) =>
  statuses.find((item) => item.role === role) ?? { role, label: signerRoles[role].label, status: 'missing', signedAt: null };

const isSignedStatus = (status: any) => {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized === 'signed' || normalized === 'completed' || normalized === 'finished' || normalized === 'assinado';
};

const allRequiredSignersSigned = (requiredSigners: Record<RequiredSignerRole, any>) =>
  (['client', 'mayra', 'clientWitness', 'mayraWitness'] as RequiredSignerRole[]).every((role) => isSignedStatus(requiredSigners[role]?.status));

const providerDocumentWhere = (providerDocumentId: string) => ({
  OR: [
    { data: { path: ['providerDocumentId'], equals: providerDocumentId } },
    { data: { path: ['providerDocumentIdSuffix'], equals: maskedSuffix(providerDocumentId) } },
  ],
});

const getLatestSignatureRequest = async (prisma: PrismaLike, contractId: number) => {
  const events = await prisma.activityEvent.findMany({
    where: {
      type: 'SIGNATURE_REQUEST_CREATED',
      data: { path: ['contractId'], equals: contractId },
    } as any,
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  return events.find((event: any) => {
    const data = event.data ?? {};
    return data.provider === ZAPSIGN_PROVIDER && (data.providerDocumentId || data.providerDocumentIdSuffix);
  }) ?? null;
};

const getApprovedContractPdfBuffer = async (prisma: PrismaLike, contractId: number) => {
  const document = await generateContractApprovedPdf(prisma, contractId);
  const fullPath = resolveDocumentPath(document.storagePath);
  if (!fullPath) {
    const error: any = new Error('PDF oficial do contrato não está disponível para envio à ZapSign.');
    error.statusCode = 409;
    throw error;
  }
  return { document, buffer: await fs.readFile(fullPath) };
};

export const mapZapSignStatus = (status: any) => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'signed' || normalized === 'completed' || normalized === 'finished') return 'SIGNED';
  if (normalized === 'refused' || normalized === 'doc_refused') return 'REFUSED';
  if (normalized === 'expired' || normalized === 'doc_expired') return 'EXPIRED';
  if (normalized === 'deleted' || normalized === 'doc_deleted') return 'CANCELLED';
  if (normalized === 'pending' || normalized === 'new' || normalized === 'link-opened') return 'PENDING';
  return 'UNKNOWN';
};

export const getZapSignDocumentStatus = async (providerDocumentId: string) => {
  const document = await zapSignFetch(`/api/v1/docs/${encodeURIComponent(providerDocumentId)}/`, { method: 'GET' });
  const signer = Array.isArray(document?.signers) ? document.signers[0] : null;
  const signerStatuses = signerStatusesFromDocument(document);
  const clientSigner = signerStatuses.find((item) => item.role === 'client') ?? signerStatuses[0] ?? null;
  return {
    provider: ZAPSIGN_PROVIDER,
    providerDocumentId: document?.token || providerDocumentId,
    status: mapZapSignStatus(document?.status),
    rawStatus: document?.status ?? null,
    providerSignUrl: clientSigner?.signUrl ?? signer?.sign_url ?? null,
    signerStatus: clientSigner?.status ?? signer?.status ?? null,
    signedAt: firstString(document?.last_update_at),
    signedFileUrl: firstString(document?.signed_file),
    originalFileUrl: firstString(document?.original_file),
    signerName: firstString(document?.signer_who_signed?.name, signer?.name),
    signerEmail: firstString(document?.signer_who_signed?.email, signer?.email),
    signers: signerStatuses,
    requiredSigners: {
      client: roleStatus(signerStatuses, 'client'),
      mayra: roleStatus(signerStatuses, 'mayra'),
      clientWitness: roleStatus(signerStatuses, 'clientWitness'),
      mayraWitness: roleStatus(signerStatuses, 'mayraWitness'),
    },
    payload: document,
  };
};

export const downloadZapSignSignedPdf = async (signedFileUrl: string | null | undefined) => {
  if (!signedFileUrl) return null;
  const response = await fetch(signedFileUrl);
  if (!response.ok) return null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType && !contentType.includes('pdf') && !contentType.includes('octet-stream')) return null;
  return Buffer.from(await response.arrayBuffer());
};

export const createZapSignDocumentForContract = async (
  prisma: PrismaLike,
  contractId: number,
  options: ZapSignRequestOptions = {},
) => {
  const config = requireZapSignConfig();
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: { quote: { include: { client: true, lead: true, items: true } }, client: true, lead: true, payments: true } as any,
  });
  if (!contract) throw Object.assign(new Error('Contrato não encontrado.'), { statusCode: 404 });
  if (contract.status === 'DRAFT') throw Object.assign(new Error('Aprove/envie o contrato antes de iniciar assinatura ZapSign.'), { statusCode: 403 });
  if (contract.status === 'CANCELLED') throw Object.assign(new Error('Contrato cancelado não pode ser assinado.'), { statusCode: 409 });
  if (contract.signedAt) throw Object.assign(new Error('Contrato já assinado.'), { statusCode: 409 });

  const existingRequest = await getLatestSignatureRequest(prisma, contract.id);
  if (existingRequest?.data?.providerDocumentIdSuffix && !existingRequest?.data?.providerDocumentId) {
    return {
      ...existingRequest.data,
      provider: ZAPSIGN_PROVIDER,
      environment: existingRequest.data.environment || config.environment,
      sandbox: Boolean(existingRequest.data.sandbox ?? config.sandbox),
      status: existingRequest.data.status || 'pending',
      message: 'Assinatura ZapSign já criada. O identificador completo foi mascarado nos logs; consulte o provedor para reabrir o link.',
      reused: true,
    };
  }
  if (existingRequest?.data?.providerDocumentId) {
    try {
      const status = await getZapSignDocumentStatus(existingRequest.data.providerDocumentId);
      return {
        ...existingRequest.data,
        provider: ZAPSIGN_PROVIDER,
        environment: existingRequest.data.environment || config.environment,
        sandbox: Boolean(existingRequest.data.sandbox ?? config.sandbox),
        providerDocumentId: status.providerDocumentId,
        providerSignUrl: status.providerSignUrl || existingRequest.data.providerSignUrl || null,
        status: status.status === 'SIGNED' ? 'signed' : 'pending',
        message: status.status === 'SIGNED' ? 'Assinatura já concluída na ZapSign. Atualize o status.' : 'Assinatura ZapSign já criada. Reabrindo link existente.',
        requiredSigners: status.requiredSigners,
        signerStatuses: status.signers?.map((item: any) => ({
          role: item.role,
          label: item.label,
          qualification: item.qualification,
          status: item.status,
          signedAt: item.signedAt,
          hasSignUrl: Boolean(item.signUrl),
        })),
        reused: true,
      };
    } catch {
      return {
        ...existingRequest.data,
        provider: ZAPSIGN_PROVIDER,
        environment: existingRequest.data.environment || config.environment,
        sandbox: Boolean(existingRequest.data.sandbox ?? config.sandbox),
        status: existingRequest.data.status || 'pending',
        message: 'Assinatura ZapSign já criada. Não foi possível consultar o status agora; reutilize o link existente.',
        reused: true,
      };
    }
  }

  const form = getContractFormResponse(contract);
  const clientPhone = getClientPhone(contract);
  const participants: Record<RequiredSignerRole, SignerIdentity> = {
    client: mergeSigner(
      {
        name: getClientName(contract),
        email: getClientEmail(contract),
        phone: clientPhone.phone_number ? `${clientPhone.phone_country}${clientPhone.phone_number}` : null,
        cpf: form?.personalData?.cpf,
      },
      options.signers?.client,
    ),
    mayra: mergeSigner(
      getEnvSigner('ZAPSIGN_MAYRA_SIGNER'),
      getEnvSigner('MAYRA_SIGNER'),
      { name: 'Mayra Balboni' },
      options.signers?.mayra,
    ),
    clientWitness: mergeSigner(
      {
        name: form?.witnessData?.fullName,
        cpf: form?.witnessData?.cpf,
        email: form?.witnessData?.email,
        phone: form?.witnessData?.whatsapp || form?.witnessData?.phone,
      },
      options.signers?.clientWitness,
    ),
    mayraWitness: mergeSigner(
      getEnvSigner('ZAPSIGN_MAYRA_WITNESS'),
      getEnvSigner('MAYRA_WITNESS'),
      options.signers?.mayraWitness,
    ),
  };
  validateRequiredSigners(participants);

  const { document, buffer } = await getApprovedContractPdfBuffer(prisma, contract.id);
  const returnUrl = options.returnUrl || config.returnUrl || '';
  const signers = (['client', 'mayra', 'clientWitness', 'mayraWitness'] as RequiredSignerRole[]).map((role) =>
    buildZapSignSigner(role, participants[role], returnUrl),
  );

  const payload = {
    name: `Contrato Mayra Balboni #${contract.id}`,
    base64_pdf: buffer.toString('base64'),
    external_id: `contract:${contract.id}`,
    lang: 'pt-br',
    disable_signer_emails: true,
    brand_name: 'Mayra Balboni',
    brand_primary_color: '#f4c7d7',
    signers,
    ...(config.sandbox ? { sandbox: true } : {}),
  };

  const created = await zapSignFetch('/api/v1/docs/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const providerDocumentId = firstString(created?.token);
  const createdSignerStatuses = signerStatusesFromDocument(created);
  const providerSignUrl = createdSignerStatuses.find((item) => item.role === 'client')?.signUrl || (Array.isArray(created?.signers) ? firstString(created.signers[0]?.sign_url) : null);
  if (!providerDocumentId || !providerSignUrl) {
    const error: any = new Error('ZapSign não retornou identificador/link de assinatura.');
    error.statusCode = 502;
    throw error;
  }

  return {
    provider: ZAPSIGN_PROVIDER,
    environment: config.environment,
    sandbox: config.sandbox,
    legalValidity: config.sandbox ? 'sandbox_test_only' : 'production',
    providerDocumentId,
    providerSignUrl,
    status: 'pending',
    message: config.sandbox
      ? 'ZapSign Sandbox — documento sem validade jurídica. Aguardando assinatura.'
      : 'Documento criado na ZapSign. Aguardando assinatura.',
    requestedAt: new Date().toISOString(),
    sourceDocumentId: document.id,
    signers: sanitizeParticipants(participants),
    signerStatuses: createdSignerStatuses.map((item) => ({
      role: item.role,
      label: item.label,
      qualification: item.qualification,
      status: item.status,
      signedAt: item.signedAt,
      hasSignUrl: Boolean(item.signUrl),
    })),
    webhookUrlConfigured: Boolean(config.webhookUrl || options.webhookUrl),
    reused: false,
  };
};

export const validateZapSignWebhook = (payload: any, headers: any) => {
  const config = requireZapSignConfig();
  const providerDocumentId = firstString(payload?.token, payload?.doc_token, payload?.document?.token);
  if (!providerDocumentId) {
    return { ok: false, status: 400, message: 'Webhook ZapSign sem token do documento.' };
  }
  if (config.webhookSecret) {
    const received = firstString(
      headers?.['x-zapsign-webhook-secret'],
      headers?.['x-webhook-secret'],
      headers?.['x-signature-webhook-secret'],
      String(headers?.authorization || '').replace(/^Bearer\s+/i, ''),
    );
    if (!received || !safeEqual(received, config.webhookSecret)) {
      return { ok: false, status: 401, message: 'Webhook ZapSign não autorizado.' };
    }
  }
  return { ok: true, providerDocumentId };
};

export const handleZapSignWebhook = async (prisma: PrismaLike, payload: any, headers: any) => {
  const validation = validateZapSignWebhook(payload, headers);
  if (!validation.ok) {
    await recordActivityEvent(prisma, { type: 'SIGNATURE_WEBHOOK_REJECTED', data: { provider: ZAPSIGN_PROVIDER, reason: validation.message } });
    return { ok: false, httpStatus: validation.status, message: validation.message };
  }

  const providerDocumentId = validation.providerDocumentId as string;
  const providerStatus = mapZapSignStatus(payload?.status || payload?.event_type);

  const signatureRequest = await prisma.activityEvent.findFirst({
    where: {
      type: 'SIGNATURE_REQUEST_CREATED',
      ...providerDocumentWhere(providerDocumentId),
    } as any,
    orderBy: { createdAt: 'desc' },
  });
  if (!signatureRequest?.data?.contractId) {
    await recordActivityEvent(prisma, {
      type: 'SIGNATURE_WEBHOOK_REJECTED',
      data: { provider: ZAPSIGN_PROVIDER, providerDocumentId, reason: 'signature_request_not_found' },
    });
    return { ok: false, httpStatus: 409, message: 'Solicitação de assinatura ZapSign não encontrada.' };
  }

  await recordActivityEvent(prisma, {
    type: 'SIGNATURE_WEBHOOK_RECEIVED',
    leadId: signatureRequest.leadId ?? null,
    clientId: signatureRequest.clientId ?? null,
    data: { provider: ZAPSIGN_PROVIDER, providerDocumentId, eventType: payload?.event_type || null, status: payload?.status || null },
  });

  const checked = await getZapSignDocumentStatus(providerDocumentId);
  if (checked.status !== 'SIGNED' || !allRequiredSignersSigned(checked.requiredSigners)) {
    await recordActivityEvent(prisma, {
      type: 'SIGNATURE_PARTIAL_STATUS_UPDATED',
      leadId: signatureRequest.leadId ?? null,
      clientId: signatureRequest.clientId ?? null,
      data: {
        contractId: Number(signatureRequest.data.contractId),
        provider: ZAPSIGN_PROVIDER,
        providerDocumentId,
        providerStatus: checked.status,
        eventStatus: providerStatus,
        environment: signatureRequest.data?.environment || 'production',
        sandbox: Boolean(signatureRequest.data?.sandbox),
        requiredSigners: checked.requiredSigners,
      },
    });
    return { ok: true, ignored: true, providerStatus: checked.status, requiredSigners: checked.requiredSigners };
  }

  const contract = await prisma.contract.findUnique({
    where: { id: Number(signatureRequest.data.contractId) },
    include: { quote: { include: { client: true, lead: true } }, payments: true } as any,
  });
  if (!contract) return { ok: false, httpStatus: 404, message: 'Contrato não encontrado.' };
  if (contract.status === 'DRAFT' || contract.status === 'CANCELLED') {
    return { ok: false, httpStatus: 409, message: 'Contrato não assinável.' };
  }
  if (contract.signedAt) {
    return { ok: true, alreadySigned: true };
  }
  const fromSandbox = signatureRequest.data?.environment === 'sandbox' || signatureRequest.data?.sandbox === true;
  const testContract = isTestContract(contract);
  if (fromSandbox && !testContract) {
    await recordActivityEvent(prisma, {
      type: 'SIGNATURE_SANDBOX_COMPLETED_IGNORED',
      leadId: signatureRequest.leadId ?? null,
      clientId: signatureRequest.clientId ?? null,
      data: {
        contractId: contract.id,
        provider: ZAPSIGN_PROVIDER,
        environment: 'sandbox',
        providerDocumentId,
        reason: 'sandbox_signature_does_not_mark_real_contract_signed',
        legalValidity: 'sandbox_test_only',
      },
    });
    return {
      ok: true,
      ignored: true,
      providerStatus: checked.status,
      message: 'Assinatura sandbox recebida; contrato real não foi marcado como assinado juridicamente.',
    };
  }

  const signedPdf = await downloadZapSignSignedPdf(checked.signedFileUrl || payload?.signed_file);
  const result = await prisma.$transaction(async (tx: PrismaLike) => {
    const paid = (contract.payments ?? []).some((payment: any) => payment.status === 'PAID');
    const contractPaymentResolved = paid || isPortfolioSessionContract(contract);
    const signedAt = checked.signedAt && !Number.isNaN(new Date(checked.signedAt).getTime()) ? new Date(checked.signedAt) : new Date();
    const updated = await tx.contract.update({
      where: { id: contract.id },
      data: {
        status: contractPaymentResolved ? 'SIGNED' : 'LOCKED',
        signedAt,
        signatureName: contract.quote?.client?.name || contract.quote?.lead?.name || checked.signerName || null,
        signatureEmail: contract.quote?.client?.email || contract.quote?.lead?.email || checked.signerEmail || null,
        validatedAt: new Date(),
        lockedAt: contractPaymentResolved ? null : new Date(),
      } as any,
    });

    await recordActivityEvent(tx, {
      type: 'CONTRACT_SIGNED_BY_ZAPSIGN',
      leadId: updated.leadId ?? contract.quote?.leadId ?? null,
      clientId: updated.clientId ?? contract.quote?.clientId ?? null,
      data: {
        contractId: updated.id,
        provider: ZAPSIGN_PROVIDER,
        environment: fromSandbox ? 'sandbox' : 'production',
        sandbox: fromSandbox,
        isTest: testContract,
        legalValidity: fromSandbox ? 'sandbox_test_only' : 'production',
        providerDocumentId,
        signerStatus: checked.signerStatus,
        requiredSigners: checked.requiredSigners,
        signedPdfAvailable: Boolean(checked.signedFileUrl || payload?.signed_file),
        paymentRequirement: isPortfolioSessionContract(contract) ? 'NOT_APPLICABLE' : 'PAID',
      },
    });

    let signedDocument = null;
    if (signedPdf) {
      signedDocument = await storeSignedContractPdf(tx, updated.id, {
        provider: ZAPSIGN_PROVIDER,
        providerDocumentId,
        pdf: signedPdf,
        sourceUrl: checked.signedFileUrl || payload?.signed_file,
      });
    } else {
      signedDocument = await registerSignedContractDocument(tx, updated.id, {
        provider: ZAPSIGN_PROVIDER,
        providerDocumentId,
        signedPdfPath: checked.signedFileUrl || payload?.signed_file || null,
      });
    }

    const workflow = await tryConfirmAppointmentForContract(tx, updated.id, 'contract_signed');
    return { updated, workflow, signedDocument };
  });

  await notifySignatureValidated(prisma, result.updated.id);
  return {
    ok: true,
    contract: { id: result.updated.id, status: result.updated.status, signedAt: result.updated.signedAt },
    workflow: result.workflow,
    signedDocumentId: result.signedDocument?.id ?? null,
  };
};
