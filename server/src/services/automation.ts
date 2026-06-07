type PrismaLike = any;

export type AutomationRuleKey =
  | 'FORM1_TO_LEAD_CLIENT_QUOTE'
  | 'QUOTE_APPROVED_RELEASE_CONTRACT'
  | 'CONTRACT_FORM_TO_DRAFT'
  | 'CONTRACT_APPROVED_RELEASE_PORTAL'
  | 'CLIENT_DATE_TO_TENTATIVE'
  | 'SIGNED_PAID_CONFIRM_APPOINTMENT'
  | 'PORTFOLIO_FORM_TO_CLIENT_CONTRACT'
  | 'PORTFOLIO_CONTRACT_APPROVED_RELEASE_PORTAL'
  | 'PORTFOLIO_CLIENT_DATE_TO_TENTATIVE'
  | 'PORTFOLIO_SIGNED_CONFIRM_APPOINTMENT'
  | 'PORTFOLIO_GALLERY_SENT_WAIT_SELECTION'
  | 'PORTFOLIO_SELECTION_RECEIVED_NOTIFY_ADMIN'
  | 'PORTFOLIO_EXTRA_PAYMENT_CONFIRMED'
  | 'SELECTION_GALLERY_SENT_WAIT_SELECTION'
  | 'SELECTION_RECEIVED_NOTIFY_ADMIN'
  | 'FINAL_GALLERY_PUBLISHED_NOTIFY_CLIENT'
  | 'LEAD_FOLLOW_UP_TASKS'
  | 'APPOINTMENT_REMINDER_TASKS'
  | 'CONTRACT_SIGNED_FOLLOW_UP'
  | 'PAYMENT_CONFIRMED_FOLLOW_UP'
  | 'EMAIL_ON_FORM1_SUBMITTED'
  | 'EMAIL_ON_FORM2_SUBMITTED'
  | 'EMAIL_ON_PORTFOLIO_FORM_SUBMITTED'
  | 'EMAIL_ON_QUOTE_GENERATED'
  | 'EMAIL_ON_CONTRACT_REVIEW_GENERATED'
  | 'EMAIL_ON_CONTRACT_APPROVED_ADMIN'
  | 'EMAIL_ON_STUDIO_SIGNED_UPLOAD'
  | 'EMAIL_ON_PORTFOLIO_CONTRACT_CREATED'
  | 'EMAIL_ON_PORTFOLIO_CONTRACT_APPROVED'
  | 'EMAIL_ON_APPOINTMENT_TENTATIVE'
  | 'EMAIL_ON_APPOINTMENT_CONFIRMED'
  | 'EMAIL_ON_CONTRACT_APPROVED'
  | 'EMAIL_ON_CLIENT_SIGNED_UPLOAD'
  | 'EMAIL_ON_SIGNATURE_VALIDATED'
  | 'EMAIL_ON_PAYMENT_CONFIRMED'
  | 'EMAIL_ON_GALLERY_SELECTION_SUBMITTED'
  | 'EMAIL_ON_FINAL_GALLERY_PUBLISHED';

