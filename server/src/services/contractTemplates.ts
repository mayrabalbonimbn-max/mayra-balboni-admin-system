import { recordActivityEvent } from './workflow.js';
import { officialContacts } from '../config/officialContacts.js';
import {
  OFFICIAL_CONTRACT_PORTFOLIO,
  OFFICIAL_CONTRACT_SERVICE,
  OFFICIAL_CONTRACT_SERVICE_MINOR,
  renderOfficialContractHtml,
} from './officialContractRenderer.js';
import { formatCep, formatCpf, formatPhone, formatRg, sanitizePdfText } from '../lib/brDocuments.js';

type PrismaLike = any;

export const CONTRACT_TEMPLATE_SERVICE = 'SERVICE_CONTRACT';
export const CONTRACT_TEMPLATE_SERVICE_MINOR = 'SERVICE_CONTRACT_MINOR';
export const CONTRACT_TEMPLATE_PORTFOLIO = 'PORTFOLIO_SESSION_CONTRACT';

export const contractTemplateTypes = [CONTRACT_TEMPLATE_SERVICE, CONTRACT_TEMPLATE_SERVICE_MINOR, CONTRACT_TEMPLATE_PORTFOLIO] as const;
export type ContractTemplateType = (typeof contractTemplateTypes)[number];

type Placeholder = {
  key: string;
  name: string;
  description: string;
};

export const contractTemplateLabels: Record<ContractTemplateType, string> = {
  SERVICE_CONTRACT: 'Prestação de Serviços Fotográficos',
  SERVICE_CONTRACT_MINOR: 'Prestação de Serviços — Menor de Idade',
  PORTFOLIO_SESSION_CONTRACT: 'Ensaio de Portfólio',
};

export const contractTemplatePlaceholders: Placeholder[] = [
  { key: 'contrato.id', name: 'ID do contrato', description: 'Identificador interno do contrato.' },
  { key: 'formulario.submetido_em', name: 'Envio do formulário', description: 'Data/hora de envio do formulário contratual.' },
  { key: 'contratante.nome_completo', name: 'Nome completo', description: 'Nome completo da contratante/modelo.' },
  { key: 'contratante.cpf', name: 'CPF', description: 'CPF informado no formulário contratual.' },
  { key: 'contratante.rg', name: 'RG', description: 'RG informado no formulário contratual.' },
  { key: 'contratante.data_nascimento', name: 'Data de nascimento', description: 'Data de nascimento da contratante/modelo.' },
  { key: 'contratante.nacionalidade', name: 'Nacionalidade', description: 'Nacionalidade informada no formulário.' },
  { key: 'contratante.estado_civil', name: 'Estado civil', description: 'Estado civil informado no formulário.' },
  { key: 'contratante.profissao', name: 'Profissão', description: 'Profissão informada no formulário.' },
  { key: 'contratante.endereco_completo', name: 'Endereço completo', description: 'Endereço civil completo da contratante.' },
  { key: 'contratante.telefone', name: 'Telefone', description: 'WhatsApp ou telefone de contato.' },
  { key: 'contratante.email', name: 'E-mail', description: 'E-mail da contratante.' },
  { key: 'contratante.instagram', name: 'Instagram', description: 'Instagram informado pela contratante.' },
  { key: 'contratada.nome', name: 'Contratada', description: 'Nome profissional da Mayra.' },
  { key: 'contratada.cnpj', name: 'CNPJ', description: 'CNPJ da contratada.' },
  { key: 'contratada.email', name: 'E-mail contratos', description: 'E-mail oficial de contratos.' },
  { key: 'servico.tipo', name: 'Tipo de ensaio', description: 'Tipo/categoria do ensaio.' },
  { key: 'servico.local', name: 'Local', description: 'Local combinado para o ensaio.' },
  { key: 'servico.endereco_local', name: 'Endereço do local', description: 'Endereço do local do ensaio.' },
  { key: 'servico.data', name: 'Data', description: 'Data ou disponibilidade informada.' },
  { key: 'servico.horario', name: 'Horário', description: 'Horário do ensaio, quando houver.' },
  { key: 'servico.pacote', name: 'Pacote', description: 'Pacote aprovado/contratado.' },
  { key: 'servico.fotos_inclusas', name: 'Fotos inclusas', description: 'Quantidade de fotos inclusas no pacote/galeria.' },
  { key: 'servico.duracao', name: 'Duração', description: 'Duração estimada do ensaio.' },
  { key: 'servico.quantidade_pessoas', name: 'Quantidade de pessoas', description: 'Quantidade de pessoas fotografadas.' },
  { key: 'servico.pessoas_fotografadas', name: 'Pessoas fotografadas', description: 'Nomes das pessoas fotografadas.' },
  { key: 'servico.objetivo', name: 'Objetivo', description: 'Objetivo do ensaio informado no formulário.' },
  { key: 'servico.observacoes', name: 'Observações', description: 'Observações importantes do formulário.' },
  { key: 'pagamento.valor_original', name: 'Valor original', description: 'Valor original antes de descontos.' },
  { key: 'pagamento.valor_total', name: 'Valor total', description: 'Valor total do contrato.' },
  { key: 'pagamento.valor_reserva', name: 'Reserva', description: 'Valor de reserva/sinal.' },
  { key: 'pagamento.valor_restante', name: 'Restante', description: 'Valor restante.' },
  { key: 'pagamento.forma', name: 'Forma', description: 'Forma de pagamento escolhida.' },
  { key: 'pagamento.condicoes', name: 'Condições', description: 'Condições comerciais aprovadas.' },
  { key: 'uso_imagem.autorizacao', name: 'Uso de imagem', description: 'Autorização ou recusa de uso de imagem.' },
  { key: 'uso_imagem.marcacao_instagram', name: 'Marcação Instagram', description: 'Autorização para marcação no Instagram.' },
  { key: 'uso_imagem.instagram', name: 'Instagram para marcação', description: 'Perfil para marcação no Instagram.' },
  { key: 'menor.nome_completo', name: 'Nome do menor', description: 'Nome completo do menor fotografado.' },
  { key: 'menor.data_nascimento', name: 'Nascimento do menor', description: 'Data de nascimento do menor.' },
  { key: 'menor.rg', name: 'RG do menor', description: 'RG do menor, quando houver.' },
  { key: 'menor.uso_imagem', name: 'Uso de imagem do menor', description: 'Autorização ou recusa de uso de imagem do menor.' },
  { key: 'menor.ciencia_acompanhamento', name: 'Acompanhamento', description: 'Ciência sobre acompanhamento do responsável.' },
  { key: 'responsavel.nome_completo', name: 'Responsável legal', description: 'Nome completo do responsável legal.' },
  { key: 'responsavel.cpf', name: 'CPF responsável', description: 'CPF do responsável legal.' },
  { key: 'responsavel.rg', name: 'RG responsável', description: 'RG do responsável legal.' },
  { key: 'responsavel.telefone', name: 'Telefone responsável', description: 'Telefone/WhatsApp do responsável legal.' },
  { key: 'responsavel.email', name: 'E-mail responsável', description: 'E-mail do responsável legal.' },
  { key: 'responsavel.parentesco', name: 'Parentesco', description: 'Grau de parentesco com o menor.' },
  { key: 'galeria.fotos_inclusas', name: 'Fotos inclusas na galeria', description: 'Quantidade inclusa configurada na galeria.' },
  { key: 'galeria.valor_foto_extra', name: 'Valor da foto extra', description: 'Valor por foto extra da galeria.' },
  { key: 'galeria.prazo_selecao', name: 'Prazo de seleção', description: 'Prazo orientativo para seleção de fotos.' },
  { key: 'assinatura.testemunha_cliente_nome', name: 'Testemunha da modelo', description: 'Nome da testemunha da contratante/modelo.' },
  { key: 'assinatura.testemunha_cliente_cpf', name: 'CPF testemunha da modelo', description: 'CPF da testemunha da contratante/modelo.' },
  { key: 'assinatura.testemunha_cliente_email', name: 'E-mail testemunha da modelo', description: 'E-mail da testemunha da contratante/modelo.' },
  { key: 'assinatura.testemunha_mayra_nome', name: 'Testemunha da fotógrafa', description: 'Nome da testemunha da fotógrafa/contratada.' },
  { key: 'assinatura.testemunha_mayra_cpf', name: 'CPF testemunha da fotógrafa', description: 'CPF da testemunha da fotógrafa/contratada.' },
  { key: 'assinatura.testemunha_mayra_email', name: 'E-mail testemunha da fotógrafa', description: 'E-mail da testemunha da fotógrafa/contratada.' },
  { key: 'data.geracao', name: 'Data de geração', description: 'Data em que o contrato foi gerado.' },
  { key: 'cidade', name: 'Cidade', description: 'Cidade base do contrato.' },
  { key: 'foro', name: 'Foro', description: 'Foro eleito no contrato.' },
];

