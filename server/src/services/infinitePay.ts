import crypto from 'crypto';

type InfinitePayCustomer = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
};

type CheckoutInput = {
  type: 'contract' | 'extras';
  amountCents: number;
  orderNsu: string;
  description: string;
  customer?: InfinitePayCustomer | null;
  redirectUrl?: string | null;
  webhookUrl?: string | null;
};

type LegacyCheckoutInput = {
  paymentId: number;
  amountCents: number;
  currency: string;
  contractId?: number | null;
  orderId?: number | null;
  accessToken: string;
  orderNsu?: string | null;
  description?: string | null;
  customer?: InfinitePayCustomer | null;
  redirectUrl?: string | null;
  webhookUrl?: string | null;
};

const DEFAULT_BASE_URL = 'https://api.checkout.infinitepay.io';
const CHECKOUT_NOT_CONFIGURED_MESSAGE = 'Pagamento online ainda não configurado. A Mayra concluirá manualmente.';

const clean = (value: unknown, max = 500) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const cleanUrl = (value: unknown) => {
  const text = clean(value, 1000);
  return /^https?:\/\//i.test(text) ? text : '';
};

const joinUrl = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;

const toBoolean = (value: unknown) => {
  if (typeof value !== 'string') return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
};

export const getInfinitePayConfig = () => {
  const enabled = toBoolean(process.env.INFINITEPAY_ENABLED);
  const handle = clean(process.env.INFINITEPAY_HANDLE, 120).replace(/^\$+/, '');
  const baseUrl = cleanUrl(process.env.INFINITEPAY_BASE_URL) || DEFAULT_BASE_URL;
  const webhookUrl = cleanUrl(process.env.INFINITEPAY_WEBHOOK_URL);
  const redirectUrl = cleanUrl(process.env.INFINITEPAY_REDIRECT_URL);
  const webhookSecretConfigured = Boolean(clean(process.env.INFINITEPAY_WEBHOOK_SECRET, 500));

  return {
    provider: 'infinitepay',
    enabled,
    configured: enabled && Boolean(handle),
    handle,
    baseUrl,
    webhookUrl,
    redirectUrl,
    webhookSecretConfigured,
    hasCredentials: enabled && Boolean(handle),
  };
};

export const buildOrderNsu = (prefix: string, entityId: number | string) => {
  const safePrefix = clean(prefix, 40).replace(/[^a-zA-Z0-9_-]/g, '-').toUpperCase() || 'PAYMENT';
  const safeId = String(entityId).replace(/[^a-zA-Z0-9_-]/g, '');
  return `PORTT-${safePrefix}-${safeId}`;
};

const normalizeAmountCents = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text);
  const decimal = Number(text.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(decimal)) return null;
  return Math.round(decimal * 100);
};

const pickAmount = (payload: any, keys: string[]) => {
  for (const key of keys) {
    const value = key.split('.').reduce((current, part) => current?.[part], payload);
    const cents = normalizeAmountCents(value);
    if (typeof cents === 'number' && cents > 0) return cents;
  }
  return null;
};

const firstString = (...values: any[]) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || null;

export const extractInfinitePayPaymentData = (payload: any = {}) => {
  const orderNsu = firstString(
    payload.order_nsu,
    payload.orderNsu,
    payload.externalRef,
    payload.external_ref,
    payload.reference,
    payload.payment?.order_nsu,
    payload.payment?.externalRef,
    payload.metadata?.order_nsu,
    payload.metadata?.externalRef,
  );
  const transactionNsu = firstString(
    payload.transaction_nsu,
    payload.transactionNsu,
    payload.transaction_id,
    payload.transactionId,
    payload.payment?.transaction_nsu,
    payload.payment?.transactionNsu,
    payload.payment?.transaction_id,
    payload.payment?.transactionId,
    payload.metadata?.transaction_nsu,
    payload.metadata?.transaction_id,
  );
  const slug = firstString(payload.slug, payload.invoice_slug, payload.invoiceSlug, payload.payment?.slug, payload.payment?.invoice_slug);
  const status = mapInfinitePayStatus(payload);
  const paidAmountCents = pickAmount(payload, ['paid_amount', 'paidAmount', 'amount_paid', 'payment.paid_amount', 'payment.paidAmount']);
  const amountCents = pickAmount(payload, ['amount', 'amount_cents', 'amountCents', 'payment.amount', 'payment.amount_cents', 'payment.amountCents']);
  const paymentId = Number(payload.paymentId ?? payload.payment_id ?? payload.metadata?.paymentId ?? payload.metadata?.payment_id);

  return {
    orderNsu,
    transactionNsu,
    slug,
    status,
    paidAmountCents,
    amountCents,
    paymentId: Number.isFinite(paymentId) ? paymentId : null,
    captureMethod: firstString(payload.capture_method, payload.captureMethod, payload.payment?.capture_method),
  };
};

