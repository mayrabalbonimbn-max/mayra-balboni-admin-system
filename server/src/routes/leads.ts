import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { prisma } from '../lib/prisma.js';
import { cleanPublicLeadData, cleanString, optionalString } from '../lib/validation.js';
import { recordActivityEvent } from '../services/workflow.js';
import { createAutomationTaskIfEnabled, runAutomationIfEnabled } from '../services/automation.js';
import { commercialSnapshot, listCommercialPackages, packageSnapshot } from '../services/commercial.js';
import { notifyForm1Submitted } from '../services/emailNotifications.js';

const router = express.Router();
const publicLeadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, keyPrefix: 'lead-public' });
const ADMIN_APP_HOST = process.env.ADMIN_PUBLIC_URL || process.env.ADMIN_URL || 'https://admin.mayrabalboni.com.br';

const allowedLeadStatuses = ['NEW', 'CONTACTED', 'QUALIFIED', 'BOOKED', 'LOST', 'ARCHIVED'] as const;
type LeadStatusValue = (typeof allowedLeadStatuses)[number];

const form1ConsentTexts = {
  privacyPolicy: 'Li e aceito a Política de Privacidade.',
  contact: 'Autorizo contato por WhatsApp e/ou e-mail sobre esta consulta de ensaio.',
  budgetInquiry: 'Concordo que meus dados sejam usados para análise da proposta e preparação de um orçamento personalizado.',
} as const;

const requestIpFrom = (req: express.Request) => {
  const forwarded = req.get('x-forwarded-for')?.split(',')[0]?.trim();
  return cleanString(forwarded || req.ip || req.socket.remoteAddress, 80);
};

const adminLeadLink = (leadId: number) => `${ADMIN_APP_HOST.replace(/\/+$/, '')}/admin/leads?leadId=${leadId}`;

const parseLeadStatus = (value: any): LeadStatusValue | undefined => {
  if (!value || typeof value !== 'string') return undefined;
  const upper = value.toUpperCase();
  if ((allowedLeadStatuses as readonly string[]).includes(upper)) return upper as LeadStatusValue;
  return;
};

const createTaskForLead = async (lead: any, kind: 'FOLLOW_UP' | 'REMINDER' | 'REACTIVATION', dueAt: Date, title: string, body?: string | null) => {
  try {
    await createAutomationTaskIfEnabled(prisma, 'LEAD_FOLLOW_UP_TASKS', {
      kind,
      dueAt,
      title,
      body: body ?? null,
      leadId: lead.id,
      clientId: lead.clientId ?? null,
      metadata: { source: 'lead_route' },
    });
  } catch (error) {
    console.error('Create task error:', error);
  }
};

const ensureClientForLead = async (lead: any) => {
  let clientId: number | null = lead.clientId ?? null;
  if (clientId) return clientId;

  const OR = [
    ...(lead.email ? [{ email: lead.email }] : []),
    ...(lead.phone ? [{ phone: lead.phone }] : []),
  ];

  const existing = OR.length ? await prisma.client.findFirst({ where: { OR } } as any) : null;
  if (existing) {
    clientId = existing.id;
    await prisma.lead.update({ where: { id: lead.id }, data: { clientId } } as any);
    await prisma.activityEvent.create({
      data: {
        type: 'LEAD_LINKED_TO_CLIENT',
        leadId: lead.id,
        clientId,
        data: { matchedBy: lead.email && existing.email === lead.email ? 'email' : 'phone' },
      } as any,
    });
    return clientId;
  }

  const client = await prisma.client.create({
    data: {
      name: lead.name,
      email: lead.email ?? null,
      phone: lead.phone ?? null,
      notes: lead.message ?? null,
    } as any,
  });
  clientId = client.id;
  await prisma.lead.update({ where: { id: lead.id }, data: { clientId } } as any);
  await prisma.activityEvent.create({
    data: {
      type: 'CLIENT_CREATED_FROM_LEAD',
      leadId: lead.id,
      clientId,
      data: { source: lead.source ?? null },
    } as any,
  });
  return clientId;
};