const knownPlaceholderKeys = new Set(contractTemplatePlaceholders.map((item) => item.key));

const escapeHtml = (value: unknown) =>
  sanitizePdfText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const stripScript = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, ' $1="#"');

export const sanitizeContractTemplateContent = (content: string) => stripScript(String(content ?? ''));

const money = (cents: any) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Math.max(0, Number(cents || 0)) / 100);

const firstText = (...values: any[]) => values.map((value) => sanitizePdfText(value)).find((value) => value.trim())?.trim() || '';

const isPlaceholderValue = (value: unknown) => {
  const text = String(value ?? '').trim();
  if (!text) return false;
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const digits = text.replace(/\D/g, '');
  return (
    /(^|\s)example\.com\b/i.test(text) ||
    /^testemunha da (cliente|mayra)$/i.test(normalized) ||
    (digits.length >= 5 && /^0+$/.test(digits))
  );
};

const firstRealText = (...values: any[]) => {
  for (const value of values) {
    const text = sanitizePdfText(value);
    if (text && !isPlaceholderValue(text)) return text;
  }
  return '';
};

const reviewText = (...values: any[]) => firstRealText(...values) || 'A definir';

const formatDate = (value?: any) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return firstText(value, 'A definir');
  return date.toLocaleDateString('pt-BR');
};

const formatCepInText = (value: any) =>
  sanitizePdfText(value).replace(/\b(\d{5})[-.\s]?(\d{3})\b/g, '$1-$2');

const fullAddress = (address: any = {}) =>
  firstText(
    formatCepInText(address.fullAddress),
    [
      address.street,
      address.number,
      address.complement,
      address.neighborhood,
      address.city,
      address.state,
      formatCep(address.zipCode) || address.zipCode,
    ].filter(Boolean).join(', '),
  );

const responseFromQuote = (quote: any = {}) => {
  const leadData = quote?.lead?.data ?? {};
  const byQuote = quote?.id ? leadData?.contractForms?.[String(quote.id)] : null;
  if (byQuote) return byQuote;
  const responses = Array.isArray(leadData.contractFormResponses) ? leadData.contractFormResponses : [];
  return responses.find((item: any) => Number(item.quoteId) === Number(quote?.id))
    || leadData.portfolioSessionFormResponse
    || leadData.portfolioSession
    || leadData.contractFormResponse
    || leadData
    || {};
};

const packageSnapshot = (quote: any = {}) => quote?.selectedPackageSnapshot ?? quote?.commercialSnapshot?.packageSnapshot ?? {};