export const automationDefinitions: Array<{
  key: AutomationRuleKey;
  name: string;
  trigger: string;
  action: string;
  description: string;
  enabled: boolean;
}> = [
  {
    key: 'FORM1_TO_LEAD_CLIENT_QUOTE',
    name: 'Formulário 1 para CRM',
    trigger: 'Formulário 1 enviado',
    action: 'Criar Lead, vincular/criar Client e gerar Quote rascunho',
    description: 'Transforma uma consulta pública válida em registro operacional no CRM. Se desligada, apenas o Lead bruto é preservado.',
    enabled: true,
  },
  {
    key: 'QUOTE_APPROVED_RELEASE_CONTRACT',
    name: 'Orçamento aprovado libera contrato',
    trigger: 'Quote muda para ACCEPTED',
    action: 'Registrar liberação da etapa de contrato e criar tarefa de revisão',
    description: 'Não envia contrato sozinho; apenas prepara a fila operacional para o formulário/contrato privado.',
    enabled: true,
  },
  {
    key: 'CONTRACT_FORM_TO_DRAFT',
    name: 'Formulário de contrato gera rascunho',
    trigger: 'Formulário privado de contrato preenchido',
    action: 'Gerar Contract DRAFT para revisão administrativa',
    description: 'Mantém o contrato como DRAFT. A aprovação e liberação do portal continuam dependendo da admin.',
    enabled: true,
  },
  {
    key: 'CONTRACT_APPROVED_RELEASE_PORTAL',
    name: 'Contrato normal aprovado libera portal',
    trigger: 'Admin aprova contrato normal',
    action: 'Mudar contrato para SENT e registrar portal privado liberado',
    description: 'Fluxo normal pago: não assina contrato pela cliente; apenas deixa o link privado disponível quando o contrato está completo.',
    enabled: true,
  },
  {
    key: 'CLIENT_DATE_TO_TENTATIVE',
    name: 'Contrato normal: data cria pré-reserva',
    trigger: 'Cliente de contrato normal escolhe data no portal',
    action: 'Criar/atualizar Appointment TENTATIVE',
    description: 'Fluxo normal pago: nunca confirma agenda diretamente. A confirmação depende de contrato assinado e pagamento PAID.',
    enabled: true,
  },
  {
    key: 'SIGNED_PAID_CONFIRM_APPOINTMENT',
    name: 'Contrato normal: assinatura + pagamento confirma data',
    trigger: 'Contrato normal assinado e Payment PAID',
    action: 'Confirmar Appointment TENTATIVE se não houver conflito',
    description: 'Fluxo normal pago: confirma agenda somente com signedAt, Payment PAID e pré-reserva sem conflito.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_FORM_TO_CLIENT_CONTRACT',
    name: 'Portfólio: formulário gera cliente e contrato',
    trigger: 'Formulário de Ensaio de Portfólio enviado',
    action: 'Criar/vincular Client, Lead, Quote zero e Contract DRAFT PORTFOLIO_SESSION',
    description: 'Fluxo Ensaio de Portfólio: cria o contrato de autorização de uso de imagem e não cria Payment contratual.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_CONTRACT_APPROVED_RELEASE_PORTAL',
    name: 'Portfólio: contrato aprovado libera portal',
    trigger: 'Admin aprova contrato PORTFOLIO_SESSION',
    action: 'Mudar contrato para SENT e liberar portal sem pagamento contratual',
    description: 'Fluxo Ensaio de Portfólio: libera data e assinatura gov.br, sem criar ou exigir pagamento contratual.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_CLIENT_DATE_TO_TENTATIVE',
    name: 'Portfólio: data cria pré-reserva',
    trigger: 'Modelo escolhe data no portal',
    action: 'Criar/atualizar Appointment TENTATIVE',
    description: 'Fluxo Ensaio de Portfólio: a escolha da data pré-reserva a agenda; confirmação vem após assinatura validada.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_SIGNED_CONFIRM_APPOINTMENT',
    name: 'Portfólio: contrato assinado confirma data',
    trigger: 'Contrato PORTFOLIO_SESSION assinado/validado',
    action: 'Confirmar Appointment TENTATIVE sem exigir Payment contratual',
    description: 'Fluxo Ensaio de Portfólio: confirma agenda com signedAt e pré-reserva sem conflito. Pagamento contratual é não aplicável.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_GALLERY_SENT_WAIT_SELECTION',
    name: 'Portfólio: galeria aguardando seleção',
    trigger: 'Galeria de escolha do portfólio enviada',
    action: 'Registrar status de espera por seleção da modelo',
    description: 'Acompanha a galeria de escolha do Ensaio de Portfólio. Extras continuam separados da confirmação da data.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_SELECTION_RECEIVED_NOTIFY_ADMIN',
    name: 'Portfólio: seleção recebida avisa admin',
    trigger: 'Modelo envia seleção na galeria',
    action: 'Criar tarefa de follow-up para revisar seleção e extras',
    description: 'Cria tarefa interna quando a seleção do Ensaio de Portfólio chega. Não confirma data e não marca extras como pagos.',
    enabled: true,
  },
  {
    key: 'PORTFOLIO_EXTRA_PAYMENT_CONFIRMED',
    name: 'Portfólio: extras pagos liberam continuidade',
    trigger: 'Pagamento de extras da galeria confirmado',
    action: 'Criar tarefa interna para seguir edição/entrega dos extras',
    description: 'Fluxo de galeria: extras pagos liberam continuidade da edição/entrega. Não interfere na confirmação da data.',
    enabled: true,
  },
  {
    key: 'SELECTION_GALLERY_SENT_WAIT_SELECTION',
    name: 'Galeria de escolha aguardando seleção',
    trigger: 'Galeria de escolha enviada',
    action: 'Registrar status de espera por seleção da cliente',
    description: 'Não cobra extras nem libera finais; apenas acompanha a etapa da galeria de escolha.',
    enabled: true,
  },
  {
    key: 'SELECTION_RECEIVED_NOTIFY_ADMIN',
    name: 'Seleção recebida notifica admin',
    trigger: 'Cliente envia seleção',
    action: 'Criar tarefa de follow-up para revisão/edição',
    description: 'Cria tarefa interna. Não envia e-mail externo e não marca fotos extras como pagas.',
    enabled: true,
  },
  {
    key: 'FINAL_GALLERY_PUBLISHED_NOTIFY_CLIENT',
    name: 'Galeria final publicada notifica cliente',
    trigger: 'Admin publica galeria final',
    action: 'Criar tarefa de notificação segura para cliente',
    description: 'Cria tarefa interna de contato. Não dispara e-mail se não houver provedor configurado.',
    enabled: true,
  },
  {
    key: 'LEAD_FOLLOW_UP_TASKS',
    name: 'Follow-ups de lead',
    trigger: 'Lead criado ou status do lead alterado',
    action: 'Criar tarefas internas de retorno, qualificação ou reativação',
    description: 'Controla lembretes internos de CRM. Não envia mensagens para a cliente automaticamente.',
    enabled: true,
  },
  {
    key: 'APPOINTMENT_REMINDER_TASKS',
    name: 'Lembretes de agenda',
    trigger: 'Agendamento criado pela admin',
    action: 'Criar tarefas internas de confirmação e lembrete de 24h',
    description: 'Controla tarefas internas de acompanhamento da agenda. Não confirma presença nem envia aviso externo.',
    enabled: true,
  },
  {
    key: 'CONTRACT_SIGNED_FOLLOW_UP',
    name: 'Follow-up de contrato assinado',
    trigger: 'Contrato assinado',
    action: 'Criar tarefa interna para conferir próximos passos',
    description: 'Não altera status financeiro ou agenda. Apenas cria tarefa de acompanhamento operacional.',
    enabled: true,
  },
  {
    key: 'PAYMENT_CONFIRMED_FOLLOW_UP',
    name: 'Follow-up de pagamento confirmado',
    trigger: 'Pagamento marcado/confirmado como PAID',
    action: 'Criar tarefa interna de conferência de recebimento',
    description: 'Não marca pagamento como pago. A tarefa só nasce depois que o pagamento já foi confirmado por fluxo seguro ou admin.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_FORM1_SUBMITTED',
    name: 'E-mail: Formulário 1 recebido',
    trigger: 'Formulário 1 enviado',
    action: 'Enviar resumo seguro para Mayra',
    description: 'Envia apenas nome, tipo de ensaio, objetivo resumido e link do admin. Não inclui respostas extensas nem dados sensíveis.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_FORM2_SUBMITTED',
    name: 'E-mail: Formulário 2 recebido',
    trigger: 'Formulário contratual recebido',
    action: 'Enviar resumo seguro para Mayra com PDF privado anexado',
    description: 'Envia cliente, pacote, valor, status, link do contrato no admin e PDF das respostas salvo em private_documents.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_PORTFOLIO_FORM_SUBMITTED',
    name: 'E-mail: Formulário 3 portfólio recebido',
    trigger: 'Formulário público de Ensaio de Portfólio enviado',
    action: 'Enviar resumo seguro e PDF privado das respostas para Mayra',
    description: 'Envia apenas resumo sem CPF/RG/endereço no corpo. O PDF completo fica em private_documents e é anexado somente para a admin.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_QUOTE_GENERATED',
    name: 'E-mail: orçamento gerado',
    trigger: 'Orçamento gerado pelo site ou admin',
    action: 'Enviar PDF privado do orçamento para Mayra',
    description: 'Gera o PDF do orçamento em private_documents quando necessário e anexa somente após validar o vínculo do documento.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_CONTRACT_REVIEW_GENERATED',
    name: 'E-mail: contrato gerado para revisão',
    trigger: 'Contrato DRAFT gerado',
    action: 'Enviar PDF privado do contrato para revisão da Mayra',
    description: 'Gera o PDF de revisão em private_documents quando necessário e anexa somente após validar o vínculo do contrato.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_CONTRACT_APPROVED_ADMIN',
    name: 'E-mail: contrato aprovado para Mayra',
    trigger: 'Contrato aprovado/liberado pela admin',
    action: 'Enviar PDF privado do contrato aprovado para Mayra',
    description: 'Gera o PDF aprovado em private_documents quando necessário e anexa somente após validar o vínculo do contrato.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_STUDIO_SIGNED_UPLOAD',
    name: 'E-mail: PDF assinado pela Mayra salvo',
    trigger: 'Admin envia PDF assinado pela Mayra',
    action: 'Enviar confirmação para Mayra com PDF privado anexado quando permitido',
    description: 'Valida vínculo do documento com contrato/cliente, anexa se couber no limite e sempre inclui link protegido do admin.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_PORTFOLIO_CONTRACT_CREATED',
    name: 'E-mail: contrato de portfólio gerado',
    trigger: 'Contract DRAFT PORTFOLIO_SESSION criado',
    action: 'Enviar PDF privado do contrato de Ensaio de Portfólio para Mayra',
    description: 'Anexa somente o PDF privado do contrato, validando o vínculo com contrato/cliente antes do envio.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_PORTFOLIO_CONTRACT_APPROVED',
    name: 'E-mail: contrato de portfólio aprovado',
    trigger: 'Contrato PORTFOLIO_SESSION aprovado/liberado pela admin',
    action: 'Enviar PDF privado do contrato de Ensaio de Portfólio para Mayra',
    description: 'Cliente continua recebendo link protegido; anexo é restrito à admin.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_APPOINTMENT_TENTATIVE',
    name: 'E-mail: data pré-reservada',
    trigger: 'Cliente escolhe data ou admin cria pré-reserva',
    action: 'Gerar PDF privado de pré-reserva e enviar para Mayra',
    description: 'Anexa somente para admin. Cliente segue pelo portal protegido quando aplicável.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_APPOINTMENT_CONFIRMED',
    name: 'E-mail: data confirmada',
    trigger: 'Appointment vira CONFIRMED',
    action: 'Gerar PDF privado de confirmação definitiva e enviar para Mayra',
    description: 'Registra confirmação de agenda com anexo privado e logs sanitizados.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_CONTRACT_APPROVED',
    name: 'E-mail: contrato pronto',
    trigger: 'Contrato aprovado/liberado pela admin',
    action: 'Enviar link protegido do portal para a cliente',
    description: 'A cliente recebe o portal do contrato. O PDF não é anexado por padrão para reduzir exposição de dados pessoais.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_CLIENT_SIGNED_UPLOAD',
    name: 'E-mail: contrato assinado recebido',
    trigger: 'Cliente anexa PDF assinado pelo portal',
    action: 'Avisar Mayra para validar no admin',
    description: 'Envia alerta interno com link do admin. Não anexa o PDF assinado automaticamente.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_SIGNATURE_VALIDATED',
    name: 'E-mail: assinatura validada',
    trigger: 'Assinatura é validada pela Mayra ou provedor',
    action: 'Avisar cliente sobre próxima etapa',
    description: 'Fluxo normal informa pagamento liberado; Ensaio de Portfólio informa validação sem pagamento contratual.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_PAYMENT_CONFIRMED',
    name: 'E-mail: pagamento confirmado',
    trigger: 'Payment muda para PAID',
    action: 'Enviar confirmação segura para cliente',
    description: 'Confirma pagamento contratual ou pagamento de extras. Extras de galeria continuam separados da confirmação de agenda.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_GALLERY_SELECTION_SUBMITTED',
    name: 'E-mail: seleção de fotos recebida',
    trigger: 'Cliente/modelo envia seleção na galeria',
    action: 'Enviar resumo seguro para Mayra',
    description: 'Envia cliente, galeria, quantidade selecionada, extras e valor. Não expõe token completo da galeria.',
    enabled: true,
  },
  {
    key: 'EMAIL_ON_FINAL_GALLERY_PUBLISHED',
    name: 'E-mail: galeria final publicada',
    trigger: 'Admin publica galeria final',
    action: 'Enviar link protegido da entrega final para cliente',
    description: 'Envia o link da galeria final quando a entrega é publicada.',
    enabled: true,
  },
];