export const mapInfinitePayStatus = (payload: any = {}) => {
  const explicit = clean(payload.status ?? payload.event ?? payload.payment?.status ?? payload.payment_status, 80).toLowerCase();
  if (payload.paid === true || payload.success === true && payload.paid === true) return 'PAID';
  if (['paid', 'approved', 'confirmed', 'completed', 'success'].includes(explicit)) return 'PAID';
  if (['cancelled', 'canceled', 'expired'].includes(explicit)) return 'CANCELLED';
  if (['failed', 'declined', 'refused', 'error'].includes(explicit)) return 'FAILED';
  if (['pending', 'created', 'waiting_payment', 'waiting'].includes(explicit)) return 'PENDING';
  if (normalizeAmountCents(payload.paid_amount ?? payload.paidAmount ?? payload.payment?.paid_amount)) return 'PAID';
  return 'UNKNOWN';
};

const sanitizeCustomer = (customer?: InfinitePayCustomer | null) => {
  if (!customer) return undefined;
  const safe: Record<string, string> = {};
  if (clean(customer.name, 120)) safe.name = clean(customer.name, 120);
  if (clean(customer.email, 180)) safe.email = clean(customer.email, 180);
  if (clean(customer.phone, 40)) safe.phone_number = clean(customer.phone, 40);
  return Object.keys(safe).length ? safe : undefined;
};