const contextFromQuote = (quote: any = {}, contract?: any) => {
  const response = responseFromQuote(quote);
  const pkg = packageSnapshot(quote);
  const personal = response.personalData ?? {};
  const contact = response.contactData ?? {};
  const address = response.addressData ?? {};
  const service = response.serviceData ?? response.service ?? {};
  const payment = response.paymentData ?? {};
  const witness = response.witnessData ?? {};
  const mayraWitness = response.signers?.mayraWitness ?? response.mayraWitness ?? {};
  const gallery = contract?.gallery ?? {};
  const totalCents = Number(quote.totalCents ?? pkg.priceCents ?? 0);
  const reserveCents = Number(payment.reservationCents ?? payment.depositCents ?? Math.round(totalCents / 2));
  const remainingCents = Math.max(0, Number(payment.remainingCents ?? totalCents - reserveCents));
  const includedPhotos = Number(gallery.includedPhotosCount ?? pkg.photosIncluded ?? response.includedPhotosCount ?? 0);
  const extraPrice = Number(gallery.extraPhotoPriceCents ?? pkg.extraPhotoPriceCents ?? response.extraPhotoPriceCents ?? 3000);

  return {
    'contrato.id': reviewText(contract?.id ? String(contract.id) : quote.id ? String(quote.id) : ''),
    'formulario.submetido_em': reviewText(response.submittedAt, response.acceptanceLog?.acceptedAt),
    'contratante.nome_completo': reviewText(personal.fullName, quote.client?.name, quote.lead?.name, contract?.client?.name),
    'contratante.cpf': reviewText(formatCpf(personal.cpf) || personal.cpf),
    'contratante.rg': reviewText(formatRg(personal.rg) || personal.rg),
    'contratante.data_nascimento': reviewText(personal.birthDate),
    'contratante.nacionalidade': reviewText(personal.nationality),
    'contratante.estado_civil': reviewText(personal.civilStatus, personal.maritalStatus),
    'contratante.profissao': reviewText(personal.profession),
    'contratante.endereco_completo': reviewText(fullAddress(address)),
    'contratante.telefone': reviewText(formatPhone(contact.whatsapp || contact.phone || quote.client?.phone || quote.lead?.phone) || contact.whatsapp, contact.phone, quote.client?.phone, quote.lead?.phone),
    'contratante.email': reviewText(contact.email, quote.client?.email, quote.lead?.email),
    'contratante.instagram': reviewText(contact.instagram),
    'contratada.nome': 'Mayra Balboni Nunes',
    'contratada.cnpj': '36.221.785/0001-70',
    'contratada.email': officialContacts.contractsEmail,
    'servico.tipo': reviewText(service.serviceType, pkg.name, 'Ensaio fotográfico'),
    'servico.local': reviewText(service.location, service.place, 'São Paulo/SP'),
    'servico.endereco_local': reviewText(service.locationAddress, service.location, service.place),
    'servico.data': reviewText(service.desiredDate, service.availability, formatDate()),
    'servico.horario': reviewText(service.desiredTime, service.time),
    'servico.pacote': reviewText(pkg.name, quote.items?.[0]?.name, 'Pacote fotográfico'),
    'servico.fotos_inclusas': includedPhotos ? `${includedPhotos} foto(s)` : reviewText(service.photoQuantity, 'Conforme pacote aprovado'),
    'servico.duracao': reviewText(pkg.duration, service.duration, 'Conforme pacote aprovado'),
    'servico.quantidade_pessoas': reviewText(service.peopleCount),
    'servico.pessoas_fotografadas': reviewText(service.photographedNames, service.peopleNames),
    'servico.objetivo': reviewText(service.objective),
    'servico.observacoes': reviewText(service.observations),
    'pagamento.valor_original': reviewText(payment.originalValue),
    'pagamento.valor_total': money(totalCents),
    'pagamento.valor_reserva': money(reserveCents),
    'pagamento.valor_restante': money(remainingCents),
    'pagamento.forma': reviewText(payment.method, payment.paymentPreference, 'Pix/cartão conforme combinado'),
    'pagamento.condicoes': reviewText(payment.conditions, quote.notes, 'Conforme orçamento aprovado'),
    'uso_imagem.autorizacao': reviewText(response.imageUseConsent?.authorization),
    'uso_imagem.marcacao_instagram': reviewText(response.imageUseConsent?.instagramTag),
    'uso_imagem.instagram': reviewText(response.imageUseConsent?.tagInstagram),
    'menor.nome_completo': reviewText(response.minorData?.minorName),
    'menor.data_nascimento': reviewText(response.minorData?.minorBirthDate),
    'menor.rg': reviewText(formatRg(response.minorData?.minorRg) || response.minorData?.minorRg),
    'menor.uso_imagem': reviewText(response.minorData?.minorImageAuthorization),
    'menor.ciencia_acompanhamento': reviewText(response.minorData?.guardianAttendanceAware),
    'responsavel.nome_completo': reviewText(response.minorData?.legalGuardianName),
    'responsavel.cpf': reviewText(formatCpf(response.minorData?.legalGuardianCpf) || response.minorData?.legalGuardianCpf),
    'responsavel.rg': reviewText(formatRg(response.minorData?.legalGuardianRg) || response.minorData?.legalGuardianRg),
    'responsavel.telefone': reviewText(formatPhone(response.minorData?.legalGuardianPhone) || response.minorData?.legalGuardianPhone),
    'responsavel.email': reviewText(response.minorData?.legalGuardianEmail),
    'responsavel.parentesco': reviewText(response.minorData?.relationship),
    'galeria.fotos_inclusas': includedPhotos ? `${includedPhotos} foto(s)` : 'Conforme galeria',
    'galeria.valor_foto_extra': money(extraPrice),
    'galeria.prazo_selecao': reviewText(gallery.selectionDeadlineText, response.selectionDeadlineText, 'Prazo informado na galeria de escolha'),
    'assinatura.testemunha_cliente_nome': reviewText(witness.fullName, witness.name),
    'assinatura.testemunha_cliente_cpf': reviewText(formatCpf(witness.cpf) || witness.cpf),
    'assinatura.testemunha_cliente_email': reviewText(witness.email),
    'assinatura.testemunha_mayra_nome': reviewText(mayraWitness.name, mayraWitness.fullName, process.env.ZAPSIGN_MAYRA_WITNESS_NAME, process.env.MAYRA_WITNESS_NAME),
    'assinatura.testemunha_mayra_cpf': reviewText(formatCpf(mayraWitness.cpf || process.env.ZAPSIGN_MAYRA_WITNESS_CPF || process.env.MAYRA_WITNESS_CPF) || mayraWitness.cpf, process.env.ZAPSIGN_MAYRA_WITNESS_CPF, process.env.MAYRA_WITNESS_CPF),
    'assinatura.testemunha_mayra_email': reviewText(mayraWitness.email, process.env.ZAPSIGN_MAYRA_WITNESS_EMAIL, process.env.MAYRA_WITNESS_EMAIL),
    'data.geracao': formatDate(),
    cidade: 'São Paulo/SP',
    foro: 'Comarca de São Paulo/SP',
  };
};