const publicRule = (rule: any) => ({
  id: rule.id,
  key: rule.key,
  name: rule.name,
  trigger: rule.trigger,
  action: rule.action,
  description: rule.description,
  enabled: Boolean(rule.enabled),
  isSystem: Boolean(rule.isSystem),
  lastRunAt: rule.lastRunAt,
  lastStatus: rule.lastStatus,
  lastMessage: rule.lastMessage,
  runCount: rule.runCount ?? 0,
  failureCount: rule.failureCount ?? 0,
  updatedAt: rule.updatedAt,
});

export const ensureAutomationRules = async (prisma: PrismaLike) => {
  const rules = [];
  for (const definition of automationDefinitions) {
    const rule = await prisma.automationRule.upsert({
      where: { key: definition.key },
      create: { ...definition, isSystem: true },
      update: {
        name: definition.name,
        trigger: definition.trigger,
        action: definition.action,
        description: definition.description,
        isSystem: true,
      },
    } as any);
    rules.push(rule);
  }
  return rules.map(publicRule);
};

export const getAutomationRule = async (prisma: PrismaLike, key: AutomationRuleKey | string) => {
  await ensureAutomationRules(prisma);
  return prisma.automationRule.findUnique({ where: { key } } as any);
};

export const isAutomationEnabled = async (prisma: PrismaLike, key: AutomationRuleKey) => {
  const rule = await getAutomationRule(prisma, key);
  return rule ? Boolean(rule.enabled) : true;
};