const createAutoQuote = async (leadId: number, leadData?: any, clientId?: number | null) => {
  try {
    const data = leadData || {};
    const packages = await listCommercialPackages(prisma);
    if (!packages.length) return null;
    const service = data.service ?? {
      serviceType: data.tipoEnsaio || data.serviceType || '',
      photoQuantity: data.qtdFotos || data.quantidadeFotos || data.photos || '',
      location: data.localPreferencial || data.local || '',
      objective: data.objetivo || data.objective || '',
      style: data.estilo || data.style || '',
      company: data.companhia || data.company || '',
      investment: data.investimento || data.budget || '',
      observations: data.observacoes || data.message || '',
    };
    const recommendation = recommendPackageForBriefing({ service, budget: data.budget ?? {} }, packages);
    const selectedPackage = recommendation.package;
    if (!selectedPackage) return null;

    const items = [
      {
        name: selectedPackage.name,
        description: selectedPackage.description || `${selectedPackage.photosIncluded} fotos editadas profissionalmente. Duração: ${selectedPackage.duration}.`,
        kind: 'PACKAGE',
        quantity: 1,
        unitPriceCents: Number(selectedPackage.priceCents || 0),
        isSelected: true,
        isOptional: false
      }
    ];

    const settingsSnapshot = await commercialSnapshot(prisma);
    const snapshot = packageSnapshot(selectedPackage);

    const notes = [
      (settingsSnapshot.conditions as any)?.quoteBaseText || 'Base interna gerada pelo formulário de briefing. Revisar antes de enviar ao cliente.',
      `Pacote recomendado: ${selectedPackage.name}`,
      `Motivo da recomendação: ${recommendation.reason}`,
      `Valor interno de referência: R$ ${Math.round(Number(selectedPackage.priceCents || 0) / 100)}`,
      `Fotos inclusas: ${selectedPackage.photosIncluded}`,
      `Duração: ${selectedPackage.duration}`,
    ].join('\n');

    const quote = await prisma.quote.create({
      data: {
        leadId,
        clientId: clientId ?? null,
        status: 'DRAFT',
        currency: 'BRL',
        notes,
        subtotalCents: Number(selectedPackage.priceCents || 0),
        totalCents: Number(selectedPackage.priceCents || 0),
        selectedPackageSnapshot: snapshot,
        commercialSnapshot: settingsSnapshot,
        items: {
          create: items
        }
      } as any
    });
    return quote;
  } catch (error) {
    console.error('Create auto quote error:', error);
    return null;
  }
};

const cleanNestedStringMap = (source: any, spec: Record<string, number>) => {
  const result: Record<string, string> = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return result;
  for (const [key, max] of Object.entries(spec)) {
    const value = cleanString(source[key], max);
    if (value) result[key] = value;
  }
  return result;
};

const cleanFormularioPayload = (body: any) => {
  const inquiry = body?.inquiry && typeof body.inquiry === 'object' && !Array.isArray(body.inquiry) ? body.inquiry : null;
  if (inquiry) {
    const contractor = {
      fullName: cleanString(inquiry.nome, 140),
      phone: cleanString(inquiry.whatsapp, 40),
      email: cleanString(inquiry.email, 180),
    };
    const service = {
      serviceType: cleanString(inquiry.tipoEnsaio, 80),
      selfImage: cleanString(inquiry.comoQuerSeEnxergar, 1200),
      expectation: cleanString(inquiry.expectativa, 1200),
      insecurity: cleanString(inquiry.insegurancas, 1200),
      photoQuantity: cleanString(inquiry.quantidadeFotos, 40),
      didShootBefore: cleanString(inquiry.fezEnsaioAntes, 20),
      references: cleanString(inquiry.referencias, 1200),
      desiredDate: cleanString(inquiry.quando, 80),
      investment: cleanString(inquiry.investimento, 80),
      objective: cleanString(inquiry.objetivo, 120),
      style: cleanString(inquiry.estilo, 120),
      location: cleanString(inquiry.local, 120),
      company: cleanString(inquiry.companhia, 120),
      observations: cleanString(inquiry.observacoes, 1500),
      privacyPolicyConsent: Boolean(inquiry.aceitePrivacidade),
      contactConsent: Boolean(inquiry.autorizacaoContato),
      budgetProcessingConsent: Boolean(inquiry.tratamentoOrcamento),
      privacyConsent: Boolean(inquiry.consentimento || (inquiry.aceitePrivacidade && inquiry.autorizacaoContato && inquiry.tratamentoOrcamento)),
    };
    return { contractor, service, budget: { investment: service.investment }, rawInquiry: inquiry };
  }

  const contractor = cleanNestedStringMap(body?.contractor, {
    fullName: 140,
    phone: 40,
    email: 180,
    instagram: 80,
  });
  const service = cleanNestedStringMap(body?.service, {
    serviceType: 80,
    desiredDate: 24,
    location: 180,
    settingPreference: 80,
    peopleCount: 40,
    objective: 1000,
    creativeReferences: 1200,
    extras: 800,
    observations: 1500,
  });
  const budget = cleanNestedStringMap(body?.budget, {
    paymentPreference: 120,
  });

  return { contractor, service, budget };
};