export const sampleContractTemplateContext = () => contextFromQuote({
  id: 999,
  totalCents: 0,
  client: { name: 'A definir', email: 'A definir', phone: 'A definir' },
  lead: { name: 'A definir' },
  selectedPackageSnapshot: { name: 'A definir', photosIncluded: 0, duration: 'A definir' },
});

const portfolioSignatureSection = `
  <div class="signatures">
    <div class="line"><strong>MODELO</strong><br/>{{contratante.nome_completo}}</div>
    <div class="line"><strong>FOTÓGRAFA</strong><br/>{{contratada.nome}}</div>
  </div>
  <h2>Testemunhas</h2>
  <div class="signatures">
    <div class="line"><strong>TESTEMUNHA DA MODELO</strong><br/>Nome: {{assinatura.testemunha_cliente_nome}}<br/>CPF: {{assinatura.testemunha_cliente_cpf}}<br/>E-mail: {{assinatura.testemunha_cliente_email}}</div>
    <div class="line"><strong>TESTEMUNHA DA FOTÓGRAFA</strong><br/>Nome: {{assinatura.testemunha_mayra_nome}}<br/>CPF: {{assinatura.testemunha_mayra_cpf}}<br/>E-mail: {{assinatura.testemunha_mayra_email}}</div>
  </div>`;

const normalizePortfolioContractTemplateContent = (content: string) => {
  const raw = String(content ?? '');
  const oldPortfolioSignatureBlock =
    /<div class="signatures">\s*<div class="line">\s*MODELO\s*<br\s*\/?>\s*\{\{\s*contratante\.nome_completo\s*\}\}\s*<\/div>\s*<div class="line">\s*FOT[ÓO]GRAFA\s*<br\s*\/?>\s*\{\{\s*contratada\.nome\s*\}\}\s*<\/div>\s*<\/div>\s*<h2>\s*Testemunhas\s*<\/h2>\s*<div class="signatures">[\s\S]*?\{\{\s*assinatura\.testemunha_mayra_email\s*\}\}\s*<\/div>\s*<\/div>/i;
  if (oldPortfolioSignatureBlock.test(raw)) {
    return raw.replace(oldPortfolioSignatureBlock, portfolioSignatureSection);
  }
  return raw;
};

const baseStyle = `
  <style>
    body { font-family: Georgia, 'Times New Roman', serif; color:#151515; background:#f6f3ef; margin:0; padding:0; }
    .page { max-width: 920px; margin: 0 auto; background:#fff; padding: 56px 64px; box-shadow: 0 30px 80px rgba(0,0,0,.08); }
    h1 { margin:0; text-align:center; font-size:23px; line-height:1.3; text-transform:uppercase; }
    h2 { margin:30px 0 12px; font-size:15px; text-transform:uppercase; letter-spacing:.03em; }
    p, li { font-size:13.5px; line-height:1.75; }
    .meta { margin-top:18px; color:#555; text-align:center; font-size:12px; }
    .box { border:1px solid #ddd; border-radius:14px; padding:16px 18px; margin-top:18px; background:#fbfaf8; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 20px; }
    .signatures { display:grid; grid-template-columns:1fr 1fr; gap:52px; margin-top:58px; text-align:center; }
    .line { border-top:1px solid #222; padding-top:10px; }
    @media (max-width: 720px) { .page { padding: 36px 24px; } .grid, .signatures { grid-template-columns:1fr; } }
  </style>`;

