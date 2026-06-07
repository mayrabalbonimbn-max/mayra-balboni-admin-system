import crypto from 'crypto';
import { createZapSignDocumentForContract, getZapSignConfig } from './zapSign.js';

type SignatureProviderInput = {
  prisma?: any;
  contractId: number;
  accessToken: string;
  clientName?: string | null;
  clientEmail?: string | null;
  returnUrl?: string | null;
  webhookUrl?: string | null;
  signers?: any;
};

export const getSignatureProviderConfig = () => {
  const provider = (process.env.SIGNATURE_PROVIDER || 'zapsign').trim().toLowerCase();
  const zapSign = getZapSignConfig();
  return {
    provider,
    hasCredentials: Boolean(
      (provider === 'clicksign' && process.env.CLICKSIGN_API_KEY) ||
      (provider === 'zapsign' && zapSign.token) ||
      (provider === 'autentique' && process.env.AUTENTIQUE_API_KEY) ||
      (provider === 'd4sign' && process.env.D4SIGN_API_KEY) ||
      (provider === 'docusign' && process.env.DOCUSIGN_API_KEY),
    ),
    returnUrl: process.env.SIGNATURE_RETURN_URL || null,
    webhookUrl: process.env.SIGNATURE_WEBHOOK_URL || null,
  };
};

export const createSignatureRequest = async (input: SignatureProviderInput) => {
  const config = getSignatureProviderConfig();

  if (config.provider === 'zapsign' || getZapSignConfig().enabled) {
    if (!input.prisma) {
      const error: any = new Error('Contexto do banco não disponível para criar assinatura ZapSign.');
      error.statusCode = 500;
      throw error;
    }
    return createZapSignDocumentForContract(input.prisma, input.contractId, {
      returnUrl: input.returnUrl,
      webhookUrl: input.webhookUrl,
      signers: input.signers,
    });
  }

  const providerDocumentId = `${config.provider}-${crypto.randomUUID()}`;

  if (!config.hasCredentials) {
    return {
      provider: 'manual-safe',
      providerDocumentId,
      providerSignUrl: null,
      status: 'manual_required',
      message: 'Provedor de assinatura ainda não configurado. A assinatura real precisa ser enviada/confirmada pela Mayra no admin.',
    };
  }

  // Adapter placeholder: credentials are detected, but provider-specific HTTP calls
  // must be enabled only after secrets/webhook validation are configured.
  return {
    provider: config.provider,
    providerDocumentId,
    providerSignUrl: null,
    status: 'provider_not_connected',
    message: `Adapter ${config.provider} preparado. Conecte a chamada oficial do provedor antes de liberar assinatura pública.`,
  };
};

export const isSignatureWebhookAuthorized = (secret: string | undefined) => {
  const expected = process.env.SIGNATURE_WEBHOOK_SECRET;
  if (!expected || !secret) return false;
  const received = Buffer.from(secret);
  const target = Buffer.from(expected);
  return received.length === target.length && crypto.timingSafeEqual(received, target);
};