export const createCheckoutLink = async (input: CheckoutInput) => {
  const config = getInfinitePayConfig();
  const amountCents = Math.max(0, Math.round(Number(input.amountCents) || 0));

  if (!config.configured) {
    return {
      provider: config.provider,
      externalRef: input.orderNsu,
      orderNsu: input.orderNsu,
      checkoutUrl: null,
      status: 'manual_required',
      message: CHECKOUT_NOT_CONFIGURED_MESSAGE,
    };
  }

  if (amountCents <= 0) {
    return {
      provider: config.provider,
      externalRef: input.orderNsu,
      orderNsu: input.orderNsu,
      checkoutUrl: null,
      status: 'invalid_amount',
      message: 'Valor do pagamento inválido.',
    };
  }

  const payload: Record<string, any> = {
    handle: config.handle,
    order_nsu: input.orderNsu,
    redirect_url: cleanUrl(input.redirectUrl) || config.redirectUrl || undefined,
    webhook_url: cleanUrl(input.webhookUrl) || config.webhookUrl || undefined,
    items: [
      {
        quantity: 1,
        price: amountCents,
        description: clean(input.description, 180) || (input.type === 'extras' ? 'Fotos extras' : 'Reserva de ensaio'),
      },
    ],
    customer: sanitizeCustomer(input.customer),
  };

  Object.keys(payload).forEach((key) => payload[key] === undefined && delete payload[key]);

  try {
    const response = await fetch(joinUrl(config.baseUrl, '/links'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data: any = await response.json().catch(() => ({}));
    const checkoutUrl = firstString(data.url, data.checkout_url, data.checkoutUrl, data.link);
    if (!response.ok || !checkoutUrl) {
      console.error('InfinitePay checkout creation failed:', { status: response.status, hasUrl: Boolean(checkoutUrl) });
      return {
        provider: config.provider,
        externalRef: input.orderNsu,
        orderNsu: input.orderNsu,
        checkoutUrl: null,
        status: 'provider_error',
        message: 'Não foi possível criar o checkout InfinitePay agora. O pagamento permanece PENDING.',
      };
    }

    return {
      provider: config.provider,
      externalRef: input.orderNsu,
      orderNsu: input.orderNsu,
      checkoutUrl,
      status: 'checkout_created',
      message: 'Checkout InfinitePay criado. Aguardando confirmação segura do pagamento.',
      slug: firstString(data.slug, data.invoice_slug, data.invoiceSlug),
    };
  } catch (error) {
    console.error('InfinitePay checkout request error:', error instanceof Error ? error.message : 'unknown_error');
    return {
      provider: config.provider,
      externalRef: input.orderNsu,
      orderNsu: input.orderNsu,
      checkoutUrl: null,
      status: 'provider_error',
      message: 'Não foi possível criar o checkout InfinitePay agora. O pagamento permanece PENDING.',
    };
  }
};

export const createInfinitePayCheckout = async (input: LegacyCheckoutInput) => {
  const type = input.orderId ? 'extras' : 'contract';
  const orderNsu = input.orderNsu || buildOrderNsu(type === 'extras' ? 'EXTRAS' : 'CONTRACT', input.paymentId);
  return createCheckoutLink({
    type,
    amountCents: input.amountCents,
    orderNsu,
    description:
      input.description ||
      (type === 'extras' ? `Fotos extras - pedido ${input.orderId}` : `Reserva de ensaio - contrato ${input.contractId}`),
    customer: input.customer,
    redirectUrl: input.redirectUrl,
    webhookUrl: input.webhookUrl,
  });
};

export const checkPaymentStatus = async (input: { orderNsu?: string | null; transactionNsu?: string | null; slug?: string | null }) => {
  const config = getInfinitePayConfig();
  const orderNsu = clean(input.orderNsu, 180);
  if (!config.configured || !orderNsu) {
    return { provider: config.provider, configured: config.configured, checked: false, status: 'UNKNOWN', payload: null };
  }

  try {
    const response = await fetch(joinUrl(config.baseUrl, '/payment_check'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handle: config.handle,
        order_nsu: orderNsu,
        ...(clean(input.transactionNsu, 180) ? { transaction_nsu: clean(input.transactionNsu, 180) } : {}),
        ...(clean(input.slug, 180) ? { slug: clean(input.slug, 180) } : {}),
      }),
    });
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('InfinitePay payment_check failed:', { status: response.status, orderNsuSuffix: orderNsu.slice(-8) });
      return { provider: config.provider, configured: true, checked: false, status: 'UNKNOWN', payload };
    }
    return { provider: config.provider, configured: true, checked: true, status: mapInfinitePayStatus(payload), payload };
  } catch (error) {
    console.error('InfinitePay payment_check error:', error instanceof Error ? error.message : 'unknown_error');
    return { provider: config.provider, configured: true, checked: false, status: 'UNKNOWN', payload: null };
  }
};

const safeCompare = (received: string, expected: string) => {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const validateWebhookPayload = (payload: any, headers: Record<string, any> = {}, query: Record<string, any> = {}) => {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, status: 400, message: 'Webhook InfinitePay vazio ou inválido.', secretConfigured: false };
  }
  const data = extractInfinitePayPaymentData(payload);
  if (!data.orderNsu && !data.paymentId) {
    return { ok: false, status: 400, message: 'Webhook InfinitePay sem identificador forte.', secretConfigured: false };
  }

  const expected = clean(process.env.INFINITEPAY_WEBHOOK_SECRET, 500);
  const received = firstString(
    headers['x-infinitepay-webhook-secret'],
    headers['x-webhook-secret'],
    headers['x-infinitepay-signature'],
    query.secret,
  );
  if (expected && (!received || !safeCompare(received, expected))) {
    return { ok: false, status: 503, message: 'Webhook InfinitePay não autorizado.', secretConfigured: true };
  }

  return { ok: true, status: 200, message: 'OK', secretConfigured: Boolean(expected), data };
};

export const isInfinitePayWebhookAuthorized = (secret: string | undefined) => {
  const expected = clean(process.env.INFINITEPAY_WEBHOOK_SECRET, 500);
  if (!expected || !secret) return false;
  return safeCompare(secret, expected);
};