const serviceDefaultTemplate = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8" />${baseStyle}<title>Contrato de Prestação de Serviços Fotográficos</title></head>
<body><div class="page">
  <h1>Contrato de Prestação de Serviços Fotográficos</h1>
  <div class="meta">Gerado em {{data.geracao}} · {{cidade}}</div>
  <p>Pelo presente instrumento particular, de um lado, <strong>CONTRATANTE</strong>: {{contratante.nome_completo}}, CPF {{contratante.cpf}}, RG {{contratante.rg}}, residente em {{contratante.endereco_completo}}, telefone {{contratante.telefone}}, e-mail {{contratante.email}}, Instagram {{contratante.instagram}}.</p>
  <p>De outro lado, <strong>CONTRATADA</strong>: {{contratada.nome}}, CNPJ {{contratada.cnpj}}, e-mail {{contratada.email}}, fotógrafa profissional, têm entre si justo e contratado o seguinte.</p>
  <h2>1. Objeto</h2>
  <p>O presente contrato tem como objeto a prestação de serviços fotográficos para {{servico.tipo}}, no local {{servico.local}}, em data {{servico.data}} e horário {{servico.horario}}, conforme disponibilidade e confirmação operacional da CONTRATADA.</p>
  <div class="box grid"><p><strong>Pacote:</strong> {{servico.pacote}}</p><p><strong>Fotos inclusas:</strong> {{servico.fotos_inclusas}}</p><p><strong>Duração:</strong> {{servico.duracao}}</p><p><strong>Local:</strong> {{servico.local}}</p></div>
  <h2>2. Valores e pagamento</h2>
  <p>O valor total do contrato é {{pagamento.valor_total}}. A reserva/sinal é {{pagamento.valor_reserva}} e o valor restante é {{pagamento.valor_restante}}.</p>
  <p>Forma de pagamento: {{pagamento.forma}}. Condições: {{pagamento.condicoes}}.</p>
  <p>A data do ensaio somente será considerada confirmada após contrato assinado e pagamento confirmado. Até esse momento, qualquer data escolhida será tratada como pré-reserva.</p>
  <h2>3. Execução, agenda e responsabilidades</h2>
  <p>A CONTRATADA compromete-se a executar o ensaio com técnica profissional, equipamentos adequados e direção compatível com seu portfólio e padrão artístico. A CONTRATANTE compromete-se a comparecer pontualmente, preparada para o ensaio e observando as orientações da CONTRATADA.</p>
  <p>Atrasos superiores a 15 minutos podem reduzir proporcionalmente o tempo de ensaio, sem extensão automática, compensação ou reembolso. Custos de locação, deslocamento, autorizações, taxas do local, produção, beleza, figurino ou terceiros serão de responsabilidade da CONTRATANTE quando não estiverem expressamente incluídos no pacote.</p>
  <h2>4. Entrega, seleção e galeria</h2>
  <p>As fotos serão disponibilizadas em galeria de escolha, quando aplicável. A galeria poderá conter {{galeria.fotos_inclusas}} e fotos extras no valor de {{galeria.valor_foto_extra}} cada, conforme configuração da galeria. Prazo de seleção: {{galeria.prazo_selecao}}.</p>
  <p>A entrega final ocorrerá em galeria online ou link digital após seleção e edição. Fotos extras serão entregues após confirmação do respectivo pagamento.</p>
  <h2>5. Uso de imagem, direitos autorais e padrão artístico</h2>
  <p>As imagens são obras protegidas pela Lei nº 9.610/98 e permanecem de titularidade autoral da CONTRATADA. O contrato não transfere direitos autorais, concedendo à CONTRATANTE licença de uso das imagens finais entregues dentro dos limites contratados.</p>
  <p>A CONTRATANTE não poderá editar, alterar, aplicar filtros, remover créditos ou descaracterizar as imagens finais sem autorização. O uso público pela CONTRATADA dependerá das autorizações registradas no formulário contratual ou autorização posterior.</p>
  <h2>6. Reagendamento, cancelamento e força maior</h2>
  <p>Reagendamentos devem ser solicitados por escrito e dependem de disponibilidade. Cancelamentos, não comparecimento e pedidos fora do prazo seguirão as condições comerciais aprovadas. Caso fortuito ou força maior poderá justificar reagendamento sem penalidade, mediante comunicação entre as partes.</p>
  <h2>7. Proteção de dados</h2>
  <p>Os dados pessoais serão utilizados para elaboração, execução e arquivamento do contrato, organização do ensaio, comunicação, entrega das fotos e cumprimento de obrigações legais, com acesso restrito e tratamento compatível com a finalidade contratual.</p>
  <h2>8. Foro</h2>
  <p>Fica eleito o foro da {{foro}} para dirimir controvérsias decorrentes deste contrato.</p>
  <p style="margin-top:34px;">{{cidade}}, {{data.geracao}}.</p>
  <div class="signatures"><div class="line">CONTRATANTE<br/>{{contratante.nome_completo}}</div><div class="line">CONTRATADA<br/>{{contratada.nome}}</div></div>
  <h2>Testemunhas</h2>
  <div class="signatures"><div class="line">{{assinatura.testemunha_cliente_nome}}<br/>CPF: {{assinatura.testemunha_cliente_cpf}}<br/>E-mail: {{assinatura.testemunha_cliente_email}}</div><div class="line">{{assinatura.testemunha_mayra_nome}}<br/>CPF: {{assinatura.testemunha_mayra_cpf}}<br/>E-mail: {{assinatura.testemunha_mayra_email}}</div></div>