const getPackageById = (packages: any[], id: string) =>
  packages.find((item) => item.packageKey === id || item.id === id) ?? packages[0];

const recommendPackageForBriefing = (payload: any, packages: any[]) => {
  const service = payload.service ?? {};
  const requestedPhotos = String(service.photoQuantity || service.peopleCount || '').toLowerCase();
  const requestedInvestment = String(service.investment || payload.budget?.investment || payload.budget?.paymentPreference || '').toLowerCase();
  const requestedLocation = String(service.location || service.settingPreference || '').toLowerCase();
  const requestedStyle = String(service.style || service.creativeReferences || '').toLowerCase();
  const requestedObjective = String(service.objective || '').toLowerCase();
  const requestedCompany = String(service.company || '').toLowerCase();
  const text = [
    service.serviceType,
    service.objective,
    service.selfImage,
    service.expectation,
    service.insecurity,
    service.photoQuantity,
    service.didShootBefore,
    service.references,
    service.investment,
    service.style,
    service.company,
    service.creativeReferences,
    service.settingPreference,
    service.peopleCount,
    service.desiredDate,
    service.location,
    service.extras,
    service.observations,
  ].filter(Boolean).join(' ').toLowerCase();

  const peopleCount = Number.parseInt(String(service.peopleCount ?? '').replace(/\D/g, ''), 10) || 1;
  const wantsStudio = /est[uú]dio|studio/.test(`${requestedLocation} ${text}`);
  const wantsExternal = /externo|street|urbano|rua|cidade|parque|praia|loca[cç][aã]o/.test(`${requestedLocation} ${requestedStyle} ${text}`);
  const production = /marca|branding|campanha|produto|cole[cç][aã]o|produ[cç][aã]o|look|looks|varia[cç][oõ]es|equipe|portf[oó]lio/.test(
    `${requestedObjective} ${requestedCompany} ${text}`,
  );
  const lowInvestment = /at[eé]\s*r\$\s*800|baixo/.test(requestedInvestment);
  const highInvestment = /acima|1\.000\s*a\s*r?\$?\s*1\.500|1000\s*a\s*1500|1\.500|1500|2\.000|2000/.test(requestedInvestment);
  const wants50Plus = /50|60|50\+/.test(requestedPhotos);
  const wants40 = /40/.test(requestedPhotos);
  const wants30 = /30/.test(requestedPhotos);
  const wants25 = /25/.test(requestedPhotos);
  const wants20 = /20/.test(requestedPhotos);
  const wants15 = /15/.test(requestedPhotos);
  const fullDay = wants50Plus || /di[aá]ria|8h|8 horas|dia inteiro|campanha completa/.test(text) || (production && /equipe|marca|campanha/.test(requestedCompany));
  const halfDay = wants30 || wants40 || /meia di[aá]ria|4h|4 horas|v[aá]rios looks|mais looks|muitas varia[cç][oõ]es/.test(text);
  const premium = wants25 || highInvestment || /premium|completo|muitas fotos|mais fotos|refinado|profissional|impactante|conceitual|editorial/.test(text) || peopleCount >= 3;

  let id = 'street_editorial';
  const reasons: string[] = [];

  if (fullDay) {
    id = premium || wants50Plus ? 'studio_fullday_premium' : 'studio_fullday_editorial';
    reasons.push('quantidade de fotos/objetivo sugere diária completa');
  } else if (halfDay || (production && (wants30 || wants40))) {
    id = wants40 || premium ? 'studio_halfday_premium' : 'studio_halfday_editorial';
    reasons.push('briefing indica meia diária para mais variações');
  } else if (wantsStudio) {
    if (wants15 && lowInvestment) id = 'studio_essencial';
    else if (wants20 || production) id = 'studio_editorial';
    else if (wants25 || premium) id = 'studio_premium';
    else id = 'studio_editorial';
    reasons.push('preferência declarada por estúdio');
  } else if (wantsExternal) {
    if (wants15 || lowInvestment) id = 'street_essencial';
    else if (wants25 || premium) id = 'street_premium';
    else id = 'street_editorial';
    reasons.push('preferência por externo/street');
  } else if (production || premium) {
    id = highInvestment ? 'studio_premium' : 'street_premium';
    reasons.push('objetivo sugere entrega editorial/premium');
  } else if (wants15) {
    id = 'street_essencial';
    reasons.push('pedido inicial com 15 fotos');
  } else if (wants20) {
    id = 'street_editorial';
    reasons.push('pedido inicial com 20 fotos');
  } else {
    id = 'street_editorial';
    reasons.push('respostas vagas; pacote intermediário para revisão');
  }

  if (peopleCount > 1) reasons.push(`${peopleCount} pessoas informadas`);
  if (production) reasons.push('objetivo ligado a marca/portfólio/campanha');
  if (requestedInvestment) reasons.push(`investimento informado: ${service.investment || payload.budget?.investment || payload.budget?.paymentPreference}`);
  const selectedPackage = getPackageById(packages, id);
  const confidence = fullDay || halfDay || wantsStudio || wantsExternal || production || requestedPhotos ? 0.82 : 0.62;
  const suggestedExtras = [
    ...(selectedPackage.extras ?? []),
    ...(service.observations ? [`Revisar observações: ${service.observations}`] : []),
  ];
  return {
    package: selectedPackage,
    reason: reasons.join('; '),
    confidence,
    notes: 'Recomendação interna automática. Revisar linguagem, pacote, valor e condições antes de enviar qualquer proposta para a cliente.',
    suggestedExtras,
  };
};

