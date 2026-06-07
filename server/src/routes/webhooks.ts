import express from 'express';
import { prisma } from '../lib/prisma.js';
import { isSignatureWebhookAuthorized } from '../services/signatureProvider.js';
import { checkPaymentStatus, extractInfinitePayPaymentData, mapInfinitePayStatus, validateWebhookPayload } from '../services/paymentProvider.js';
import { applyInfinitePayPaymentUpdate } from '../services/paymentSettlement.js';
import { maskedSuffix, recordActivityEvent, tryConfirmAppointmentForContract } from '../services/workflow.js';
import { registerSignedContractDocument } from '../services/documents.js';
import { handleZapSignWebhook } from '../services/zapSign.js';

const router = express.Router();
const db = prisma as any;

const cleanStatus = (value: any) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const firstString = (...values: any[]) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || null;

router.post('/signature-provider', async (req, res) => {
  const secret = firstString(req.headers['x-signature-webhook-secret'], req.headers['x-webhook-secret'], req.query.secret);
  if (!isSignatureWebhookAuthorized(secret || undefined)) {
    return res.status(503).json({ message: 'Webhook de assinatura não configurado ou não autorizado.' });
  }

  const body = req.body ?? {};
  const providerDocumentId = firstString(body.providerDocumentId, body.documentId, body.document?.id);
  const accessToken = firstString(body.accessToken, body.token, body.metadata?.accessToken);
  const status = cleanStatus(body.status || body.event || body.document?.status);
  if (!providerDocumentId || !accessToken) {
    return res.status(400).json({ message: 'Webhook de assinatura sem identificador forte.' });
  }
  if (!['signed', 'completed', 'finished'].includes(status)) {
    return res.json({ ok: true, ignored: true });
  }

  try {
    const contract = await db.contract.findUnique({
      where: { accessToken } as any,
      include: { payments: true, quote: true },
    });
    if (!contract) return res.status(404).json({ message: 'Contrato não encontrado.' });
    if (contract.status === 'CANCELLED' || contract.status === 'DRAFT') return res.status(409).json({ message: 'Contrato não assinável.' });
    if (contract.signedAt) return res.json({ ok: true, alreadySigned: true });

    const signatureLinkFilters = [
      { leadId: contract.leadId ?? contract.quote?.leadId ?? undefined },
      { clientId: contract.clientId ?? contract.quote?.clientId ?? undefined },
    ].filter((item: any) => Object.values(item)[0] !== undefined);
    const signatureRequest = await db.activityEvent.findFirst({
      where: {
        type: 'SIGNATURE_REQUEST_CREATED',
        AND: [
          {
            OR: [
              { data: { path: ['providerDocumentId'], equals: providerDocumentId } },
              { data: { path: ['providerDocumentIdSuffix'], equals: maskedSuffix(providerDocumentId) } },
            ],
          },
          ...(signatureLinkFilters.length ? [{ OR: signatureLinkFilters }] : []),
        ],
      } as any,
    });
    if (!signatureRequest) {
      return res.status(409).json({ message: 'Solicitação de assinatura não encontrada para este documento.' });
    }

    const result = await db.$transaction(async (tx: any) => {
      const signedPdfPath = firstString(body.signedPdfPath, body.fileUrl, body.document?.signedPdfUrl);
      const paid = (contract.payments ?? []).some((payment: any) => payment.status === 'PAID');
      const updated = await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: paid ? 'SIGNED' : 'LOCKED',
          signedAt: new Date(),
          signatureName: firstString(body.signerName, body.signer?.name, contract.quote?.client?.name, contract.quote?.lead?.name),
          signatureEmail: firstString(body.signerEmail, body.signer?.email, contract.quote?.client?.email, contract.quote?.lead?.email),
          validatedAt: new Date(),
          lockedAt: paid ? null : new Date(),
        } as any,
      });

      await recordActivityEvent(tx, {
        type: 'CONTRACT_SIGNED_BY_PROVIDER',
        leadId: updated.leadId ?? contract.quote?.leadId ?? null,
        clientId: updated.clientId ?? contract.quote?.clientId ?? null,
        data: {
          contractId: updated.id,
          provider: firstString(body.provider, body.source) || 'signature-provider',
          providerDocumentId,
          auditTrail: body.auditTrail ?? body.audit ?? null,
          signedPdfPath,
        },
      });

      await registerSignedContractDocument(tx, updated.id, {
        provider: firstString(body.provider, body.source) || 'signature-provider',
        providerDocumentId,
        signedPdfPath,
      });

      const workflow = await tryConfirmAppointmentForContract(tx, updated.id, 'contract_signed');
      return { updated, workflow };
    });

    res.json({ ok: true, contract: { id: result.updated.id, status: result.updated.status }, workflow: result.workflow });
  } catch (error) {
    console.error('Signature webhook error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/zapsign', async (req, res) => {
  try {
    const result = await handleZapSignWebhook(db, req.body ?? {}, req.headers as any);
    if (!result.ok) return res.status(result.httpStatus || 400).json({ message: result.message });
    res.json(result);
  } catch (error: any) {
    console.error('ZapSign webhook error:', error);
    const statusCode = Number(error?.statusCode || 500);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

router.post('/infinitepay', async (req, res) => {
  try {
    const validation = validateWebhookPayload(req.body, req.headers as any, req.query as any);
    if (!validation.ok) return res.status(validation.status).json({ message: validation.message });

    let payload = req.body ?? {};
    const data = extractInfinitePayPaymentData(payload);
    const providerStatus = mapInfinitePayStatus(payload);
    if (providerStatus === 'UNKNOWN' || providerStatus === 'PENDING') {
      return res.json({ ok: true, ignored: true, providerStatus });
    }

    if (!validation.secretConfigured && providerStatus === 'PAID') {
      const checked = await checkPaymentStatus({ orderNsu: data.orderNsu, transactionNsu: data.transactionNsu, slug: data.slug });
      if (!checked.checked || checked.status !== 'PAID') {
        return res.status(409).json({ message: 'Pagamento InfinitePay não confirmado por status check.' });
      }
      payload = { ...payload, ...((checked.payload ?? {}) as any) };
    }

    const result = await applyInfinitePayPaymentUpdate(db, { payload, source: 'webhook' });
    if (!result.ok) return res.status(result.httpStatus || 400).json({ message: result.message });
    res.json(result);
  } catch (error) {
    console.error('InfinitePay webhook error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