</div></body></html>`;

const portfolioDefaultTemplate = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8" />${baseStyle}<title>Contrato de Autorização de Uso de Imagem e Ensaio de Portfólio</title></head>
<body><div class="page">
  <h1>Contrato de Autorização de Uso de Imagem e Ensaio de Portfólio</h1>
  <div class="meta">Gerado em {{data.geracao}} · {{cidade}}</div>
  <p><strong>FOTÓGRAFA:</strong> {{contratada.nome}}, CNPJ {{contratada.cnpj}}, e-mail {{contratada.email}}.</p>
  <p><strong>MODELO:</strong> {{contratante.nome_completo}}, CPF {{contratante.cpf}}, RG {{contratante.rg}}, residente em {{contratante.endereco_completo}}, telefone {{contratante.telefone}}, e-mail {{contratante.email}}, Instagram {{contratante.instagram}}.</p>
  <div class="box grid"><p><strong>Tipo:</strong> {{servico.tipo}}</p><p><strong>Local:</strong> {{servico.local}}</p><p><strong>Data:</strong> {{servico.data}}</p><p><strong>Horário:</strong> {{servico.horario}}</p><p><strong>Fotos inclusas:</strong> {{galeria.fotos_inclusas}}</p><p><strong>Foto extra:</strong> {{galeria.valor_foto_extra}}</p></div>
  <h2>1. Objeto</h2>
  <p>O presente contrato tem como objeto a realização de ensaio fotográfico de portfólio e a autorização de uso de imagem da MODELO em favor da FOTÓGRAFA para portfólio, divulgação profissional, redes sociais, website, materiais institucionais e demais usos previstos neste instrumento.</p>
  <h2>2. Natureza do Ensaio de Portfólio</h2>
  <p>A MODELO declara estar ciente de que o ensaio tem finalidade de portfólio e divulgação profissional da FOTÓGRAFA, sem pagamento de cachê, remuneração financeira ou promessa de contratação futura. Como contrapartida, receberá as fotos tratadas inclusas estabelecidas neste contrato e na galeria de escolha.</p>
  <h2>3. Condições do Ensaio</h2>
  <p>A MODELO compromete-se a comparecer pontualmente, preparada para o ensaio e observando as orientações de direção, poses, styling, iluminação e ritmo conduzidas pela FOTÓGRAFA. A FOTÓGRAFA será responsável pela condução técnica e criativa dentro de seu estilo autoral.</p>
  <h2>4. Galeria de Escolha, Fotos Inclusas e Extras</h2>
  <p>Após o ensaio, será disponibilizada galeria privada para seleção. A MODELO poderá selecionar sem custo adicional {{galeria.fotos_inclusas}}. Fotos adicionais serão opcionais e terão valor de {{galeria.valor_foto_extra}} por imagem, prevalecendo sempre o valor configurado na galeria da MODELO.</p>
  <p>Previews/provas da galeria de escolha não correspondem à entrega final e não podem ser baixados, editados, publicados, printados, reutilizados ou divulgados sem autorização expressa da FOTÓGRAFA.</p>
  <h2>5. Prazo de Seleção e Entrega</h2>
  <p>A seleção deverá ser realizada no prazo informado pela FOTÓGRAFA: {{galeria.prazo_selecao}}. A entrega final das imagens editadas será feita por galeria online ou link privado após seleção e, quando houver extras, após confirmação do pagamento correspondente.</p>
  <h2>6. Cancelamento, Atraso e Não Comparecimento</h2>
  <p>Em caso de cancelamento pela MODELO, não haverá valor a devolver em razão da natureza não onerosa do ensaio. Não comparecimento ou atraso relevante poderá ocasionar cancelamento ou redução do tempo de ensaio, conforme disponibilidade da FOTÓGRAFA e do local.</p>
  <h2>7. Autorização de Uso de Imagem</h2>
  <p>A MODELO autoriza, de forma livre, expressa, informada e consciente, o uso de sua imagem nas fotografias produzidas no ensaio, a título gratuito, por prazo indeterminado, em território nacional e internacional, para fins artísticos, institucionais, promocionais, editoriais e de divulgação profissional da FOTÓGRAFA.</p>
  <p>A autorização não permite cessão, venda ou licenciamento das imagens a terceiros para campanhas comerciais de marcas, empresas ou produtos sem autorização prévia e expressa da MODELO.</p>
  <h2>8. Limites de Uso pela Modelo</h2>
  <p>A MODELO poderá utilizar as fotos finais entregues para uso pessoal e redes sociais, preservando autoria, créditos e tratamento final. Não poderá vender, ceder, licenciar, alterar, aplicar filtros ou utilizar comercialmente as imagens para terceiros sem autorização prévia da FOTÓGRAFA.</p>
  <h2>9. Direitos Autorais e Padrão Artístico</h2>
  <p>As fotografias são obras intelectuais protegidas pela Lei nº 9.610/98 e permanecem de titularidade exclusiva da FOTÓGRAFA. A MODELO reconhece o caráter autoral do trabalho e que insatisfação subjetiva não caracteriza falha de prestação.</p>
  <h2>10. Declarações da Modelo</h2>
  <p>A MODELO declara ser maior de 18 anos e plenamente capaz; que seus dados são verdadeiros; que compreendeu as condições do Ensaio de Portfólio; que não receberá remuneração financeira; que fotos extras são opcionais; que autorizou o uso de imagem; e que leu e aceitou este contrato.</p>
  <h2>11. Proteção de Dados</h2>
  <p>Os dados pessoais serão usados para elaboração, execução e arquivamento do contrato, organização do ensaio, comunicação, entrega das fotos e cumprimento de obrigações legais, com acesso restrito.</p>
  <h2>12. Caso Fortuito, Força Maior e Foro</h2>
  <p>A FOTÓGRAFA não será responsabilizada por descumprimento decorrente de caso fortuito ou força maior. Fica eleito o foro da {{foro}} para dirimir controvérsias decorrentes deste contrato.</p>
  <p style="margin-top:34px;">{{cidade}}, {{data.geracao}}.</p>
${portfolioSignatureSection}
</div></body></html>`;