const createFormularioQuote = async (lead: any, clientId: number | null, payload: any, recommendation: any) => {
  const service = payload.service;
  const budget = payload.budget;
  const selectedPackage = recommendation.package;
  const totalCents = Number(selectedPackage.priceCents ?? selectedPackage.price * 100);
  const snapshot = packageSnapshot(selectedPackage);
  const settingsSnapshot = await commercialSnapshot(prisma);
  const conditions: any = settingsSnapshot.conditions ?? {};
  const quoteValidityDays = Number(conditions.quoteValidityDays || 15);
  const notes = [
    conditions.quoteBaseText || 'Base interna gerada pelo formulário de briefing. Revisar antes de enviar ao cliente.',
    `Pacote recomendado: ${selectedPackage.name}`,
    `Motivo da recomendação: ${recommendation.reason}`,
    `Confiança da recomendação: ${Math.round(recommendation.confidence * 100)}%`,
    `Categoria: ${selectedPackage.category}`,
    `Valor interno de referência: R$ ${Math.round(totalCents / 100)}`,
    `Fotos inclusas: ${selectedPackage.photosIncluded}`,
    `Duração: ${selectedPackage.duration}`,
    `Inclusões: ${(selectedPackage.includes ?? []).join('; ')}`,
    `Condições: ${(selectedPackage.conditions ?? []).join('; ')}`,
    `Tipo de ensaio desejado: ${service.serviceType || 'não informado'}`,
    `Como quer se enxergar: ${service.selfImage || 'não informado'}`,
    `Expectativa: ${service.expectation || 'não informado'}`,
    `Inseguranças: ${service.insecurity || 'não informado'}`,
    `Quantidade de fotos desejada: ${service.photoQuantity || service.peopleCount || 'não informado'}`,
    `Já fez ensaio antes: ${service.didShootBefore || 'não informado'}`,
    `Referências: ${service.references || service.creativeReferences || 'não informado'}`,
    `Data/período desejado: ${service.desiredDate || 'não informado'}`,
    `Local: ${service.location || 'não informado'}`,
    `Objetivo: ${service.objective || 'não informado'}`,
    `Estilo: ${service.style || 'não informado'}`,
    `Companhia: ${service.company || 'não informado'}`,
    `Investimento imaginado: ${service.investment || budget.investment || budget.paymentPreference || 'não informado'}`,
    `Observações: ${service.observations || 'não informado'}`,
    `Extras sugeridos internamente: ${(recommendation.suggestedExtras ?? []).join('; ')}`,
  ].join('\n');

  return prisma.quote.create({
    data: {
      leadId: lead.id,
      clientId,
      status: 'DRAFT',
      currency: 'BRL',
      subtotalCents: totalCents,
      totalCents,
      expiresAt: new Date(Date.now() + quoteValidityDays * 24 * 60 * 60 * 1000),
      notes,
      selectedPackageSnapshot: snapshot,
      commercialSnapshot: settingsSnapshot,
      items: {
        create: [
          {
            name: selectedPackage.name,
            description: selectedPackage.description,
            kind: 'PACKAGE',
            quantity: 1,
            unitPriceCents: totalCents,
            isOptional: false,
            isSelected: true,
          },
        ],
      },
    } as any,
  });
};