export const logAutomation = async (
  prisma: PrismaLike,
  input: {
    key: AutomationRuleKey;
    status: 'RUN' | 'SKIPPED' | 'FAILED' | 'MANUAL';
    message: string;
    leadId?: number | null;
    clientId?: number | null;
    data?: Record<string, any> | null;
  },
) => {
  const rule = await getAutomationRule(prisma, input.key);
  if (rule) {
    await prisma.automationRule.update({
      where: { key: input.key },
      data: {
        lastRunAt: new Date(),
        lastStatus: input.status,
        lastMessage: input.message,
        runCount: { increment: input.status === 'SKIPPED' ? 0 : 1 },
        failureCount: { increment: input.status === 'FAILED' ? 1 : 0 },
      },
    } as any);
  }

  return prisma.activityEvent.create({
    data: {
      type: `AUTOMATION_${input.status}`,
      leadId: input.leadId ?? null,
      clientId: input.clientId ?? null,
      data: {
        ruleKey: input.key,
        ruleName: rule?.name ?? input.key,
        message: input.message,
        ...(input.data ?? {}),
      },
    } as any,
  });
};

export const runAutomationIfEnabled = async (
  prisma: PrismaLike,
  key: AutomationRuleKey,
  context: {
    message: string;
    skipMessage?: string;
    leadId?: number | null;
    clientId?: number | null;
    data?: Record<string, any> | null;
  },
  action: () => Promise<any>,
) => {
  const enabled = await isAutomationEnabled(prisma, key);
  if (!enabled) {
    await logAutomation(prisma, {
      key,
      status: 'SKIPPED',
      message: context.skipMessage || 'Automação desligada pela admin.',
      leadId: context.leadId,
      clientId: context.clientId,
      data: context.data,
    });
    return { executed: false, result: null };
  }

  try {
    const result = await action();
    await logAutomation(prisma, {
      key,
      status: 'RUN',
      message: context.message,
      leadId: context.leadId,
      clientId: context.clientId,
      data: context.data,
    });
    return { executed: true, result };
  } catch (error) {
    await logAutomation(prisma, {
      key,
      status: 'FAILED',
      message: error instanceof Error ? error.message : 'Falha ao executar automação.',
      leadId: context.leadId,
      clientId: context.clientId,
      data: context.data,
    });
    throw error;
  }
};

export const createAutomationTaskIfEnabled = async (
  prisma: PrismaLike,
  key: AutomationRuleKey,
  task: {
    kind: 'FOLLOW_UP' | 'REMINDER' | 'REACTIVATION';
    dueAt: Date;
    title: string;
    body?: string | null;
    leadId?: number | null;
    clientId?: number | null;
    metadata?: Record<string, any> | null;
  },
) => {
  return runAutomationIfEnabled(
    prisma,
    key,
    {
      message: 'Tarefa de automação criada.',
      leadId: task.leadId,
      clientId: task.clientId,
      data: { taskTitle: task.title, dueAt: task.dueAt, ...(task.metadata ?? {}) },
    },
    () =>
      prisma.automationTask.create({
        data: {
          kind: task.kind,
          status: 'PENDING',
          dueAt: task.dueAt,
          title: task.title,
          body: task.body ?? null,
          leadId: task.leadId ?? null,
          clientId: task.clientId ?? null,
          metadata: task.metadata ?? undefined,
        } as any,
      }),
  );
};

export const serializeAutomationRule = publicRule;