const sampleOfficialQuote = (type: ContractTemplateType) => ({
  id: '{{contrato.id}}',
  totalCents: 0,
  currency: 'BRL',
  client: { name: '{{contratante.nome_completo}}', email: '{{contratante.email}}', phone: '{{contratante.telefone}}' },
  lead: {
    name: '{{contratante.nome_completo}}',
    source: type === CONTRACT_TEMPLATE_PORTFOLIO ? 'portfolio_session_form' : 'formulario_contrato_publico',
    data: type === CONTRACT_TEMPLATE_PORTFOLIO
      ? {
          portfolioSessionFormResponse: {
            contractType: CONTRACT_TEMPLATE_PORTFOLIO,
            generatedAt: '{{data.geracao}}',
            submittedAt: '{{formulario.submetido_em}}',
            personalData: { fullName: '{{contratante.nome_completo}}', cpf: '{{contratante.cpf}}', rg: '{{contratante.rg}}', birthDate: '{{contratante.data_nascimento}}' },
            contactData: { whatsapp: '{{contratante.telefone}}', email: '{{contratante.email}}', instagram: '{{contratante.instagram}}' },
            addressData: { fullAddress: '{{contratante.endereco_completo}}' },
            serviceData: { serviceType: 'Ensaio de Portfólio', location: '{{servico.local}}', desiredDate: '{{servico.data}}', desiredTime: '{{servico.horario}}' },
            witnessData: { fullName: '{{assinatura.testemunha_cliente_nome}}', cpf: '{{assinatura.testemunha_cliente_cpf}}', email: '{{assinatura.testemunha_cliente_email}}' },
          },
        }
      : {
          contractForms: {
            '{{contrato.id}}': {
              contractType: type,
              generatedAt: '{{data.geracao}}',
              submittedAt: '{{formulario.submetido_em}}',
              personalData: { fullName: '{{contratante.nome_completo}}', cpf: '{{contratante.cpf}}', rg: '{{contratante.rg}}', birthDate: '{{contratante.data_nascimento}}', civilStatus: '{{contratante.estado_civil}}', profession: '{{contratante.profissao}}', nationality: '{{contratante.nacionalidade}}' },
              contactData: { phone: '{{contratante.telefone}}', email: '{{contratante.email}}', instagram: '{{contratante.instagram}}' },
              addressData: { fullAddress: '{{contratante.endereco_completo}}' },
              serviceConfirmation: { packageName: '{{servico.pacote}}', photosIncluded: '{{servico.fotos_inclusas}}', serviceType: '{{servico.tipo}}', location: '{{servico.local}}', locationAddress: '{{servico.endereco_local}}', peopleCount: '{{servico.quantidade_pessoas}}', photographedNames: '{{servico.pessoas_fotografadas}}', objective: '{{servico.objetivo}}', observations: '{{servico.observacoes}}', extraPhotoPrice: '{{galeria.valor_foto_extra}}' },
              paymentData: { method: '{{pagamento.forma}}', originalValue: '{{pagamento.valor_original}}', totalValue: '{{pagamento.valor_total}}', reservationValue: '{{pagamento.valor_reserva}}', remainingValue: '{{pagamento.valor_restante}}', conditions: '{{pagamento.condicoes}}' },
              imageUseConsent: { authorization: '{{uso_imagem.autorizacao}}', instagramTag: '{{uso_imagem.marcacao_instagram}}', tagInstagram: '{{uso_imagem.instagram}}' },
              minorData: type === CONTRACT_TEMPLATE_SERVICE_MINOR
                ? { hasMinors: 'Sim', minorName: '{{menor.nome_completo}}', minorBirthDate: '{{menor.data_nascimento}}', minorRg: '{{menor.rg}}', legalGuardianName: '{{responsavel.nome_completo}}', legalGuardianCpf: '{{responsavel.cpf}}', legalGuardianRg: '{{responsavel.rg}}', legalGuardianPhone: '{{responsavel.telefone}}', legalGuardianEmail: '{{responsavel.email}}', relationship: '{{responsavel.parentesco}}', minorImageAuthorization: '{{menor.uso_imagem}}', guardianAttendanceAware: '{{menor.ciencia_acompanhamento}}' }
                : { hasMinors: 'Não' },
              witnessData: { fullName: '{{assinatura.testemunha_cliente_nome}}', cpf: '{{assinatura.testemunha_cliente_cpf}}', email: '{{assinatura.testemunha_cliente_email}}' },
            },
          },
        },
  },
  selectedPackageSnapshot: {
    contractType: type,
    name: type === CONTRACT_TEMPLATE_PORTFOLIO ? 'Ensaio de Portfólio' : '{{servico.pacote}}',
    packageName: type === CONTRACT_TEMPLATE_PORTFOLIO ? 'Ensaio de Portfólio' : '{{servico.pacote}}',
    photosIncluded: '{{servico.fotos_inclusas}}',
    extraPhotoPrice: '{{galeria.valor_foto_extra}}',
  },
  items: [{ name: type === CONTRACT_TEMPLATE_PORTFOLIO ? 'Ensaio de Portfólio' : '{{servico.pacote}}', isSelected: true, quantity: 1 }],
});

const officialDefaultContent = (type: ContractTemplateType) => {
  const requestedType =
    type === CONTRACT_TEMPLATE_PORTFOLIO
      ? OFFICIAL_CONTRACT_PORTFOLIO
      : type === CONTRACT_TEMPLATE_SERVICE_MINOR
        ? OFFICIAL_CONTRACT_SERVICE_MINOR
        : OFFICIAL_CONTRACT_SERVICE;
  return renderOfficialContractHtml(sampleOfficialQuote(type), null, requestedType).html;
};

export const defaultContractTemplates: Record<ContractTemplateType, { name: string; content: string }> = {
  SERVICE_CONTRACT: {
    name: contractTemplateLabels.SERVICE_CONTRACT,
    content: officialDefaultContent(CONTRACT_TEMPLATE_SERVICE),
  },
  SERVICE_CONTRACT_MINOR: {
    name: contractTemplateLabels.SERVICE_CONTRACT_MINOR,
    content: officialDefaultContent(CONTRACT_TEMPLATE_SERVICE_MINOR),
  },
  PORTFOLIO_SESSION_CONTRACT: {
    name: contractTemplateLabels.PORTFOLIO_SESSION_CONTRACT,
    content: officialDefaultContent(CONTRACT_TEMPLATE_PORTFOLIO),
  },
};

const placeholderRegex = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

export const validateContractTemplateContent = (content: string) => {
  const matches = [...String(content ?? '').matchAll(placeholderRegex)].map((match) => match[1]);
  const unknownPlaceholders = [...new Set(matches.filter((key) => !knownPlaceholderKeys.has(key)))];
  const openCount = (String(content ?? '').match(/\{\{/g) ?? []).length;
  const closeCount = (String(content ?? '').match(/\}\}/g) ?? []).length;
  const brokenPlaceholders: string[] = [];
  if (openCount !== closeCount) brokenPlaceholders.push('Há chaves de placeholder abertas/fechadas em quantidade diferente.');
  return {
    unknownPlaceholders,
    brokenPlaceholders,
    isEmpty: !String(content ?? '').trim(),
  };
};

