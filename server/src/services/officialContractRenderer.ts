import { officialContacts } from '../config/officialContacts.js';
import { isPortfolioSessionQuote } from './portfolioSession.js';
import { formatCep, formatCpf, formatPhone, formatRg, sanitizePdfText } from '../lib/brDocuments.js';

export const OFFICIAL_CONTRACT_SERVICE = 'SERVICE_CONTRACT';
export const OFFICIAL_CONTRACT_SERVICE_MINOR = 'SERVICE_CONTRACT_MINOR';
export const OFFICIAL_CONTRACT_PORTFOLIO = 'PORTFOLIO_SESSION_CONTRACT';

export type OfficialContractType =
  | typeof OFFICIAL_CONTRACT_SERVICE
  | typeof OFFICIAL_CONTRACT_SERVICE_MINOR
  | typeof OFFICIAL_CONTRACT_PORTFOLIO;

const PAYMENT_PIX_CASH = 'PIX à vista — 5% de desconto';
const PAYMENT_PIX_SPLIT = 'PIX parcelado — 50% + 50%';
const PAYMENT_CREDIT_CARD = 'Cartão de crédito — valor total na reserva';
const SERVICE_EXTRA_PHOTO_PRICE_CENTS = 4000;
const PORTFOLIO_EXTRA_PHOTO_PRICE_CENTS = 3000;