router.post('/formulario', publicLeadLimiter, async (req, res) => {
  if (req.body?.personalData || req.body?.serviceConfirmation || req.body?.addressData || req.body?.paymentData) {
    return res.status(400).json({
      message: 'Esta rota aceita apenas o formulário público de contato/orçamento. Use o link privado de contrato.',
    });
  }

  const payload = cleanFormularioPayload(req.body ?? {});
  const contractor = payload.contractor;
  let packages: any[] = [];
  try {
    packages = await listCommercialPackages(prisma);
  } catch (error) {
    console.error('Load commercial packages error:', error);
  }
  const recommendation = recommendPackageForBriefing(payload, packages);
  const selectedPackage = recommendation.package;
  if (!selectedPackage) return res.status(503).json({ message: 'Configuração comercial indisponível.' });

  if (!contractor.fullName) return res.status(400).json({ message: 'Nome completo é obrigatório.' });
  if (!contractor.phone) return res.status(400).json({ message: 'WhatsApp/telefone é obrigatório.' });
  if (!contractor.email) return res.status(400).json({ message: 'E-mail é obrigatório.' });
  if (!payload.service.serviceType) return res.status(400).json({ message: 'Tipo de ensaio é obrigatório.' });
  if (!payload.service.selfImage) return res.status(400).json({ message: 'Como você quer se enxergar é obrigatório.' });
  if (!payload.service.expectation) return res.status(400).json({ message: 'Expectativa da sessão é obrigatória.' });
  if (!payload.service.insecurity) return res.status(400).json({ message: 'Inseguranças ou cuidados são obrigatórios.' });
  if (!payload.service.photoQuantity) return res.status(400).json({ message: 'Quantidade de fotos é obrigatória.' });
  if (!payload.service.didShootBefore) return res.status(400).json({ message: 'Informe se você já fez ensaio antes.' });
  if (!payload.service.references) return res.status(400).json({ message: 'Referências são obrigatórias.' });
  if (!payload.service.desiredDate) return res.status(400).json({ message: 'Data/período desejado é obrigatório.' });
  if (!payload.service.investment) return res.status(400).json({ message: 'Investimento imaginado é obrigatório.' });
  if (!payload.service.objective) return res.status(400).json({ message: 'Objetivo do ensaio é obrigatório.' });
  if (!payload.service.style) return res.status(400).json({ message: 'Estilo desejado é obrigatório.' });
  if (!payload.service.location) return res.status(400).json({ message: 'Local desejado é obrigatório.' });
  if (!payload.service.company) return res.status(400).json({ message: 'Companhia do ensaio é obrigatória.' });
  if (!payload.service.privacyPolicyConsent) return res.status(400).json({ message: 'Aceite da Política de Privacidade é obrigatório.' });
  if (!payload.service.contactConsent) return res.status(400).json({ message: 'Autorização de contato é obrigatória.' });
  if (!payload.service.budgetProcessingConsent) return res.status(400).json({ message: 'Autorização de tratamento dos dados para orçamento/atendimento é obrigatória.' });

  const acceptedAt = new Date().toISOString();
  const leadData = {
    source: 'formulario_1_site',
    formName: 'Consulta de Ensaio / Orçamento Ideal',
    contractor,
    service: payload.service,
    budget: payload.budget,
	    answers: payload.rawInquiry ?? null,
	    consent: {
	      version: 'formulario-1-consent-v2',
	      acceptedAt,
	      ip: requestIpFrom(req),
	      userAgent: cleanString(req.get('user-agent'), 240),
	      privacyPolicy: Boolean(payload.service.privacyPolicyConsent),
	      contact: Boolean(payload.service.contactConsent),
	      budgetInquiry: Boolean(payload.service.budgetProcessingConsent),
	      items: [
	        { key: 'privacyPolicy', text: form1ConsentTexts.privacyPolicy },
	        { key: 'contact', text: form1ConsentTexts.contact },
	        { key: 'budgetInquiry', text: form1ConsentTexts.budgetInquiry },
	      ],
	      text: 'Aceite da Política de Privacidade, autorização de contato e tratamento dos dados para análise da proposta/orçamento personalizado.',
	    },
    recommendedPackageId: selectedPackage.packageKey ?? selectedPackage.id,
    recommendedPackageName: selectedPackage.name,
    recommendedPrice: Math.round(Number(selectedPackage.priceCents || 0) / 100),
    recommendedPackageSnapshot: packageSnapshot(selectedPackage),
    recommendedReason: recommendation.reason,
    recommendedConfidence: recommendation.confidence,
    recommendationNotes: recommendation.notes,
    suggestedExtras: recommendation.suggestedExtras,
  };

  const message = [
    'Nova Consulta de Ensaio - Mayra Balboni',
    '',
    'DADOS PESSOAIS',
    `Nome: ${contractor.fullName}`,
    `E-mail: ${contractor.email}`,
    `WhatsApp: ${contractor.phone}`,
    '',
    'SOBRE O ENSAIO',
    `Tipo: ${payload.service.serviceType || 'não informado'}`,
    `Como quer se enxergar: ${payload.service.selfImage || 'não informado'}`,
    `Expectativa: ${payload.service.expectation || 'não informado'}`,
    `Inseguranças: ${payload.service.insecurity || 'não informado'}`,
    `Qtd de fotos: ${payload.service.photoQuantity || 'não informado'}`,
    '',
    'DETALHES FINAIS',
    `Fez ensaio antes: ${payload.service.didShootBefore || 'não informado'}`,
    `Referências: ${payload.service.references || 'não informado'}`,
    `Quando: ${payload.service.desiredDate || 'não informado'}`,
    `Investimento: ${payload.service.investment || 'não informado'}`,
    `Objetivo: ${payload.service.objective || 'não informado'}`,
    `Estilo: ${payload.service.style || 'não informado'}`,
    `Local: ${payload.service.location || 'não informado'}`,
    `Companhia: ${payload.service.company || 'não informado'}`,
    '',
    `Observações: ${payload.service.observations || 'não informado'}`,
  ].join('\n');

  try {
    const lead = await prisma.lead.create({
      data: {
        name: contractor.fullName,
        email: contractor.email,
        phone: contractor.phone,
        source: 'formulario_1_site',
        message,
        data: leadData,
      } as any,
    });

    const eventData = {
      serviceType: payload.service.serviceType ?? null,
      recommendedPackageId: selectedPackage.packageKey ?? selectedPackage.id,
      recommendedPackageName: selectedPackage.name,
      recommendedPrice: Math.round(Number(selectedPackage.priceCents || 0) / 100),
      recommendedReason: recommendation.reason,
      recommendedConfidence: recommendation.confidence,
      recommendationNotes: recommendation.notes,
      suggestedExtras: recommendation.suggestedExtras,
    };

    await recordActivityEvent(prisma, {
      type: 'CONTACT_FORM_SUBMITTED',
      leadId: lead.id,
      data: eventData,
    });

    const automation = await runAutomationIfEnabled(
      prisma,
      'FORM1_TO_LEAD_CLIENT_QUOTE',
      {
        message: 'Lead, cliente e orçamento rascunho criados a partir do Formulário 1.',
        skipMessage: 'Formulário 1 preservado como lead bruto; criação automática de Client/Quote está desligada.',
        leadId: lead.id,
        data: { source: lead.source },
      },
      async () => {
        const clientId = await ensureClientForLead(lead);
        const quote = await createFormularioQuote(lead, clientId, payload, recommendation);
        await prisma.activityEvent.createMany({
          data: [
            { type: 'LEAD_CREATED_FROM_FORM', leadId: lead.id, clientId, data: { source: lead.source } },
            { type: 'PACKAGE_RECOMMENDED', leadId: lead.id, clientId, data: { ...eventData, quoteId: quote?.id ?? null } },
            { type: 'QUOTE_DRAFT_CREATED', leadId: lead.id, clientId, data: { quoteId: quote?.id ?? null, status: quote?.status ?? null } },
            { type: 'PROFESSIONAL_FORM_SUBMITTED', leadId: lead.id, clientId, data: { ...eventData, quoteId: quote?.id ?? null } },
          ] as any,
        });
        await createTaskForLead(
          { ...lead, clientId },
          'FOLLOW_UP',
          new Date(Date.now() + 12 * 60 * 60 * 1000),
          'Revisar briefing de contato/orçamento',
          'Conferir recomendação interna e montar orçamento final antes de enviar proposta.'
        );
        return { clientId, quote };
      },
    );

    const result = automation.result ?? { clientId: null, quote: null };
    await notifyForm1Submitted(prisma, { lead: { ...lead, clientId: result.clientId, data: leadData }, payload: { ...payload, quote: result.quote }, recommendation: { ...recommendation, quote: result.quote } });
    await recordActivityEvent(prisma, {
      type: 'WHATSAPP_FORM1_NOTIFICATION_SENT',
      leadId: lead.id,
      clientId: result.clientId,
      data: {
        leadId: lead.id,
        status: 'redirect_prepared',
        timestamp: new Date().toISOString(),
      },
    });
    res.json({
      ok: true,
      automation: { key: 'FORM1_TO_LEAD_CLIENT_QUOTE', executed: automation.executed },
      lead: { id: lead.id, clientId: result.clientId, submittedAt: lead.createdAt, adminLink: adminLeadLink(lead.id) },
      quote: { id: result.quote?.id ?? null, status: result.quote?.status ?? null },
      recommendation: {
        packageName: selectedPackage.name,
        estimatedBudget: `R$ ${Math.round(Number(selectedPackage.priceCents || 0) / 100)}`,
      },
    });
  } catch (error) {
    console.error('Create professional form lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/public', publicLeadLimiter, async (req, res) => {
  const { name, email, phone, whatsapp, source, message, data } = req.body ?? {};

  const leadName = cleanString(name, 120);
  if (!leadName) {
    return res.status(400).json({ message: 'Nome é obrigatório.' });
  }

  const leadEmail = optionalString(email, 180);
  const leadPhone = optionalString(phone, 40) || optionalString(whatsapp, 40);

  const leadSource = optionalString(source, 80) || 'site';
  const leadMessage = optionalString(message, 2000);
  const leadData = cleanPublicLeadData(data);

  try {
    const lead = await prisma.lead.create({
      data: {
        name: leadName,
        email: leadEmail,
        phone: leadPhone,
        source: leadSource,
        message: leadMessage,
        data: leadData,
      } as any,
    });

    const clientId = await ensureClientForLead(lead);

    await prisma.activityEvent.create({
      data: {
        type: 'LEAD_CREATED_PUBLIC',
        leadId: lead.id,
        clientId,
        data: {
          source: lead.source,
          consentimentoContato: Boolean((leadData as any)?.consentimentoContato),
          consentimentoUsoImagem: Boolean((leadData as any)?.consentimentoUsoImagem),
        },
      } as any,
    });

    await createTaskForLead(
      { ...lead, clientId },
      'FOLLOW_UP',
      new Date(Date.now() + 24 * 60 * 60 * 1000),
      'Follow-up do lead',
      'Entrar em contato e qualificar necessidade.'
    );

    await createAutoQuote(lead.id, leadData, clientId);

    res.json({ lead: { id: lead.id, clientId } });
  } catch (error) {
    console.error('Create public lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  const status = parseLeadStatus(req.query.status);
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';

  try {
    const leads = await prisma.lead.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!status && !includeArchived ? { status: { not: 'ARCHIVED' } } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { message: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      } as any,
      include: { client: true, quotes: { orderBy: { createdAt: 'desc' } } } as any,
      orderBy: { createdAt: 'desc' } as any,
      take: 200,
    });

    res.json({ leads });
  } catch (error) {
    console.error('List leads error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const { name, email, phone, source, message, status, data, clientId } = req.body ?? {};
  const leadName = typeof name === 'string' ? name.trim() : '';
  if (!leadName) {
    return res.status(400).json({ message: 'Nome é obrigatório.' });
  }

  try {
    const lead = await prisma.lead.create({
      data: {
        name: leadName,
        email: typeof email === 'string' && email.trim() ? email.trim() : null,
        phone: typeof phone === 'string' && phone.trim() ? phone.trim() : null,
        source: typeof source === 'string' && source.trim() ? source.trim() : null,
        message: typeof message === 'string' && message.trim() ? message.trim() : null,
        status: parseLeadStatus(status) ?? 'NEW',
        data: data ?? null,
        clientId: typeof clientId === 'number' ? clientId : null,
      } as any,
    });

    const ensuredClientId = await ensureClientForLead(lead);

    await prisma.activityEvent.create({
      data: { type: 'LEAD_CREATED', leadId: lead.id, clientId: ensuredClientId, data: { source: lead.source } } as any,
    });

    await createTaskForLead(
      { ...lead, clientId: ensuredClientId },
      'FOLLOW_UP',
      new Date(Date.now() + 24 * 60 * 60 * 1000),
      'Follow-up do lead',
      'Entrar em contato e qualificar necessidade.'
    );

    await createAutoQuote(lead.id, data, ensuredClientId);

    res.json({ lead: { ...lead, clientId: ensuredClientId } });
  } catch (error) {
    console.error('Create lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: { appointments: true, client: true, quotes: { include: { client: true, items: true, contract: true }, orderBy: { createdAt: 'desc' } } } as any,
    });

    if (!lead) return res.status(404).json({ message: 'Lead não encontrado.' });
    res.json({ lead });
  } catch (error) {
    console.error('Get lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/ensure-client', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.findUnique({ where: { id }, include: { client: true } } as any);
    if (!lead) return res.status(404).json({ message: 'Lead não encontrado.' });

    const clientId = await ensureClientForLead(lead);
    const updated = await prisma.lead.findUnique({
      where: { id },
      include: { client: true, quotes: { orderBy: { createdAt: 'desc' } } } as any,
    });

    res.json({ lead: updated, clientId });
  } catch (error) {
    console.error('Ensure lead client error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { name, email, phone, source, message, status, data, clientId } = req.body ?? {};

  try {
    const prev = await prisma.lead.findUnique({ where: { id } } as any);
    if (!prev) return res.status(404).json({ message: 'Lead não encontrado.' });

    const lead = await prisma.lead.update({
      where: { id },
      data: {
        ...(typeof name === 'string' ? { name: name.trim() } : {}),
        ...(typeof email === 'string' ? { email: email.trim() || null } : {}),
        ...(typeof phone === 'string' ? { phone: phone.trim() || null } : {}),
        ...(typeof source === 'string' ? { source: source.trim() || null } : {}),
        ...(typeof message === 'string' ? { message: message.trim() || null } : {}),
        ...(status ? { status: parseLeadStatus(status) ?? undefined } : {}),
        ...(data !== undefined ? { data: data ?? null } : {}),
        ...(clientId !== undefined ? { clientId: typeof clientId === 'number' ? clientId : null } : {}),
      } as any,
    });

    const prevStatus = prev.status as LeadStatusValue;
    const nextStatus = lead.status as LeadStatusValue;
    if (prevStatus !== nextStatus) {
      await prisma.activityEvent.create({
        data: { type: 'LEAD_STATUS_CHANGED', leadId: lead.id, clientId: lead.clientId ?? null, data: { from: prevStatus, to: nextStatus } } as any,
      });

      if (nextStatus === 'CONTACTED') {
        await createTaskForLead(lead, 'REMINDER', new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), 'Lembrete de retorno', 'Confirmar resposta e próximos passos.');
      }
      if (nextStatus === 'QUALIFIED') {
        await createTaskForLead(lead, 'REMINDER', new Date(Date.now() + 24 * 60 * 60 * 1000), 'Enviar orçamento/agenda', 'Criar orçamento e avançar para contrato.');
      }
      if (nextStatus === 'LOST') {
        await createTaskForLead(lead, 'REACTIVATION', new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), 'Reativação do lead', 'Retomar contato com nova proposta/condição.');
      }
    }

    res.json({ lead });
  } catch (error) {
    console.error('Update lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        contracts: { include: { payments: true } },
        galleries: true,
      } as any,
    });
    if (!lead) return res.status(404).json({ message: 'Lead não encontrado.' });

    const hasCriticalLinks = (lead.contracts ?? []).length > 0 || (lead.galleries ?? []).length > 0 || (lead.contracts ?? []).some((contract: any) => (contract.payments ?? []).length > 0);
    if (hasCriticalLinks) {
      return res.status(409).json({ message: 'Lead possui contrato, pagamento ou galeria vinculada. Arquive em vez de excluir.' });
    }
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }

    await recordActivityEvent(prisma, {
      type: 'RECORD_DELETED_BY_ADMIN',
      leadId: lead.id,
      clientId: lead.clientId ?? null,
      data: { entity: 'Lead', id: lead.id },
    });
    await prisma.lead.delete({ where: { id } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.update({ where: { id }, data: { status: 'ARCHIVED' } as any } as any);
    await recordActivityEvent(prisma, {
      type: 'LEAD_ARCHIVED',
      leadId: lead.id,
      clientId: lead.clientId ?? null,
      data: { leadId: lead.id },
    });
    res.json({ lead });
  } catch (error) {
    console.error('Archive lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.update({ where: { id }, data: { status: 'NEW' } as any } as any);
    await recordActivityEvent(prisma, {
      type: 'LEAD_STATUS_CHANGED',
      leadId: lead.id,
      clientId: lead.clientId ?? null,
      data: { from: 'ARCHIVED', to: 'NEW', reason: 'admin_restore' },
    });
    res.json({ lead });
  } catch (error) {
    console.error('Restore lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/anonymize', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const lead = await prisma.lead.update({
      where: { id },
      data: {
        name: `Lead anonimizado #${id}`,
        email: null,
        phone: null,
        source: 'anonymized',
        message: null,
        data: {
          anonymizedAt: new Date().toISOString(),
          retentionStatus: 'ANONYMIZED',
        },
      } as any,
    });

    await prisma.activityEvent.create({
      data: {
        type: 'LEAD_ANONYMIZED',
        leadId: lead.id,
        clientId: lead.clientId ?? null,
        data: { retentionStatus: 'ANONYMIZED' },
      } as any,
    });

    res.json({ lead });
  } catch (error) {
    console.error('Anonymize lead error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