export const renderContractTemplate = (content: string, context: Record<string, any>) => {
  const unresolved = new Set<string>();
  const html = sanitizeContractTemplateContent(content).replace(placeholderRegex, (full, key) => {
    if (!knownPlaceholderKeys.has(key) || context[key] == null || context[key] === '') {
      unresolved.add(key);
      return full;
    }
    return escapeHtml(context[key]);
  });
  return { html, unresolvedPlaceholders: [...unresolved] };
};

export const ensureDefaultContractTemplates = async (prisma: PrismaLike) => {
  const templates = [];
  await prisma.contractTemplate.updateMany({
    where: { type: { in: ['SERVICE_PHOTOGRAPHY', 'PORTFOLIO_SESSION'] } },
    data: { isActive: false },
  } as any);
  for (const type of contractTemplateTypes) {
    const defaults = defaultContractTemplates[type];
    const current = await prisma.contractTemplate.findUnique({ where: { type } } as any);
    const normalizedContent = current && type === CONTRACT_TEMPLATE_PORTFOLIO
      ? normalizePortfolioContractTemplateContent(current.content)
      : current?.content;
    const shouldRefreshLegacyDefault =
      current &&
      current.version === 1 &&
      (current.content === serviceDefaultTemplate || current.content === portfolioDefaultTemplate);
    const shouldRefreshDemoContent =
      current &&
      /Cliente de Demonstração|Modelo de Demonstração|cliente\.demo@mayrabalboni\.test|modelo\.demo@mayrabalboni\.test|Testemunha Cliente|Testemunha Modelo|R\$ 1\.800,00|123\.456\.789/i.test(current.content);
    const contentChanged = Boolean(current && (normalizedContent !== current.content || shouldRefreshLegacyDefault || shouldRefreshDemoContent));
    const template = current
      ? await prisma.contractTemplate.update({
          where: { type },
          data: {
            name: defaults.name,
            isActive: true,
            ...(contentChanged ? { content: shouldRefreshLegacyDefault || shouldRefreshDemoContent ? defaults.content : normalizedContent, version: { increment: 1 } } : {}),
          },
        } as any)
      : await prisma.contractTemplate.create({
          data: {
            type,
            name: defaults.name,
            content: defaults.content,
            version: 1,
            isActive: true,
          },
        } as any);
    templates.push(template);
  }
  return templates;
};

export const getActiveContractTemplate = async (prisma: PrismaLike, type: ContractTemplateType) => {
  await ensureDefaultContractTemplates(prisma);
  return prisma.contractTemplate.findUnique({ where: { type } } as any);
};

export const updateContractTemplate = async (
  prisma: PrismaLike,
  type: ContractTemplateType,
  input: { content: string; updatedBy?: number | null },
) => {
  const cleanContent = sanitizeContractTemplateContent(input.content);
  const validation = validateContractTemplateContent(cleanContent);
  if (validation.isEmpty) {
    const error: any = new Error('Modelo de contrato não pode ficar vazio.');
    error.statusCode = 400;
    error.validation = validation;
    throw error;
  }
  const current = await getActiveContractTemplate(prisma, type);
  const updated = await prisma.contractTemplate.update({
    where: { type },
    data: {
      content: cleanContent,
      version: { increment: 1 },
      updatedBy: input.updatedBy ?? null,
    } as any,
  });
  await recordActivityEvent(prisma, {
    type: 'CONTRACT_TEMPLATE_UPDATED',
    data: {
      templateType: type,
      templateId: updated.id,
      previousVersion: current?.version ?? null,
      version: updated.version,
      updatedBy: input.updatedBy ?? null,
      unknownPlaceholders: validation.unknownPlaceholders,
      brokenPlaceholderCount: validation.brokenPlaceholders.length,
    },
  });
  return { template: updated, validation };
};

export const resetContractTemplateToDefault = async (
  prisma: PrismaLike,
  type: ContractTemplateType,
  updatedBy?: number | null,
) => updateContractTemplate(prisma, type, { content: defaultContractTemplates[type].content, updatedBy });

export const renderTemplateForContract = async (prisma: PrismaLike, type: ContractTemplateType, quote: any, contract?: any) => {
  const template = await getActiveContractTemplate(prisma, type);
  const requestedType =
    type === CONTRACT_TEMPLATE_PORTFOLIO
      ? OFFICIAL_CONTRACT_PORTFOLIO
      : type === CONTRACT_TEMPLATE_SERVICE_MINOR
        ? OFFICIAL_CONTRACT_SERVICE_MINOR
        : OFFICIAL_CONTRACT_SERVICE;
  const rendered = renderOfficialContractHtml(quote, contract, requestedType);
  return {
    html: rendered.html,
    unresolvedPlaceholders: [],
    templateSnapshot: {
      type: rendered.type,
      templateType: template.type,
      name: template.name,
      version: template.version,
      renderedAt: new Date().toISOString(),
      source: 'official_backend_renderer',
      unresolvedPlaceholders: [],
    },
  };
};

export const renderTemplatePreview = async (prisma: PrismaLike, type: ContractTemplateType, content?: string) => {
  const template = content == null ? await getActiveContractTemplate(prisma, type) : null;
  return renderContractTemplate(content ?? template.content, sampleContractTemplateContext());
};

export const publicContractTemplate = (template: any) => ({
  id: template.id,
  type: template.type,
  name: template.name,
  content: template.content,
  version: template.version,
  isActive: template.isActive,
  updatedBy: template.updatedBy ?? null,
  createdAt: template.createdAt,
  updatedAt: template.updatedAt,
});