const money = (cents: any, currency = 'BRL') => {
  const safe = Math.max(0, Math.round(Number(cents || 0)));
  if (currency === 'BRL') return (safe / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return `${currency} ${(safe / 100).toFixed(2)}`;
};

const normalize = (value: any) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const clean = (value: any, fallback = 'A definir') => {
  const text = sanitizePdfText(value);
  if (!text) return fallback;
  const digits = text.replace(/\D/g, '');
  if (/(^|\s)example\.com\b/i.test(text)) return fallback;
  if (/^testemunha da (cliente|mayra|contratante|fotografa|fotógrafa)$/i.test(normalize(text))) return fallback;
  if (digits.length >= 5 && /^0+$/.test(digits)) return fallback;
  return text;
};

const optional = (value: any) => clean(value, '');

const escapeHtml = (value: any) =>
  sanitizePdfText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatDate = (value: any, fallback = 'A definir') => {
  const text = optional(value);
  if (!text) return fallback;
  const date = new Date(`${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleDateString('pt-BR');
};

const formatCepInText = (value: any) =>
  sanitizePdfText(value).replace(/\b(\d{5})[-.\s]?(\d{3})\b/g, '$1-$2');

const fullAddress = (address: any = {}) =>
  optional(
    formatCepInText(address.fullAddress) ||
      [address.street, address.number, address.complement, address.neighborhood, address.city, address.state, address.zipCode ? `CEP ${formatCep(address.zipCode) || address.zipCode}` : '']
        .filter(Boolean)
        .join(', '),
  );

const responseFromQuote = (quote: any = {}) => {
  const leadData = quote?.lead?.data && typeof quote.lead.data === 'object' ? quote.lead.data : {};
  const byQuote = quote?.id ? leadData?.contractForms?.[String(quote.id)] : null;
  return byQuote || leadData.contractFormResponse || leadData.portfolioSessionFormResponse || {};
};

const hasYes = (value: any) => {
  const text = normalize(value);
  return text === 'sim' || text.startsWith('sim ') || text.includes('autorizo') || text.includes('autorizado');
};

const parseMoneyCents = (value: any) => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const text = optional(value);
  if (!text) return 0;
  const parsed = Number(text.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
};

const inferPaymentMethod = (payment: any = {}, service: any = {}) => {
  const text = normalize([payment.method, service.paymentMethod, payment.conditions, service.paymentConditions].filter(Boolean).join(' '));
  const remaining = parseMoneyCents(payment.remainingValue || service.remainingValue);
  const discount = parseMoneyCents(payment.discountValue || service.discountValue);
  if (text.includes('cartao') || text.includes('credito')) return PAYMENT_CREDIT_CARD;
  if (text.includes('parcelado') || text.includes('50') || text.includes('dividido') || remaining > 0) return PAYMENT_PIX_SPLIT;
  if (text.includes('vista') || discount > 0) return PAYMENT_PIX_CASH;
  if (text.includes('pix')) return PAYMENT_PIX_SPLIT;
  return optional(payment.method || service.paymentMethod);
};

const paymentPlan = (quote: any, payment: any, service: any) => {
  const currency = quote?.currency || 'BRL';
  const originalCents = parseMoneyCents(payment.originalValue || service.originalValue || service.approvedValue) || Number(quote?.totalCents || 0);
  const method = inferPaymentMethod(payment, service);
  const normalized = normalize(method);
  const isCash = normalized.includes('vista');
  const isCard = normalized.includes('cartao') || normalized.includes('credito');
  const isSplit = normalized.includes('parcelado') || normalized.includes('50') || (!isCash && !isCard);
  const discountCents = isCash ? Math.round(originalCents * 0.05) : parseMoneyCents(payment.discountValue || service.discountValue);
  const finalCents = Math.max(0, originalCents - Math.max(0, discountCents));
  const reservationCents = isSplit ? Math.round(finalCents / 2) : finalCents;
  const remainingCents = isSplit ? Math.max(0, finalCents - reservationCents) : 0;
  const conditions = isCash
    ? 'Pagamento integral via Pix à vista, com desconto, no ato da reserva. Restante R$ 0,00.'
    : isCard
      ? 'Pagamento no cartão de crédito no valor total do serviço no ato da reserva. Restante R$ 0,00, salvo condição diferente expressamente acordada.'
      : 'Pagamento dividido em 50% no ato do agendamento/assinatura do contrato e 50% restantes até 24h antes do ensaio.';
  return {
    method: method || (isCard ? PAYMENT_CREDIT_CARD : isCash ? PAYMENT_PIX_CASH : PAYMENT_PIX_SPLIT),
    originalValue: payment.originalValue || service.originalValue || money(originalCents, currency),
    discountValue: discountCents ? money(discountCents, currency) : '',
    finalValue: payment.totalValue || service.approvedValue || money(finalCents, currency),
    reservationValue: payment.reservationValue || service.reservationValue || money(reservationCents, currency),
    remainingValue: payment.remainingValue || service.remainingValue || money(remainingCents, currency),
    conditions: payment.conditions || service.paymentConditions || conditions,
  };
};

const extraPhotoCandidateFrom = (value: any, source: string, currency = 'BRL') => {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return { value: money(value, currency), source };
  const text = optional(value);
  if (!text) return null;
  const cents = parseMoneyCents(text);
  if (cents > 0) return { value: money(cents, currency), source };
  if (/\d/.test(text) && /r\$|real|reais|,/i.test(text)) return { value: text, source };
  return null;
};

const extraPhotoFromExtras = (extras: any, source: string, currency = 'BRL') => {
  const list = Array.isArray(extras) ? extras : [];
  const item = list.find((entry: any) => {
    const key = normalize(entry?.key);
    const name = normalize(entry?.name || entry?.label || entry?.title);
    return key === 'extra_photo' || key === 'foto_extra' || name.includes('foto adicional') || name.includes('foto extra');
  });
  if (!item) return null;
  return extraPhotoCandidateFrom(item.priceCents ?? item.valueCents ?? item.amountCents ?? item.price ?? item.value, source, currency);
};

const resolveExtraPhotoPrice = (quote: any = {}, response: any = {}, service: any = {}, pkg: any = {}, contract?: any) => {
  const currency = quote?.currency || 'BRL';
  const gallery = contract?.gallery || {};
  const portfolio = isPortfolioSessionQuote(quote) || response?.contractType === OFFICIAL_CONTRACT_PORTFOLIO;
  const candidates = [
    extraPhotoCandidateFrom(gallery.extraPhotoPriceCents, 'galeria', currency),
    extraPhotoCandidateFrom(service.extraPhotoPriceCents ?? service.extraPhotoValueCents ?? service.extraPhotoCents, 'formulario', currency),
    extraPhotoCandidateFrom(service.extraPhotoPrice ?? service.extraPhotoValue ?? service.extraPhotoAmount, 'formulario', currency),
    extraPhotoCandidateFrom(response.extraPhotoPriceCents ?? response.extraPhotoValueCents, 'formulario', currency),
    extraPhotoCandidateFrom(response.extraPhotoPrice ?? response.extraPhotoValue, 'formulario', currency),
    extraPhotoCandidateFrom(pkg.extraPhotoPriceCents ?? pkg.extraPhotoValueCents ?? pkg.extraPhotoCents, 'pacote', currency),
    extraPhotoCandidateFrom(pkg.extraPhotoPrice ?? pkg.extraPhotoValue ?? pkg.extraPhotoAmount, 'pacote', currency),
    extraPhotoFromExtras(pkg.extras, 'pacote', currency),
    extraPhotoFromExtras(quote?.commercialSnapshot?.extras, 'configuracao', currency),
    extraPhotoFromExtras(quote?.commercialSnapshot?.settings?.extras, 'configuracao', currency),
  ].filter(Boolean) as Array<{ value: string; source: string }>;
  return candidates[0] ?? {
    value: money(portfolio ? PORTFOLIO_EXTRA_PHOTO_PRICE_CENTS : SERVICE_EXTRA_PHOTO_PRICE_CENTS, currency),
    source: portfolio ? 'padrao_portfolio' : 'padrao_servico',
  };
};

const mayraWitness = (response: any = {}) => {
  const source = response.signers?.mayraWitness || response.mayraWitness || {};
  return {
    name: optional(source.name || source.fullName || process.env.ZAPSIGN_MAYRA_WITNESS_NAME || process.env.MAYRA_WITNESS_NAME),
    cpf: optional(formatCpf(source.cpf || process.env.ZAPSIGN_MAYRA_WITNESS_CPF || process.env.MAYRA_WITNESS_CPF) || source.cpf || process.env.ZAPSIGN_MAYRA_WITNESS_CPF || process.env.MAYRA_WITNESS_CPF),
    email: optional(source.email || process.env.ZAPSIGN_MAYRA_WITNESS_EMAIL || process.env.MAYRA_WITNESS_EMAIL),
  };
};

const contractAcceptanceTexts: Record<string, Record<string, string>> = {
  budgetConsent: {
    packageAware: 'A CONTRATANTE declara estar ciente do pacote contratado aprovado para este contrato.',
    photosAware: 'A CONTRATANTE confirma estar ciente da quantidade de fotos inclusas no pacote contratado.',
    reserveAware: 'A CONTRATANTE confirma estar ciente da condição de pagamento escolhida, incluindo valor pago no ato da reserva e eventual valor restante.',
    dateConfirmationAware: 'A CONTRATANTE confirma estar ciente de que a data somente será oficialmente confirmada após contrato assinado e pagamento confirmado.',
  },
  agendaDeliveryConsent: {
    temporaryReservationAware: 'A CONTRATANTE declara estar ciente de que a data escolhida ficará apenas pré-reservada até a assinatura do contrato e confirmação do pagamento.',
    dateReleaseAware: 'A CONTRATANTE declara estar ciente de que a data poderá ser liberada caso o contrato e/ou pagamento não sejam concluídos dentro do prazo informado.',
    selectionGalleryAware: 'A CONTRATANTE declara estar ciente de que a seleção das fotos será feita em galeria de escolha.',
    deliveryDeadlineAware: 'A CONTRATANTE confirma estar ciente de que o prazo de entrega é contado em dias úteis após a seleção das fotos.',
    onlineDeliveryAware: 'A CONTRATANTE declara estar ciente de que as fotos finais serão entregues em galeria online/link privado.',
  },
  finalConsent: {
    truthfulData: 'A CONTRATANTE confirma que os dados informados no formulário são verdadeiros.',
    contractUse: 'A CONTRATANTE autoriza o uso dos dados informados para elaboração do contrato de prestação de serviços fotográficos.',
    dataProcessing: 'A CONTRATANTE autoriza o tratamento dos dados pessoais para fins contratuais.',
    contractGenerationAware: 'A CONTRATANTE declara estar ciente de que o contrato será gerado com base nas informações preenchidas neste formulário.',
    adminApprovalAware: 'A CONTRATANTE declara estar ciente de que o contrato será enviado para revisão/assinatura somente após aprovação da fotógrafa.',
    privacyPolicy: 'A CONTRATANTE declara que leu e aceitou a Política de Privacidade.',
  },
};

const portfolioConsentTexts: Record<string, string> = {
  truthfulData: 'A MODELO confirma que os dados informados são verdadeiros.',
  privacyAccepted: 'A MODELO declara que leu e aceitou a Política de Privacidade.',
  dataTreatmentAccepted: 'A MODELO autoriza o tratamento dos dados para elaboração e execução do contrato.',
  portfolioSessionAware: 'A MODELO declara estar ciente de que este é um Ensaio de Portfólio.',
  noCacheAware: 'A MODELO declara estar ciente de que não há cachê ou remuneração financeira.',
  includedPhotosAware: 'A MODELO declara estar ciente da quantidade de fotos editadas inclusas.',
  extrasAware: 'A MODELO declara estar ciente de que fotos extras são opcionais e cobradas à parte.',
  imageUseAuthorization: 'A MODELO autoriza o uso de imagem conforme as condições do contrato.',
  privateGalleryAware: 'A MODELO declara estar ciente de que a seleção será feita por galeria privada.',
  noPreviewDownloadAware: 'A MODELO declara estar ciente de que previews/provas não podem ser baixados, editados, printados ou publicados sem autorização.',
  contractReviewAware: 'A MODELO declara estar ciente de que o contrato será revisado pela Mayra antes da assinatura.',
  portfolioSessionTermsAccepted: 'A MODELO aceita as condições do Ensaio de Portfólio.',
};

const acceptanceItemsFrom = (response: any = {}) => {
  const logged = Array.isArray(response.acceptanceLog?.items)
    ? response.acceptanceLog.items.map((item: any) => optional(item?.text)).filter(Boolean)
    : [];
  const fromContractForm = Object.entries(contractAcceptanceTexts).flatMap(([group, items]) =>
    Object.entries(items).flatMap(([key, text]) => response?.[group]?.[key] ? [text] : []),
  );
  const fromPortfolio = Object.entries(portfolioConsentTexts).flatMap(([key, text]) => response?.consents?.[key] ? [text] : []);
  return Array.from(new Set([...logged, ...fromContractForm, ...fromPortfolio]));
};

const context = (quote: any = {}, contract?: any) => {
  const response = responseFromQuote(quote);
  const personal = response.personalData || {};
  const contact = response.contactData || {};
  const address = response.addressData || {};
  const service = response.serviceConfirmation || response.serviceData || {};
  const payment = response.paymentData || {};
  const image = response.imageUseConsent || {};
  const minor = response.minorData || {};
  const witness = response.witnessData || {};
  const pkg = response.packageSnapshot || service.packageSnapshot || quote.selectedPackageSnapshot || quote.commercialSnapshot?.packageSnapshot || {};
  const gallery = contract?.gallery || {};
  const item = (quote.items || []).find((i: any) => i.isSelected !== false) || quote.items?.[0] || {};
  const plan = paymentPlan(quote, payment, service);
  const includedPhotos = clean(service.photosIncluded || pkg.photosIncluded || response.includedPhotosCount || item.quantity, 'Conforme pacote contratado');
  const extraPhotoPriceResolution = resolveExtraPhotoPrice(quote, response, service, pkg, contract);
  const extraPhotoPrice = extraPhotoPriceResolution?.value ?? 'conforme valor exibido no pacote/galeria';
  return {
    contractId: contract?.id ?? 'rascunho',
    quoteId: quote?.id ?? 'rascunho',
    generatedAt: clean(response.generatedAt || response.acceptanceLog?.generatedAt, new Date().toLocaleDateString('pt-BR')),
    clientName: clean(personal.fullName || quote.client?.name || quote.lead?.name),
    clientCpf: clean(formatCpf(personal.cpf) || personal.cpf),
    clientRg: clean(formatRg(personal.rg) || personal.rg),
    clientBirthDate: formatDate(personal.birthDate),
    clientCivilStatus: clean(personal.civilStatus || personal.maritalStatus),
    clientProfession: clean(personal.profession),
    clientNationality: clean(personal.nationality, 'brasileira'),
    clientAddress: clean(fullAddress(address)),
    clientPhone: clean(formatPhone(contact.phone || contact.whatsapp || quote.client?.phone || quote.lead?.phone) || contact.phone || contact.whatsapp || quote.client?.phone || quote.lead?.phone),
    clientEmail: clean(contact.email || quote.client?.email || quote.lead?.email),
    clientInstagram: clean(contact.instagram, 'Não informado'),
    packageName: clean(service.packageName || pkg.packageName || pkg.name || item.name),
    serviceType: clean(service.serviceType || pkg.category || 'Ensaio fotográfico'),
    serviceLocation: clean(service.location || service.local, 'Local a definir conforme agenda'),
    serviceAddress: clean(service.locationAddress || service.location || service.local, 'Endereço a definir conforme agenda'),
    serviceSchedule: clean([formatDate(service.desiredDate, ''), service.desiredPeriod, service.desiredTime].filter(Boolean).join(' - '), 'Data e horário serão escolhidos posteriormente em link privado enviado pela Mayra, conforme disponibilidade de agenda.'),
    photosIncluded: includedPhotos,
    peopleCount: clean(service.peopleCount, 'Não informado'),
    photographedNames: clean(service.photographedNames || service.peopleNames, 'Não informado'),
    objective: clean(service.objective, 'Não informado'),
    observations: clean(service.observations, 'Não informado'),
    extras: clean([service.extraPhotos ? `Fotos extras: ${service.extraPhotos}` : '', service.extraHours ? `Horas extras: ${service.extraHours}` : ''].filter(Boolean).join(' · '), 'Conforme condições do pacote aprovado.'),
    extraPhotoPrice,
    extraPhotoPriceSource: extraPhotoPriceResolution?.source ?? null,
    extraPhotoPriceKnown: Boolean(extraPhotoPriceResolution),
    plan,
    imageAuthorization: clean(image.authorization, 'Não informado'),
    imageAuthorized: hasYes(image.authorization),
    instagramTag: clean(image.instagramTag, 'Não informado'),
    tagInstagram: clean(image.tagInstagram, 'Não informado'),
    hasMinor: hasYes(minor.hasMinors),
    minorName: clean(minor.minorName),
    minorBirthDate: formatDate(minor.minorBirthDate),
    minorRg: clean(formatRg(minor.minorRg || minor.rg) || minor.minorRg || minor.rg, 'Não informado'),
    legalGuardianName: clean(minor.legalGuardianName || personal.fullName || quote.client?.name || quote.lead?.name),
    legalGuardianCpf: clean(formatCpf(minor.legalGuardianCpf || personal.cpf) || minor.legalGuardianCpf || personal.cpf),
    legalGuardianRg: clean(formatRg(minor.legalGuardianRg || personal.rg) || minor.legalGuardianRg || personal.rg),
    legalGuardianRelationship: clean(minor.relationship),
    legalGuardianPhone: clean(formatPhone(minor.legalGuardianPhone || contact.phone || contact.whatsapp) || minor.legalGuardianPhone || contact.phone || contact.whatsapp),
    legalGuardianEmail: clean(minor.legalGuardianEmail || contact.email),
    minorImageAuthorization: clean(minor.minorImageAuthorization || minor.imageUseAuthorization || image.authorization, 'Não informado'),
    minorImageAuthorized: hasYes(minor.minorImageAuthorization || minor.imageUseAuthorization || image.authorization),
    guardianAttendanceAware: hasYes(minor.guardianAttendanceAware || minor.responsibleAttendanceAware)
      ? 'A CONTRATANTE / RESPONSÁVEL LEGAL declara estar ciente de que deverá acompanhar o(a) menor durante todo o ensaio, quando aplicável.'
      : clean(minor.guardianAttendanceAware || minor.responsibleAttendanceAware, 'A CONTRATANTE / RESPONSÁVEL LEGAL deverá acompanhar o(a) menor durante todo o ensaio, quando aplicável.'),
    witnessName: optional(witness.fullName || witness.name),
    witnessCpf: optional(formatCpf(witness.cpf) || witness.cpf),
    witnessEmail: optional(witness.email),
    mayraWitness: mayraWitness(response),
    acceptanceItems: acceptanceItemsFrom(response),
    acceptedAt: clean(response.acceptanceLog?.acceptedAt || response.submittedAt, 'Não registrado'),
    clientNotes: clean(response.clientNotes, 'Nenhuma observação adicional informada.'),
    portfolioResponse: response,
    gallery,
  };
};

const page = (title: string, body: string) => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color:#151515; background:#f6f3ef; margin:0; padding:0; }
  .page { max-width: 920px; margin: 0 auto; background:#fff; padding: 56px 64px; box-shadow: 0 30px 80px rgba(0,0,0,.08); }
  h1 { margin:0 0 18px; text-align:center; font-size:23px; line-height:1.3; text-transform:uppercase; }
  h2 { margin:30px 0 12px; font-size:15px; text-transform:uppercase; letter-spacing:.03em; }
  p, li { font-size:13.5px; line-height:1.75; }
  .meta { color:#555; text-align:center; font-size:12px; margin-bottom:24px; }
  .box { border:1px solid #ddd; border-radius:8px; padding:14px 16px; margin:16px 0; background:#fbfaf8; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 18px; }
  .signatures { display:grid; grid-template-columns:1fr 1fr; gap:52px; margin-top:58px; text-align:center; }
  .line { border-top:1px solid #222; padding-top:10px; }
  @media (max-width: 720px) { .page { padding: 36px 24px; } .grid, .signatures { grid-template-columns:1fr; } }
</style></head><body><div class="page">${body}</div></body></html>`;

const dataBox = (c: ReturnType<typeof context>, includeMinor = false) => `
<div class="box grid">
  <p><strong>Pacote contratado:</strong> ${escapeHtml(c.packageName)}</p>
  <p><strong>Tipo de serviço:</strong> ${escapeHtml(c.serviceType)}</p>
  <p><strong>Local:</strong> ${escapeHtml(c.serviceLocation)}</p>
  <p><strong>Endereço do local:</strong> ${escapeHtml(c.serviceAddress)}</p>
  <p><strong>Data e horário:</strong> ${escapeHtml(c.serviceSchedule)}</p>
  <p><strong>Número de fotos:</strong> ${escapeHtml(c.photosIncluded)}</p>
  <p><strong>Quantidade de pessoas fotografadas:</strong> ${escapeHtml(c.peopleCount)}</p>
  <p><strong>Pessoas fotografadas:</strong> ${escapeHtml(c.photographedNames)}</p>
  <p><strong>Objetivo:</strong> ${escapeHtml(c.objective)}</p>
  <p><strong>Condições adicionais:</strong> ${escapeHtml(c.extras)}</p>
  <p><strong>Observações importantes:</strong> ${escapeHtml(c.observations)}</p>
  ${includeMinor ? `<p><strong>Menor fotografado(a):</strong> ${escapeHtml(c.minorName)}</p><p><strong>Responsável legal:</strong> ${escapeHtml(c.legalGuardianName)} (${escapeHtml(c.legalGuardianRelationship)})</p>` : ''}
</div>`;

const paymentBlock = (c: ReturnType<typeof context>) => `
<p>O valor original do pacote contratado é de <strong>${escapeHtml(c.plan.originalValue)}</strong>.</p>
${c.plan.discountValue ? `<p>Desconto aplicado: <strong>${escapeHtml(c.plan.discountValue)}</strong>.</p>` : ''}
<p>O valor final do presente contrato é de <strong>${escapeHtml(c.plan.finalValue)}</strong>, conforme pacote contratado.</p>
<p>Forma de pagamento escolhida: <strong>${escapeHtml(c.plan.method)}</strong>.</p>
<p>Valor de reserva/sinal ou pagamento no ato da reserva: <strong>${escapeHtml(c.plan.reservationValue)}</strong>.</p>
<p>Valor restante: <strong>${escapeHtml(c.plan.remainingValue)}</strong>.</p>
<p>Condição acordada: ${escapeHtml(c.plan.conditions)}</p>
<p>${c.extraPhotoPriceKnown
  ? `Fotos extras: ${escapeHtml(c.extraPhotoPrice)} por foto adicional, a ser pago no ato da solicitação.`
  : 'Fotos extras: conforme valor exibido no pacote/galeria, a ser pago no ato da solicitação.'}</p>
<p>No caso de ensaios em estúdio, o valor da locação será de total responsabilidade do CONTRATANTE, salvo condição expressamente incluída no pacote, devendo ser integralmente pago no ato da reserva, observadas as regras de cancelamento e reembolso previstas neste contrato.</p>
<p>Para ensaios agendados em estúdio, o cancelamento até 10 (dez) dias anteriores à data do ensaio dará direito à devolução total de 100% do valor pago pela locação, com prazo de reembolso de até 30 (trinta) dias contados da formalização do cancelamento; o cancelamento com antecedência inferior a 10 (dez) dias implicará retenção de 50% do valor total da locação; e o cancelamento realizado com até 72 (setenta e duas) horas de antecedência ou o não comparecimento implicará pagamento integral da locação, sem direito a reembolso. Essas condições não se aplicam aos casos de caso fortuito ou força maior devidamente comprovados.</p>
<p>A data somente será considerada reservada após a confirmação do pagamento do sinal, assinatura do contrato e cumprimento das condições acordadas.</p>
<p>O não pagamento do valor restante dentro do prazo implicará no cancelamento automático do ensaio, sem obrigação de reagendamento por parte da CONTRATADA.</p>
<p>Caso o ensaio ultrapasse o tempo contratado, será cobrada hora extra: hora extra da fotógrafa, R$ 200,00 por hora adicional iniciada; hora extra do estúdio Goma Oficina - Anhangabaú/SP, R$ 100,00 por hora adicional iniciada. A cobrança da hora extra do estúdio seguirá as regras e disponibilidade do espaço contratado.</p>`;

const imageUseBlock = (c: ReturnType<typeof context>, minor = false) => {
  const isAuthorized = minor ? c.minorImageAuthorized : c.imageAuthorized;
  if (!isAuthorized) {
    return `<p>${minor ? 'A CONTRATANTE / RESPONSÁVEL LEGAL não autorizou o uso público ou comercial das imagens do(a) menor.' : 'A CONTRATANTE não autorizou o uso público ou comercial de sua imagem.'} A CONTRATADA compromete-se a não publicar ou divulgar as imagens em portfólio, redes sociais, website, materiais de divulgação, anúncios, campanhas ou meios físicos/digitais, salvo mediante autorização posterior, livre, expressa e por escrito. Esta recusa não altera os direitos autorais da CONTRATADA sobre as fotografias produzidas nem as demais cláusulas essenciais deste contrato.</p>`;
  }
  return `<p>${minor ? 'A CONTRATANTE / RESPONSÁVEL LEGAL autoriza, de forma livre, expressa e específica, a utilização da imagem do(a) menor captada durante o ensaio fotográfico realizado pela CONTRATADA.' : 'O CONTRATANTE autoriza, de forma livre, expressa e irrevogável, a utilização de sua imagem captada durante o ensaio fotográfico realizado pela CONTRATADA.'}</p>
<p>A autorização abrange o uso das imagens para fins institucionais, publicitários, promocionais e comerciais, podendo ser utilizadas em portfólio físico e digital, redes sociais, website, materiais de divulgação, anúncios e campanhas publicitárias.</p>
<p>A presente autorização é concedida a título gratuito, sem qualquer ônus, não sendo devida ao CONTRATANTE qualquer remuneração, compensação ou participação financeira pelo uso das imagens.</p>
<p>O uso das imagens poderá ocorrer por prazo indeterminado, em território nacional e internacional, sem limitação de quantidade de exibições.</p>
<p>A CONTRATADA compromete-se a utilizar as imagens de forma ética, respeitando a dignidade, honra e reputação ${minor ? 'do(a) menor fotografado(a)' : 'do CONTRATANTE'}.</p>
<p>A autorização ou recusa de uso de imagem não altera os direitos autorais da CONTRATADA sobre as fotografias produzidas, nem as demais condições de uso, entrega, edição e proteção das imagens previstas neste contrato.</p>
<p>Caso ${minor ? 'a CONTRATANTE / RESPONSÁVEL LEGAL' : 'o CONTRATANTE'} não autorize o uso de sua imagem, deverá manifestar sua recusa por escrito antes da realização do ensaio.</p>
<p>A presente autorização é concedida em caráter definitivo, não podendo ser revogada após a realização do ensaio, ressalvados os casos previstos em lei.</p>`;
};

const commonStrongClauses = (c: ReturnType<typeof context>) => `
<h2>CLÁUSULA TERCEIRA - REAGENDAMENTO E CONDIÇÕES CLIMÁTICAS</h2>
<ol type="I">
  <li>O reagendamento poderá ser realizado uma única vez, mediante aviso prévio mínimo de 10 (dez) dias úteis.</li>
  <li>Cancelamentos fora desse prazo implicam na perda dos valores pagos.</li>
  <li>Em caso de condições climáticas desfavoráveis, como chuva, vento forte ou qualquer situação que comprometa a qualidade ou segurança do ensaio, a CONTRATADA poderá reagendar o ensaio sem custos adicionais.</li>
  <li>Caso o CONTRATANTE opte por manter a realização do ensaio mesmo diante de previsão de condições climáticas desfavoráveis, o ensaio será realizado normalmente, não sendo possível solicitação de reagendamento posterior com base nessas condições.</li>
</ol>

<h2>CLÁUSULA QUARTA - RESPONSABILIDADES DA CONTRATADA</h2>
<p>A CONTRATADA compromete-se a comparecer no local, data e horário agendados, utilizar equipamentos adequados e executar o serviço com qualidade profissional.</p>
<ol type="I">
  <li>conduzir o ensaio de acordo com seu padrão técnico, artístico e autoral;</li>
  <li>realizar a captação, curadoria, seleção técnica, edição e entrega das imagens finais dentro das condições contratadas;</li>
  <li>orientar o CONTRATANTE durante o ensaio quanto à direção, poses, enquadramento e dinâmica de execução;</li>
  <li>preservar a integridade dos arquivos produzidos até a entrega final, observadas limitações técnicas e eventos de caso fortuito ou força maior;</li>
  <li>comunicar, com a maior brevidade possível, eventual impossibilidade de execução por motivo justificado.</li>
</ol>
<p>A CONTRATADA não se responsabiliza por quaisquer situações alheias à sua atuação direta que possam interferir no resultado final do ensaio, incluindo, mas não se limitando a:</p>
<ol type="I">
  <li>interferência de terceiros no local;</li>
  <li>condições inadequadas do ambiente escolhido;</li>
  <li>atraso ou não comparecimento de profissionais contratados pelo CONTRATANTE;</li>
  <li>falhas relacionadas à produção do CONTRATANTE, como vestuário, maquiagem ou acessórios;</li>
  <li>restrições ou impedimentos impostos pelo local da realização do ensaio.</li>
</ol>
<p>Em caso de falha grave no equipamento da CONTRATADA que impeça a realização do ensaio, será devolvido o valor pago, sem prejuízo das disposições previstas neste contrato.</p>

<h2>CLÁUSULA QUINTA - OBRIGAÇÕES DO CONTRATANTE</h2>
<p>O CONTRATANTE compromete-se a comparecer no local, data e horário agendados, estar devidamente preparado para o ensaio, incluindo roupas, maquiagem, acessórios e demais itens necessários, e seguir as orientações da CONTRATADA durante a realização do ensaio.</p>
<ol type="I">
  <li>O atraso do CONTRATANTE superior a 15 (quinze) minutos implicará na redução proporcional do tempo total do ensaio, sem extensão do horário, compensação ou reembolso.</li>
  <li>O horário do ensaio é contado a partir do horário previamente agendado, independentemente do horário de chegada do CONTRATANTE.</li>
  <li>O não comparecimento do CONTRATANTE no dia e horário agendados será considerado desistência, não havendo devolução dos valores pagos.</li>
  <li>O CONTRATANTE é responsável por autorizações para realização do ensaio em locais privados e pagamento de taxas, ingressos, locações ou quaisquer custos adicionais relacionados ao local escolhido.</li>
  <li>O CONTRATANTE deverá informar previamente qualquer restrição de acesso, regra do local, limitação física, necessidade específica, condição de saúde ou circunstância relevante que possa afetar a realização do ensaio.</li>
  <li>O CONTRATANTE deverá respeitar a direção artística da CONTRATADA e evitar interferências que prejudiquem a execução técnica, estética ou operacional do serviço.</li>
</ol>
<p>Para ensaios agendados em estúdio, o CONTRATANTE deverá efetuar o pagamento integral do valor da locação no ato da reserva da data, ficando ciente das condições de cancelamento, retenção e reembolso previstas neste contrato. Os prazos serão contados sempre em dias corridos e a solicitação de cancelamento deverá ser realizada por escrito, pelos canais oficiais de comunicação da CONTRATADA.</p>

<h2>CLÁUSULA SEXTA - CONDIÇÕES DE EXECUÇÃO</h2>
<p>A CONTRATADA poderá interromper ou cancelar o ensaio caso identifique situações que comprometam sua segurança, sua integridade física ou moral, ou condições adequadas de trabalho. Nestes casos, não haverá devolução dos valores pagos quando a interrupção decorrer de conduta, omissão, atraso, falta de autorização ou situação provocada pelo CONTRATANTE ou por terceiros sob sua responsabilidade.</p>
<ol type="I">
  <li>A execução do ensaio dependerá de condições mínimas de segurança, acesso, iluminação, circulação, autorização do local e disponibilidade operacional.</li>
  <li>A CONTRATADA poderá ajustar poses, locações, enquadramentos, direção, sequência de fotos e dinâmica do ensaio conforme sua avaliação técnica e artística.</li>
  <li>A CONTRATADA poderá se recusar a executar imagens que considere ofensivas, inseguras, ilegais, vexatórias, incompatíveis com sua linguagem artística ou prejudiciais à dignidade de qualquer pessoa fotografada.</li>
  <li>Alterações de local, horário, briefing, número de pessoas fotografadas ou escopo do ensaio dependerão de disponibilidade e aprovação prévia da CONTRATADA.</li>
  <li>O tempo de ensaio será contado a partir do horário previamente agendado, independentemente de atrasos, preparações ou ajustes de produção sob responsabilidade do CONTRATANTE.</li>
</ol>

<h2>CLÁUSULA SÉTIMA - PRAZOS DE ENTREGA</h2>
<p>Os prazos serão contados em dias úteis, excluindo-se sábados, domingos e feriados.</p>
<ol type="I">
  <li>as fotos prévias serão enviadas em até 1 (um) dia útil após a realização do ensaio;</li>
  <li>as fotos finais editadas serão entregues em até 5 (cinco) dias úteis após a seleção realizada pelo CONTRATANTE;</li>
  <li>as fotos adicionais serão entregues em até 10 (dez) dias úteis após a confirmação do pagamento das fotos extras;</li>
  <li>o prazo de entrega poderá ser suspenso enquanto houver pendência de seleção, pagamento, confirmação de dados, aprovação administrativa ou qualquer informação necessária à continuidade do fluxo;</li>
  <li>eventuais ajustes de prazo por caso fortuito, força maior, indisponibilidade técnica ou volume excepcional de demanda serão comunicados ao CONTRATANTE pelos canais oficiais.</li>
</ol>

<h2>CLÁUSULA OITAVA - USO DE IMAGEM</h2>
<p>Autorização registrada no Formulário 2: <strong>${escapeHtml(c.imageAuthorization)}</strong>. Autorização para marcação no Instagram: <strong>${escapeHtml(c.instagramTag)}</strong>. Instagram para marcação: <strong>${escapeHtml(c.tagInstagram)}</strong>.</p>
${imageUseBlock(c)}

<h2>INFORMAÇÕES SOBRE MENORES DE IDADE</h2>
<p>Não há pessoa menor de idade informada para este serviço.</p>

<h2>DECLARAÇÕES, CIÊNCIA E ACEITES DO FORMULÁRIO 2</h2>
<div class="box"><p>Registro de aceite enviado em ${escapeHtml(c.acceptedAt)}.</p>${c.acceptanceItems.length ? `<ul>${c.acceptanceItems.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</div>

<h2>CLÁUSULA NONA - EXCLUSIVIDADE</h2>
<p>Durante a realização do ensaio, não será permitida a atuação de outros fotógrafos ou videomakers profissionais que possam interferir na execução do trabalho da CONTRATADA.</p>
<p>A participação de outros profissionais de imagem, incluindo videomakers, poderá ser autorizada desde que previamente alinhada e aprovada pela CONTRATADA e com antecedência mínima de 72 horas antes da realização do ensaio.</p>
<p>Registros informais, como fotos ou vídeos realizados por dispositivos pessoais, são permitidos desde que não prejudiquem o andamento, a direção ou a qualidade do ensaio.</p>

<h2>CLÁUSULA DÉCIMA - LIMITES DE REFAÇÃO DO ENSAIO E PADRÃO ARTÍSTICO</h2>
<p>A CONTRATADA compromete-se a executar o ensaio com técnica profissional, equipamentos adequados e dentro do padrão estético previamente apresentado em seu portfólio.</p>
<p>O CONTRATANTE declara estar ciente de que o trabalho da CONTRATADA possui caráter autoral, comprometendo-se a respeitar o estilo artístico apresentado em seu portfólio.</p>
<p>A insatisfação baseada em critérios subjetivos, incluindo preferências pessoais, expressão, estética, direção criativa ou autopercepção de imagem, não caracteriza falha na prestação do serviço, não ensejando direito à refação, reembolso ou compensação.</p>
<p>O ensaio somente será refeito, sem custo adicional ao CONTRATANTE, em caso de comprovada falha técnica grave exclusivamente atribuída à CONTRATADA, tais como:</p>
<ol type="I">
  <li>perda total dos arquivos por defeito de equipamento;</li>
  <li>erro técnico que inviabilize o uso das imagens, como desfoco generalizado, exposição completamente incorreta ou corrupção de arquivos;</li>
  <li>não comparecimento da CONTRATADA.</li>
</ol>
<p>Não configuram falha na prestação do serviço postura, expressões ou desempenho do próprio CONTRATANTE durante o ensaio, nem divergência entre expectativa subjetiva e resultado artístico final.</p>
<p>O CONTRATANTE declara estar ciente do estilo autoral da CONTRATADA e concorda que o resultado final seguirá a identidade artística apresentada em seu portfólio público.</p>

<h2>CLÁUSULA DÉCIMA PRIMEIRA - CASO FORTUITO E FORÇA MAIOR</h2>
<p>A CONTRATADA não será responsabilizada pelo não cumprimento ou cumprimento parcial das obrigações previstas neste contrato quando decorrentes de eventos de caso fortuito ou força maior, nos termos do artigo 393 do Código Civil.</p>
<p>Consideram-se hipóteses de caso fortuito ou força maior, incluindo, mas não se limitando a:</p>
<ol type="I">
  <li>doença, indisposição grave ou acidente envolvendo a CONTRATADA;</li>
  <li>problemas técnicos inesperados com equipamentos essenciais, como câmera, lentes, armazenamento e iluminação, que inviabilizem a realização do ensaio;</li>
  <li>roubo, furto ou dano aos equipamentos antes ou durante o ensaio;</li>
  <li>condições climáticas extremas que impeçam a execução segura do serviço;</li>
  <li>situações de risco à integridade física da CONTRATADA;</li>
  <li>greves, manifestações, restrições de acesso ao local e demais eventos externos imprevisíveis.</li>
</ol>
<p>Nesses casos, a CONTRATADA compromete-se a comunicar o CONTRATANTE com a maior brevidade possível e oferecer nova data para realização do ensaio, sem custos adicionais. Caso não seja possível o reagendamento em comum acordo entre as partes, os valores pagos pelo CONTRATANTE serão devolvidos integralmente, não sendo devida qualquer indenização adicional, inclusive por perdas e danos, lucros cessantes ou quaisquer outros prejuízos alegados.</p>

<h2>CLÁUSULA DÉCIMA SEGUNDA - DIREITOS AUTORAIS E USO DAS IMAGENS</h2>
<p>As imagens produzidas pela CONTRATADA são protegidas pela Lei nº 9.610/98 (Lei de Direitos Autorais), sendo de titularidade exclusiva da CONTRATADA, na qualidade de autora das obras.</p>
<p>O presente contrato não implica na cessão dos direitos autorais, mas na concessão de uma licença de uso ampla ao CONTRATANTE, inclusive para fins pessoais e comerciais quando aplicável ao tipo de ensaio contratado.</p>
<p>O CONTRATANTE poderá utilizar as imagens livremente, inclusive para divulgação, promoção, venda de produtos, serviços, marcas ou projetos próprios, quando essa finalidade estiver de acordo com o pacote contratado.</p>
<p>No entanto, é expressamente vedado ao CONTRATANTE:</p>
<ol type="I">
  <li>editar, alterar, manipular ou aplicar filtros nas imagens;</li>
  <li>modificar cores, enquadramento, tratamento ou qualquer elemento visual que descaracterize o resultado final entregue pela CONTRATADA;</li>
  <li>remover créditos, marcas d'água ou qualquer identificação da autoria, quando houver.</li>
</ol>
<p>Caso o CONTRATANTE necessite de adaptações específicas nas imagens, estas deverão ser solicitadas diretamente à CONTRATADA, podendo haver cobrança adicional.</p>
<p>A CONTRATADA não se responsabiliza por quaisquer prejuízos decorrentes do uso das imagens pelo CONTRATANTE em contextos comerciais, publicitários ou promocionais. A violação das disposições desta cláusula poderá ensejar responsabilização civil, nos termos da legislação vigente.</p>

<h2>CLÁUSULA DÉCIMA TERCEIRA - CANCELAMENTO E RESCISÃO CONTRATUAL</h2>
<p>O cancelamento do ensaio por iniciativa do CONTRATANTE deverá observar as seguintes condições:</p>
<ol type="I">
  <li>cancelamento até 10 (dez) dias anteriores à data do ensaio dará direito à devolução de 70% (setenta por cento) do valor pago, em até 30 (trinta) dias contados da formalização do cancelamento;</li>
  <li>cancelamento com antecedência inferior a 10 (dez) dias da data do ensaio implicará retenção de 50% (cinquenta por cento) do valor total do contrato;</li>
  <li>cancelamento realizado com até 72 (setenta e duas) horas de antecedência ou em caso de não comparecimento implicará pagamento integral do valor do contrato, sem direito a reembolso.</li>
</ol>
<p>Os prazos e penalidades acima não se aplicam nos casos de cancelamento decorrentes de caso fortuito ou força maior devidamente comprovados, hipótese em que será aplicado o disposto na Cláusula Décima Primeira deste contrato.</p>
<p>Os prazos serão contados sempre em dias corridos. A solicitação de cancelamento deverá ser realizada por escrito, por meio dos canais oficiais de comunicação da CONTRATADA.</p>

<h2>CLÁUSULA DÉCIMA QUARTA - FORO</h2>
<p>Fica eleito o foro da Comarca de São Paulo/SP para dirimir quaisquer controvérsias.</p>`;

const signatures = (c: ReturnType<typeof context>, minor = false) => {
  const left = minor ? `CONTRATANTE / RESPONSÁVEL LEGAL<br/>${escapeHtml(c.legalGuardianName)}<br/>CPF: ${escapeHtml(c.legalGuardianCpf)}` : `CONTRATANTE<br/>${escapeHtml(c.clientName)}<br/>CPF: ${escapeHtml(c.clientCpf)}`;
  const clientWitness = c.witnessName ? `<div class="line"><strong>Testemunha da contratante</strong><br/>Nome: ${escapeHtml(c.witnessName)}${c.witnessCpf ? `<br/>CPF: ${escapeHtml(c.witnessCpf)}` : ''}${c.witnessEmail ? `<br/>E-mail: ${escapeHtml(c.witnessEmail)}` : ''}</div>` : '';
  const mayra = c.mayraWitness.name ? `<div class="line"><strong>Testemunha da contratada</strong><br/>Nome: ${escapeHtml(c.mayraWitness.name)}${c.mayraWitness.cpf ? `<br/>CPF: ${escapeHtml(c.mayraWitness.cpf)}` : ''}${c.mayraWitness.email ? `<br/>E-mail: ${escapeHtml(c.mayraWitness.email)}` : ''}</div>` : '';
  return `<p style="margin-top:34px;">São Paulo, ${escapeHtml(c.generatedAt)}.</p>
<div class="signatures"><div class="line">${left}</div><div class="line">CONTRATADA<br/>Mayra Balboni Nunes<br/>CNPJ nº 36.221.785/0001-70</div></div>
<h2 style="margin-top:56px;">Testemunhas</h2>
<div class="signatures">${clientWitness}${mayra}</div>`;
};

export const renderOfficialServiceContractHtml = (quote: any, contract?: any) => {
  const c = context(quote, contract);
  return page('CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS', `
<h1>CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS</h1>
<div class="meta">Gerado em ${escapeHtml(c.generatedAt)} · Orçamento #${escapeHtml(c.quoteId)}</div>
<p>Pelo presente Instrumento Particular de Prestação de Serviços Fotográficos, de um lado:</p>
<p><strong>CONTRATANTE:</strong> ${escapeHtml(c.clientName)}, ${escapeHtml(c.clientNationality)}, ${escapeHtml(c.clientCivilStatus)}, ${escapeHtml(c.clientProfession)}, residente e domiciliado(a) em ${escapeHtml(c.clientAddress)}, portador(a) do RG nº ${escapeHtml(c.clientRg)}, inscrito(a) no CPF sob nº ${escapeHtml(c.clientCpf)}, telefone ${escapeHtml(c.clientPhone)}, e-mail ${escapeHtml(c.clientEmail)} e Instagram ${escapeHtml(c.clientInstagram)}.</p>
<p><strong>CONTRATADA:</strong> Mayra Balboni Nunes, fotógrafa profissional, CNPJ nº 36.221.785/0001-70, e e-mail ${escapeHtml(officialContacts.contractsEmail)}, residente em São Paulo/SP, doravante denominada CONTRATADA.</p>
<p>As partes têm entre si, justas e contratadas, as seguintes cláusulas:</p>
<h2>CLÁUSULA PRIMEIRA - OBJETO</h2>
<p>O presente contrato tem como objeto a prestação de serviços fotográficos, conforme pacote escolhido pelo CONTRATANTE:</p>
${dataBox(c)}
<h2>CLÁUSULA SEGUNDA - VALORES E CONDIÇÕES DE PAGAMENTO</h2>
${paymentBlock(c)}
${commonStrongClauses(c)}
<div class="box"><p><strong>Observações finais da CONTRATANTE:</strong> ${escapeHtml(c.clientNotes)}</p></div>
${signatures(c)}
`);
};

export const renderOfficialMinorContractHtml = (quote: any, contract?: any) => {
  const c = context(quote, contract);
  return page('CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS - MENOR DE IDADE', `
<h1>CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS - MENOR DE IDADE</h1>
<div class="meta">Gerado em ${escapeHtml(c.generatedAt)} · Orçamento #${escapeHtml(c.quoteId)}</div>
<p>Pelo presente Instrumento Particular de Prestação de Serviços Fotográficos, de um lado:</p>
<p><strong>CONTRATANTE / RESPONSÁVEL LEGAL:</strong> ${escapeHtml(c.legalGuardianName)}, ${escapeHtml(c.clientNationality)}, ${escapeHtml(c.clientCivilStatus)}, ${escapeHtml(c.clientProfession)}, RG nº ${escapeHtml(c.legalGuardianRg)}, CPF nº ${escapeHtml(c.legalGuardianCpf)}, data de nascimento ${escapeHtml(c.clientBirthDate)}, endereço completo ${escapeHtml(c.clientAddress)}, telefone ${escapeHtml(c.legalGuardianPhone)}, e-mail ${escapeHtml(c.legalGuardianEmail)}, Instagram ${escapeHtml(c.clientInstagram)}, grau de parentesco com o(a) menor: ${escapeHtml(c.legalGuardianRelationship)}.</p>
<p><strong>MENOR FOTOGRAFADO(A):</strong> Nome completo: ${escapeHtml(c.minorName)}. Data de nascimento: ${escapeHtml(c.minorBirthDate)}. RG, se houver: ${escapeHtml(c.minorRg)}.</p>
<p><strong>CONTRATADA:</strong> Mayra Balboni Nunes, fotógrafa profissional, inscrita no CNPJ nº 36.221.785/0001-70, e-mail ${escapeHtml(officialContacts.contractsEmail)}, residente em São Paulo/SP, doravante denominada CONTRATADA.</p>
<p>As partes têm entre si, justas e contratadas, as seguintes cláusulas:</p>
<h2>CLÁUSULA PRIMEIRA - OBJETO</h2>
<p>O presente contrato tem como objeto a prestação de serviços fotográficos envolvendo o(a) menor acima identificado(a), conforme pacote escolhido pela CONTRATANTE / RESPONSÁVEL LEGAL:</p>
${dataBox(c, true)}
<p>A CONTRATANTE declara estar ciente de que o ensaio será realizado conforme o pacote contratado, as condições comerciais acordadas e o estilo artístico previamente apresentado pela CONTRATADA em seu portfólio.</p>

<h2>CLÁUSULA SEGUNDA - RESPONSABILIDADE LEGAL SOBRE O(A) MENOR</h2>
<p>A CONTRATANTE declara, sob as penas da lei, ser mãe, pai, tutor(a), guardião(ã) ou responsável legal pelo(a) menor acima identificado(a), possuindo plena capacidade para autorizar a realização do ensaio fotográfico, a captação de imagem e a contratação dos serviços descritos neste instrumento.</p>
<p>A CONTRATANTE autoriza expressamente a participação do(a) menor no ensaio fotográfico, responsabilizando-se integralmente por sua presença, segurança, conduta, preparação, deslocamento e acompanhamento durante toda a realização do serviço.</p>
<ol type="I">
  <li>O(A) menor deverá permanecer acompanhado(a) pela CONTRATANTE ou por pessoa maior de idade expressamente autorizada pela responsável legal durante todo o ensaio.</li>
  <li>${escapeHtml(c.guardianAttendanceAware)}</li>
  <li>Caso o acompanhamento seja feito por terceiro maior de idade, a CONTRATANTE deverá informar previamente à CONTRATADA, por escrito, o nome completo, CPF, telefone e grau de relação dessa pessoa com o(a) menor.</li>
  <li>A CONTRATANTE declara que todas as informações fornecidas sobre si e sobre o(a) menor são verdadeiras, responsabilizando-se civil e legalmente por qualquer informação incorreta, incompleta ou falsa.</li>
</ol>

<h2>CLÁUSULA TERCEIRA - VALORES E CONDIÇÕES DE PAGAMENTO</h2>
${paymentBlock(c)}

<h2>CLÁUSULA QUARTA - REAGENDAMENTO E CONDIÇÕES CLIMÁTICAS</h2>
<ol type="I">
  <li>O reagendamento poderá ser realizado uma única vez, mediante aviso prévio mínimo de 10 (dez) dias úteis.</li>
  <li>Cancelamentos fora desse prazo implicam na perda dos valores pagos, salvo nas hipóteses de caso fortuito ou força maior devidamente comprovadas.</li>
  <li>Em caso de condições climáticas desfavoráveis, como chuva, vento forte ou qualquer situação que comprometa a qualidade, segurança ou viabilidade do ensaio, a CONTRATADA poderá reagendar o ensaio sem custos adicionais.</li>
  <li>Caso a CONTRATANTE opte por manter a realização do ensaio mesmo diante de previsão desfavorável, não será possível solicitação de reagendamento posterior com base nessas condições.</li>
</ol>

<h2>CLÁUSULA QUINTA - RESPONSABILIDADES DA CONTRATADA</h2>
<p>A CONTRATADA compromete-se a comparecer no local, data e horário agendados, utilizar equipamentos adequados, executar o serviço com qualidade profissional, conduzir o ensaio de forma ética, respeitosa e adequada à presença de menor de idade, e respeitar a dignidade, integridade e imagem do(a) menor fotografado(a).</p>
<p>A CONTRATADA não se responsabiliza por situações alheias à sua atuação direta, incluindo, mas não se limitando a:</p>
<ol type="I">
  <li>interferência de terceiros;</li>
  <li>condições inadequadas do ambiente;</li>
  <li>atraso ou não comparecimento de profissionais contratados pela CONTRATANTE;</li>
  <li>falhas relacionadas à produção da CONTRATANTE ou do(a) menor, como vestuário, maquiagem, cabelo, acessórios, comportamento, indisposição, cansaço ou falta de colaboração;</li>
  <li>restrições do local, ausência de autorizações necessárias e limitações estruturais, climáticas, de iluminação ou circulação do ambiente.</li>
</ol>
<p>Em caso de falha técnica grave exclusivamente atribuída à CONTRATADA que impeça a realização do ensaio ou inviabilize a entrega mínima contratada, será oferecido reagendamento sem custo ou solução compatível com a extensão da falha, observadas as demais disposições deste contrato.</p>

<h2>CLÁUSULA SEXTA - OBRIGAÇÕES DA CONTRATANTE / RESPONSÁVEL LEGAL</h2>
<p>A CONTRATANTE compromete-se a comparecer no local, data e horário agendados, garantir que o(a) menor esteja devidamente preparado(a), acompanhar o(a) menor durante toda a realização do ensaio, seguir as orientações da CONTRATADA, zelar pela segurança, comportamento e bem-estar do(a) menor, informar condições de saúde ou necessidades especiais relevantes, providenciar autorizações e arcar com taxas, ingressos, locações, deslocamentos ou quaisquer custos adicionais relacionados ao local escolhido.</p>
<ol type="I">
  <li>O atraso da CONTRATANTE ou do(a) menor superior a 15 (quinze) minutos implicará na redução proporcional do tempo total do ensaio, sem extensão do horário, compensação ou reembolso.</li>
  <li>O horário do ensaio é contado a partir do horário previamente agendado, independentemente do horário de chegada da CONTRATANTE, do(a) menor ou de qualquer acompanhante.</li>
  <li>O não comparecimento da CONTRATANTE e/ou do(a) menor no dia e horário agendados será considerado desistência, salvo caso fortuito ou força maior devidamente comprovado.</li>
  <li>A CONTRATANTE é responsável por obter autorizações para realização do ensaio em locais privados e por observar regras de acesso, circulação, vestimenta, conduta e segurança aplicáveis ao local.</li>
  <li>A CONTRATANTE deverá comunicar previamente qualquer limitação, necessidade de cuidado específico, restrição de saúde, sensibilidade, desconforto ou situação relevante envolvendo o(a) menor.</li>
</ol>

<h2>CLÁUSULA SÉTIMA - CONDIÇÕES DE EXECUÇÃO</h2>
<p>A CONTRATADA poderá interromper, suspender ou cancelar o ensaio caso identifique situações que comprometam sua segurança, integridade física ou moral, a segurança ou integridade do(a) menor, condições adequadas de trabalho, a dignidade, conforto ou bem-estar do(a) menor, ou a legalidade e viabilidade da execução do serviço.</p>
<ol type="I">
  <li>A CONTRATADA poderá se recusar a realizar imagens que exponham o(a) menor a situação vexatória, ofensiva, inadequada, insegura ou incompatível com sua idade, dignidade e proteção legal.</li>
  <li>A CONTRATADA poderá ajustar poses, direção, enquadramento, local, iluminação e dinâmica do ensaio para preservar a segurança, conforto e imagem do(a) menor.</li>
  <li>Quando a interrupção decorrer de conduta, omissão, atraso, falta de autorização, indisposição não comunicada ou situação provocada pela CONTRATANTE, acompanhante ou terceiros sob sua responsabilidade, não haverá devolução automática dos valores pagos.</li>
  <li>O ensaio será conduzido dentro do tempo contratado, respeitando limitações de agenda, local, luz, clima, autorização e disponibilidade operacional.</li>
</ol>

<h2>CLÁUSULA OITAVA - PRAZOS DE ENTREGA</h2>
<p>A entrega dos materiais seguirá os seguintes prazos, contados em dias úteis, excluindo-se sábados, domingos e feriados:</p>
<ol type="I">
  <li>envio das fotos prévias em até 1 (um) dia útil após a realização do ensaio;</li>
  <li>entrega das fotos finais editadas em até 5 (cinco) dias úteis após a seleção realizada pela CONTRATANTE;</li>
  <li>entrega de fotos adicionais em até 10 (dez) dias úteis após a confirmação do pagamento das fotos extras;</li>
  <li>os prazos poderão ser ajustados em caso de atraso na seleção, pendência de pagamento, indisponibilidade técnica, caso fortuito, força maior ou necessidade de confirmação administrativa.</li>
</ol>

<h2>CLÁUSULA NONA - USO DE IMAGEM DO(A) MENOR</h2>
<p>Autorização registrada para uso de imagem do(a) menor: <strong>${escapeHtml(c.minorImageAuthorization)}</strong>.</p>
${imageUseBlock(c, true)}

<h2>CLÁUSULA DÉCIMA - EXCLUSIVIDADE</h2>
<p>Durante a realização do ensaio, não será permitida a atuação de outros fotógrafos ou videomakers profissionais que possam interferir na execução do trabalho da CONTRATADA.</p>
<ol type="I">
  <li>A participação de outros profissionais de imagem dependerá de alinhamento e aprovação prévios da CONTRATADA, com antecedência mínima razoável para organização do ensaio.</li>
  <li>Registros informais por dispositivos pessoais são permitidos desde que não prejudiquem o andamento, a direção, a segurança, a concentração do(a) menor ou a qualidade do ensaio.</li>
  <li>A CONTRATADA poderá solicitar a interrupção de registros paralelos quando estes interferirem no trabalho, causarem desconforto ao(à) menor ou comprometerem a execução do serviço.</li>
</ol>

<h2>CLÁUSULA DÉCIMA PRIMEIRA - LIMITES DE REFAÇÃO DO ENSAIO E PADRÃO ARTÍSTICO</h2>
<p>A CONTRATADA compromete-se a executar o ensaio com técnica profissional, equipamentos adequados e dentro do padrão estético previamente apresentado em seu portfólio.</p>
<p>A CONTRATANTE declara estar ciente de que o trabalho da CONTRATADA possui caráter autoral, incluindo direção criativa, enquadramento, iluminação, poses, edição, cores, contraste, estética e tratamento final.</p>
<p>A insatisfação baseada em critérios subjetivos, incluindo preferências pessoais, expressão, estética, direção criativa, autopercepção de imagem, comportamento do(a) menor, timidez, cansaço, indisposição, falta de colaboração, expectativa subjetiva ou divergência entre expectativa e resultado artístico final, não caracteriza falha na prestação do serviço, não gerando direito à refação, reembolso, indenização ou compensação.</p>
<p>O ensaio somente será refeito sem custo em caso de comprovada falha técnica grave exclusivamente atribuída à CONTRATADA, tais como:</p>
<ol type="I">
  <li>perda total dos arquivos por defeito de equipamento;</li>
  <li>erro técnico que inviabilize o uso das imagens, como desfoco generalizado, exposição completamente incorreta ou corrupção de arquivos;</li>
  <li>não comparecimento da CONTRATADA sem justificativa de caso fortuito ou força maior.</li>
</ol>
<p>Não configuram falha postura, expressões, comportamento, timidez, choro, cansaço, indisposição ou desempenho do(a) menor, variações naturais de luz, condições climáticas, limitações estruturais do local, interferência de terceiros ou escolhas de produção sob responsabilidade da CONTRATANTE.</p>

<h2>CLÁUSULA DÉCIMA SEGUNDA - CASO FORTUITO E FORÇA MAIOR</h2>
<p>A CONTRATADA não será responsabilizada por caso fortuito ou força maior, incluindo, mas não se limitando a:</p>
<ol type="I">
  <li>doença, indisposição grave ou acidente envolvendo a CONTRATADA ou o(a) menor;</li>
  <li>problemas técnicos inesperados com câmera, lentes, armazenamento ou iluminação;</li>
  <li>roubo, furto ou dano aos equipamentos;</li>
  <li>condições climáticas extremas;</li>
  <li>situações de risco à integridade física;</li>
  <li>greves, manifestações, restrições de acesso ao local, bloqueios, acidentes, determinações de autoridades públicas ou eventos fora do controle das partes.</li>
</ol>
<p>Nesses casos, a CONTRATADA comunicará a CONTRATANTE e oferecerá nova data sem custos adicionais. Caso não seja possível o reagendamento em comum acordo, os valores pagos serão devolvidos integralmente, não sendo devida indenização adicional, perdas e danos ou lucros cessantes.</p>

<h2>CLÁUSULA DÉCIMA TERCEIRA - DIREITOS AUTORAIS E USO DAS IMAGENS</h2>
<p>As imagens produzidas são protegidas pela Lei nº 9.610/98, sendo de titularidade exclusiva da CONTRATADA. O contrato não implica cessão de direitos autorais, mas concessão de licença de uso à CONTRATANTE conforme a finalidade do ensaio e proteção da imagem do(a) menor.</p>
<p>A autorização ou recusa de uso de imagem do(a) menor não altera a titularidade autoral da CONTRATADA sobre as fotografias produzidas.</p>
<p>É vedado:</p>
<ol type="I">
  <li>editar, alterar, manipular, aplicar filtros, modificar cores, enquadramento ou tratamento;</li>
  <li>remover créditos ou marca d'água;</li>
  <li>utilizar as imagens em contexto ofensivo ou incompatível com a dignidade do(a) menor;</li>
  <li>ceder, vender, transferir ou licenciar as imagens a terceiros sem autorização expressa.</li>
</ol>
<p>Caso a CONTRATANTE necessite de adaptações específicas, recortes, versões, formatos ou usos adicionais, deverá solicitar diretamente à CONTRATADA, podendo haver cobrança adicional e avaliação de compatibilidade com a proteção da imagem do(a) menor.</p>

<h2>CLÁUSULA DÉCIMA QUARTA - TRATAMENTO DE DADOS PESSOAIS E LGPD</h2>
<p>A CONTRATANTE autoriza o tratamento dos dados pessoais informados neste contrato, incluindo seus próprios dados e os dados do(a) menor, exclusivamente para fins de elaboração, execução, organização, comunicação, cobrança, entrega, registro e cumprimento das obrigações relacionadas à prestação dos serviços fotográficos.</p>
<ol type="I">
  <li>Os dados pessoais do(a) menor serão tratados com cuidado específico, acesso restrito e finalidade compatível com a execução do contrato, nos termos da Lei Geral de Proteção de Dados Pessoais.</li>
  <li>Os dados poderão compor documentos administrativos, registros privados, PDFs contratuais, evidências de aceite, organização de agenda, comunicação operacional, cobrança, entrega de arquivos e histórico necessário à prestação de contas e defesa de direitos.</li>
  <li>A CONTRATADA compromete-se a não utilizar dados pessoais do(a) menor para finalidade incompatível com este contrato sem base legal, autorização específica ou obrigação legal aplicável.</li>
  <li>A autorização de uso de imagem, quando concedida, é tratada de forma separada da autorização para tratamento de dados pessoais necessários à execução contratual.</li>
</ol>

<h2>CLÁUSULA DÉCIMA QUINTA - CANCELAMENTO E RESCISÃO CONTRATUAL</h2>
<p>O cancelamento por iniciativa da CONTRATANTE deverá observar as seguintes condições:</p>
<ol type="I">
  <li>cancelamento até 10 (dez) dias anteriores à data do ensaio dará direito à devolução de 70% (setenta por cento) do valor pago;</li>
  <li>cancelamento com antecedência inferior a 10 (dez) dias implicará retenção de 50% (cinquenta por cento) do valor total;</li>
  <li>cancelamento com até 72 (setenta e duas) horas ou não comparecimento implicará pagamento integral do contrato, sem reembolso;</li>
  <li>as penalidades não se aplicam em caso fortuito ou força maior comprovado.</li>
</ol>
<p>A solicitação deverá ser feita por escrito, por meio dos canais oficiais de comunicação da CONTRATADA.</p>

<h2>CLÁUSULA DÉCIMA SEXTA - DECLARAÇÕES DA CONTRATANTE</h2>
<p>A CONTRATANTE declara:</p>
<ol type="I">
  <li>ser responsável legal pelo(a) menor e possuir poderes para autorizar a realização do ensaio;</li>
  <li>ter lido, compreendido e aceitado todas as condições deste contrato;</li>
  <li>estar ciente do pacote contratado, quantidade de fotos, valores, forma de pagamento, confirmação de data, galeria de escolha e prazos de entrega;</li>
  <li>estar ciente do estilo artístico, autoral e editorial da CONTRATADA;</li>
  <li>ter fornecido informações verdadeiras sobre si, sobre o(a) menor e sobre as autorizações necessárias;</li>
  <li>estar ciente de que a autorização ou recusa de uso de imagem do(a) menor não altera os direitos autorais da CONTRATADA;</li>
  <li>ter prestado as autorizações referentes ao(à) menor de forma livre, informada e consciente.</li>
</ol>
<div class="box"><p><strong>Registro de aceite:</strong> ${escapeHtml(c.acceptedAt)}.</p>${c.acceptanceItems.length ? `<ul>${c.acceptanceItems.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</div>

<h2>CLÁUSULA DÉCIMA SÉTIMA - FORO</h2>
<p>Fica eleito o foro da Comarca de São Paulo/SP para dirimir quaisquer controvérsias oriundas do presente contrato, com renúncia expressa a qualquer outro, por mais privilegiado que seja.</p>
<div class="box"><p><strong>Observações finais:</strong> ${escapeHtml(c.clientNotes)}</p></div>
${signatures(c, true)}
`);
};

export const renderOfficialPortfolioContractHtml = (quote: any, contract?: any) => {
  const c = context(quote, contract);
  const response = c.portfolioResponse || {};
  const personal = response.personalData || {};
  const contact = response.contactData || {};
  const address = response.addressData || {};
  const service = response.serviceData || {};
  const witness = response.witnessData || {};
  const pkg = quote.selectedPackageSnapshot || {};
  const included = clean(pkg.photosIncluded || response.includedPhotosCount, 'quantidade configurada na galeria');
  const extra = clean(c.extraPhotoPrice, 'valor configurado na galeria');
  const studioCondition = clean(
    service.studioCondition ||
      service.studioPaymentResponsibility ||
      service.studioResponsibility ||
      pkg.studioCondition ||
      pkg.studioPaymentResponsibility,
    'Quando houver estúdio ou locação, a responsabilidade pelo pagamento seguirá a condição informada no formulário, no pacote aprovado ou na comunicação oficial da FOTÓGRAFA.',
  );
  return page('CONTRATO DE USO DE IMAGEM E ENSAIO DE PORTFÓLIO', `
<h1>CONTRATO DE USO DE IMAGEM E ENSAIO DE PORTFÓLIO</h1>
<div class="meta">Gerado em ${escapeHtml(c.generatedAt)} · Contrato #${escapeHtml(c.contractId)}</div>
<p><strong>FOTÓGRAFA:</strong> Mayra Balboni Nunes, fotógrafa profissional, inscrita no CNPJ nº 36.221.785/0001-70, residente em São Paulo/SP, telefone (11) 99817-2513, e-mail ${escapeHtml(officialContacts.contractsEmail)}, doravante denominada FOTÓGRAFA.</p>
<p><strong>MODELO:</strong> ${escapeHtml(c.clientName)}, ${escapeHtml(c.clientNationality)}, ${escapeHtml(c.clientCivilStatus)}, ${escapeHtml(c.clientProfession)}, nascida em ${escapeHtml(c.clientBirthDate)}, portadora do RG nº ${escapeHtml(c.clientRg)}, inscrita no CPF sob nº ${escapeHtml(c.clientCpf)}, residente em ${escapeHtml(clean(address.fullAddress || fullAddress(address)))}, telefone ${escapeHtml(c.clientPhone)}, e-mail ${escapeHtml(clean(contact.email))}, Instagram ${escapeHtml(clean(contact.instagram, 'Não informado'))}, doravante denominada MODELO.</p>
<p>As partes têm entre si, justas e contratadas, as seguintes cláusulas:</p>
<h2>CLÁUSULA PRIMEIRA - OBJETO</h2>
<p>O presente contrato tem por objeto a autorização de uso de imagem da MODELO em favor da FOTÓGRAFA, referente à realização de ensaio fotográfico para fins de portfólio.</p>
<div class="box grid"><p><strong>Tipo de ensaio:</strong> ${escapeHtml(clean(service.serviceType || c.serviceType))}</p><p><strong>Local:</strong> ${escapeHtml(clean(service.location || service.local))}</p><p><strong>Data/disponibilidade:</strong> ${escapeHtml(clean(service.desiredDate || service.availability))}</p><p><strong>Horário:</strong> ${escapeHtml(clean(service.desiredTime))}</p><p><strong>Fotos inclusas:</strong> ${escapeHtml(included)} foto(s) tratada(s)</p><p><strong>Fotos extras opcionais:</strong> ${escapeHtml(extra)} por imagem, salvo promoção ou condição exibida na galeria.</p></div>
<h2>CLÁUSULA SEGUNDA - CONDIÇÕES DO ENSAIO</h2>
<p>A MODELO participará do ensaio observando as orientações da FOTÓGRAFA quanto à direção, poses, styling, iluminação, ritmo e execução do trabalho.</p>
<p>Condição de estúdio/locação: ${escapeHtml(studioCondition)}</p>
<p>A realização do ensaio não garante contratação comercial futura, publicação obrigatória, resultado específico, promessa de alcance, engajamento, trabalho profissional ou retorno financeiro.</p>
<h2>CLÁUSULA TERCEIRA - AUSÊNCIA DE CACHÊ OU REMUNERAÇÃO</h2>
<p>A MODELO declara estar ciente de que este é um Ensaio de Portfólio, sem pagamento de cachê, remuneração financeira, ajuda de custo ou qualquer contraprestação em dinheiro.</p>
<p>Como contrapartida pela participação no ensaio e pela autorização de uso de imagem prevista neste instrumento, a MODELO receberá as fotos tratadas inclusas descritas neste contrato.</p>
<h2>CLÁUSULA QUARTA - FOTOS INCLUSAS</h2>
<p>A MODELO poderá selecionar sem custo adicional ${escapeHtml(included)} foto(s) tratada(s) em alta resolução, escolhida(s) pela própria MODELO na galeria privada de escolha disponibilizada pela FOTÓGRAFA.</p>
<h2>CLÁUSULA QUINTA - FOTOS EXTRAS OPCIONAIS</h2>
<p>Caso deseje adquirir fotos adicionais, a MODELO poderá fazê-lo de forma opcional pelo valor informado na galeria. A entrega das fotos finais ficará condicionada à seleção da MODELO e, quando houver extras, à confirmação do respectivo pagamento.</p>
<h2>CLÁUSULA SEXTA - GALERIA DE ESCOLHA</h2>
<p>Após o ensaio, será disponibilizada galeria privada para seleção. As fotos da galeria de escolha são provas/previews, não correspondem à entrega final em alta resolução e não podem ser baixadas, editadas, publicadas, printadas, reutilizadas ou divulgadas sem autorização da FOTÓGRAFA.</p>
<p>A seleção deverá ser realizada no prazo informado pela FOTÓGRAFA na própria galeria ou por comunicação oficial.</p>
<h2>CLÁUSULA SÉTIMA - PREVIEWS E PROVAS</h2>
<p>Os previews/provas disponibilizados para escolha são materiais provisórios e não autorizam download, edição, captura de tela, publicação, reutilização, divulgação ou compartilhamento sem autorização expressa da FOTÓGRAFA.</p>
<h2>CLÁUSULA OITAVA - AUTORIZAÇÃO DE USO DE IMAGEM</h2>
<p>A MODELO autoriza, de forma livre, expressa, informada e irrevogável, a utilização de sua imagem pela FOTÓGRAFA, referente às imagens produzidas no ensaio fotográfico objeto deste contrato.</p>
<p>A presente autorização é concedida a título gratuito, em caráter definitivo e por prazo indeterminado, em território nacional e internacional, não havendo limitação quanto ao número de utilizações.</p>
<p>A FOTÓGRAFA poderá utilizar as imagens para fins institucionais, artísticos e de divulgação profissional, incluindo, mas não se limitando a portfólio físico e digital, redes sociais, website, materiais institucionais, exposições físicas e/ou digitais, inscrições em projetos, editais ou concursos.</p>
<h2>CLÁUSULA NONA - LIMITES DE CESSÃO A TERCEIROS</h2>
<p>A presente autorização não permite a cessão das imagens a terceiros para fins comerciais sem autorização prévia e expressa da MODELO.</p>
<p>A FOTÓGRAFA poderá apresentar as imagens em seu portfólio e canais próprios, mas não poderá vender ou licenciar a imagem da MODELO para campanhas comerciais de marcas, empresas ou produtos sem autorização específica.</p>
<h2>CLÁUSULA DÉCIMA - DIREITOS AUTORAIS</h2>
<p>As imagens produzidas são de titularidade exclusiva da FOTÓGRAFA, nos termos da Lei nº 9.610/98. A MODELO não poderá editar, alterar, manipular, aplicar filtros, vender, ceder, licenciar ou utilizar comercialmente as imagens para terceiros sem autorização prévia da FOTÓGRAFA.</p>
<p>O presente contrato não implica cessão de direitos autorais à MODELO, mas apenas autorização de uso das imagens finais entregues, dentro dos limites aqui previstos.</p>
<h2>CLÁUSULA DÉCIMA PRIMEIRA - USO PERMITIDO PELA MODELO</h2>
<p>A MODELO poderá utilizar as fotos finais entregues para uso pessoal e divulgação em suas redes sociais, preservando autoria, créditos, integridade da obra e tratamento final. Qualquer adaptação, recorte, versão específica ou uso comercial deverá ser solicitado diretamente à FOTÓGRAFA, podendo haver cobrança adicional.</p>
<h2>CLÁUSULA DÉCIMA SEGUNDA - PADRÃO ARTÍSTICO</h2>
<p>A MODELO declara estar ciente de que o ensaio seguirá o estilo autoral da FOTÓGRAFA, incluindo direção criativa, enquadramento, iluminação, poses, edição, cores, contraste, estética e tratamento final. A insatisfação baseada exclusivamente em critérios subjetivos não caracteriza falha na prestação do trabalho.</p>
<p>O ensaio somente será refeito sem custo em caso de comprovada falha técnica grave exclusivamente atribuída à FOTÓGRAFA, como perda total dos arquivos, erro técnico que inviabilize o uso das imagens ou não comparecimento da FOTÓGRAFA.</p>
<h2>CLÁUSULA DÉCIMA TERCEIRA - CANCELAMENTO E REAGENDAMENTO</h2>
<p>A MODELO compromete-se a comparecer no local, data e horário combinados, devidamente preparada para o ensaio. Não comparecimento ou atraso superior a 15 minutos poderá ocasionar cancelamento ou redução do tempo de ensaio, conforme disponibilidade da FOTÓGRAFA e do local.</p>
<p>A solicitação de cancelamento ou reagendamento deverá ser realizada por escrito, por meio dos canais oficiais da FOTÓGRAFA. Em caso de cancelamento pela FOTÓGRAFA, será oferecida nova data para realização do ensaio, conforme disponibilidade de agenda e do local.</p>
<h2>CLÁUSULA DÉCIMA QUARTA - CASO FORTUITO E FORÇA MAIOR</h2>
<p>A FOTÓGRAFA não será responsabilizada pelo não cumprimento ou cumprimento parcial das obrigações quando decorrentes de caso fortuito ou força maior, incluindo doença, acidente, problemas técnicos inesperados, roubo, furto ou dano aos equipamentos, condições climáticas extremas, situações que comprometam a segurança física ou eventos externos imprevisíveis. Nesses casos, se viável, será oferecida nova data para realização do ensaio.</p>
<h2>CLÁUSULA DÉCIMA QUINTA - PROTEÇÃO DE DADOS</h2>
<p>Os dados pessoais serão utilizados para elaboração, execução e arquivamento deste contrato, organização do ensaio, comunicação, entrega das fotos e cumprimento de obrigações legais.</p>
<p>A FOTÓGRAFA compromete-se a tratar os dados pessoais da MODELO de forma adequada, limitada à finalidade deste contrato e conforme as regras aplicáveis de proteção de dados.</p>
<h2>CLÁUSULA DÉCIMA SEXTA - FORO</h2>
<p>Fica eleito o foro da Comarca de São Paulo/SP para dirimir quaisquer controvérsias decorrentes deste contrato.</p>
<div class="box"><p><strong>Aceites do Formulário 3:</strong> ${escapeHtml(c.acceptedAt)}</p>${c.acceptanceItems.length ? `<ul>${c.acceptanceItems.map((item: string) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</div>
<p style="margin-top:34px;">São Paulo, ${escapeHtml(c.generatedAt)}.</p>
<h2>CLÁUSULA DÉCIMA SÉTIMA - ASSINATURAS E TESTEMUNHAS</h2>
<p>As partes assinam o presente instrumento, física ou eletronicamente, declarando ter lido, compreendido e aceitado todas as suas condições.</p>
<div class="signatures"><div class="line"><strong>MODELO</strong><br/>${escapeHtml(c.clientName)}</div><div class="line"><strong>FOTÓGRAFA</strong><br/>Mayra Balboni Nunes</div></div>
<div class="signatures"><div class="line"><strong>TESTEMUNHA DA MODELO</strong><br/>Nome: ${escapeHtml(clean(witness.fullName || witness.name, ''))}<br/>CPF: ${escapeHtml(formatCpf(witness.cpf) || clean(witness.cpf, ''))}<br/>E-mail: ${escapeHtml(clean(witness.email, ''))}</div><div class="line"><strong>TESTEMUNHA DA FOTÓGRAFA</strong><br/>Nome: ${escapeHtml(c.mayraWitness.name)}<br/>CPF: ${escapeHtml(c.mayraWitness.cpf)}<br/>E-mail: ${escapeHtml(c.mayraWitness.email)}</div></div>
`);
};

export const resolveOfficialContractType = (quote: any, requested?: string): OfficialContractType => {
  if (requested === OFFICIAL_CONTRACT_PORTFOLIO || requested === 'PORTFOLIO_SESSION' || isPortfolioSessionQuote(quote)) return OFFICIAL_CONTRACT_PORTFOLIO;
  if (requested === OFFICIAL_CONTRACT_SERVICE_MINOR) return OFFICIAL_CONTRACT_SERVICE_MINOR;
  const response = responseFromQuote(quote);
  if (hasYes(response?.minorData?.hasMinors)) return OFFICIAL_CONTRACT_SERVICE_MINOR;
  return OFFICIAL_CONTRACT_SERVICE;
};

export const renderOfficialContractHtml = (quote: any, contract?: any, requested?: string) => {
  const type = resolveOfficialContractType(quote, requested);
  if (type === OFFICIAL_CONTRACT_PORTFOLIO) return { type, html: renderOfficialPortfolioContractHtml(quote, contract) };
  if (type === OFFICIAL_CONTRACT_SERVICE_MINOR) return { type, html: renderOfficialMinorContractHtml(quote, contract) };
  return { type, html: renderOfficialServiceContractHtml(quote, contract) };
};
