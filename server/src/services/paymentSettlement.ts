import { extractInfinitePayPaymentData, mapInfinitePayStatus } from './infinitePay.js';
import { recordActivityEvent, tryConfirmAppointmentForContract } from './workflow.js';
import { createAutomationTaskIfEnabled } from './automation.js';
import { isPortfolioSessionContract } from './portfolioSession.js';
import { notifyPaymentConfirmed } from './emailNotifications.js';

type PrismaLike = any;

const parsePaymentIdFromOrderNsu = (orderNsu: string | null | undefined) => {
  if (!orderNsu) return null;
  const match = orderNsu.match(/(?:^|-)P?(\d+)$/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isFinite(id) ? id : null;
};

const paymentWhereFromProviderPayload = (data: ReturnType<typeof extractInfinitePayPaymentData>) => {
  const OR: any[] = [];
  if (data.orderNsu) OR.push({ externalRef: data.orderNsu });
  if (data.paymentId) OR.push({ id: data.paymentId });
  const idFromOrder = parsePaymentIdFromOrderNsu(data.orderNsu);
  if (idFromOrder) OR.push({ id: idFromOrder });
  return OR.length ? { OR } : null;
};

const publicStatus = (payment: any) => ({
  id: payment.id,
  status: payment.status,
  amountCents: payment.amountCents,
  currency: payment.currency,
  externalRef: payment.externalRef,
});

export const applyInfinitePayPaymentUpdate = async (
  prisma: PrismaLike,
  input: { payload: any; source: 'webhook' | 'status_check' },
) => {
  const data = extractInfinitePayPaymentData(input.payload);
  const providerStatus = data.status || mapInfinitePayStatus(input.payload);
  const where = paymentWhereFromProviderPayload(data);
  if (!where) {
    return { ok: false, httpStatus: 400, message: 'Confirmação InfinitePay sem identificador forte.' };
  }

  const payment = await prisma.payment.findFirst({
    where,
    include: { contract: { include: { quote: true } }, order: { include: { gallery: true, client: true } } },
  } as any);
  if (!payment) return { ok: false, httpStatus: 404, message: 'Pagamento não encontrado.' };

  if (data.paymentId && payment.id !== data.paymentId) {
    return { ok: false, httpStatus: 409, message: 'Identificadores de pagamento não correspondem.' };
  }

  if (!['PAID', 'FAILED', 'CANCELLED'].includes(providerStatus)) {
    return { ok: true, ignored: true, payment: publicStatus(payment), providerStatus };
  }

  if (payment.status === 'PAID') {
    return { ok: true, alreadyPaid: true, payment: publicStatus(payment), providerStatus };
  }

  if (providerStatus === 'PAID') {
    const confirmedAmount = data.paidAmountCents ?? data.amountCents;
    if (!Number.isFinite(Number(confirmedAmount)) || Number(confirmedAmount) <= 0) {
      return { ok: false, httpStatus: 400, message: 'Confirmação InfinitePay paga sem valor confirmado.' };
    }
    if (Number(confirmedAmount) !== Number(payment.amountCents)) {
      return { ok: false, httpStatus: 409, message: 'Valor confirmado não corresponde ao pagamento esperado.' };
    }
  }

  if (providerStatus === 'FAILED' || providerStatus === 'CANCELLED') {
    const nextStatus = providerStatus === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: { status: nextStatus, externalRef: data.orderNsu || payment.externalRef } as any,
      include: { contract: { include: { quote: true } }, order: { include: { gallery: true } } },
    } as any);
    await recordActivityEvent(prisma, {
      type: updated.orderId ? 'EXTRA_PAYMENT_CANCELLED' : 'PAYMENT_CANCELLED',
      leadId: updated.contract?.leadId ?? updated.contract?.quote?.leadId ?? updated.order?.gallery?.leadId ?? null,
      clientId: updated.contract?.clientId ?? updated.contract?.quote?.clientId ?? updated.order?.clientId ?? null,
      data: {
        paymentId: updated.id,
        contractId: updated.contractId,
        orderId: updated.orderId,
        galleryId: updated.order?.galleryId ?? null,
        provider: 'infinitepay',
        externalRef: updated.externalRef,
        providerStatus,
        source: input.source,
      },
    });
    return { ok: true, payment: publicStatus(updated), providerStatus };
  }

  const result = await prisma.$transaction(async (tx: PrismaLike) => {
    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        externalRef: data.orderNsu || payment.externalRef,
      } as any,
      include: {
        contract: { include: { quote: true } },
        order: { include: { gallery: { include: { contract: { include: { quote: { include: { lead: true } } } } } } } },
      },
    } as any);

    if (updated.orderId) {
      await tx.galleryOrder.update({ where: { id: updated.orderId }, data: { status: 'PAID' } } as any);
      if (updated.order?.galleryId) {
        await tx.clientGallery.update({
          where: { id: updated.order.galleryId },
          data: { status: 'READY_FOR_EDITING' } as any,
        });
      }
    }

    await recordActivityEvent(tx, {
      type: updated.orderId ? 'EXTRA_PAYMENT_PAID' : 'PAYMENT_CONFIRMED',
      leadId: updated.contract?.leadId ?? updated.contract?.quote?.leadId ?? updated.order?.gallery?.leadId ?? null,
      clientId: updated.contract?.clientId ?? updated.contract?.quote?.clientId ?? updated.order?.clientId ?? null,
      data: {
        paymentId: updated.id,
        contractId: updated.contractId,
        orderId: updated.orderId,
        galleryId: updated.order?.galleryId ?? null,
        provider: 'infinitepay',
        externalRef: updated.externalRef,
        amountCents: updated.amountCents,
        expectedAmountCents: updated.amountCents,
        paymentMethod: updated.method,
        providerStatus,
        source: input.source,
        captureMethod: data.captureMethod,
        transactionNsuSuffix: data.transactionNsu ? data.transactionNsu.slice(-8) : null,
      },
    });

    if (updated.orderId && updated.order?.galleryId) {
      await recordActivityEvent(tx, {
        type: 'SELECTION_READY_FOR_EDITING',
        clientId: updated.order?.clientId ?? null,
        leadId: updated.order?.gallery?.leadId ?? null,
        data: { paymentId: updated.id, orderId: updated.orderId, galleryId: updated.order.galleryId },
      });
      if (isPortfolioSessionContract(updated.order?.gallery?.contract)) {
        await createAutomationTaskIfEnabled(tx, 'PORTFOLIO_EXTRA_PAYMENT_CONFIRMED', {
          kind: 'FOLLOW_UP',
          dueAt: new Date(),
          title: `Extras de portfólio pagos: ${updated.order.gallery.title}`,
          body: 'Pagamento de extras confirmado. Seguir edição/entrega das fotos extras da galeria; não altera confirmação de agenda.',
          leadId: updated.order?.gallery?.leadId ?? null,
          clientId: updated.order?.clientId ?? null,
          metadata: {
            paymentId: updated.id,
            orderId: updated.orderId,
            galleryId: updated.order.galleryId,
            contractId: updated.order.gallery.contractId ?? null,
          },
        });
      }
    }

    const workflow = updated.contractId ? await tryConfirmAppointmentForContract(tx, updated.contractId, 'payment_paid') : null;
    return { updated, workflow };
  });

  await notifyPaymentConfirmed(prisma, result.updated.id);
  return { ok: true, payment: publicStatus(result.updated), providerStatus, workflow: result.workflow };
};
