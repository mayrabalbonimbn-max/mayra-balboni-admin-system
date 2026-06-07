import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Clock3, History, Loader2, Mail, Power, RefreshCw, Send, ShieldCheck, Workflow, XCircle, Zap } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { officialContacts } from "@/config/officialContacts";

type AutomationRule = {
  id: number;
  key: string;
  name: string;
  trigger: string;
  action: string;
  description: string;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: "RUN" | "SKIPPED" | "FAILED" | "MANUAL" | null;
  lastMessage: string | null;
  runCount: number;
  failureCount: number;
  updatedAt: string;
};

type AutomationLog = {
  id: number;
  type: string;
  createdAt: string;
  leadId: number | null;
  clientId: number | null;
  data: Record<string, any> | null;
};

type EmailStatus = {
  configured: boolean;
  fromName: string;
  fromEmail: string;
  adminEmail: string;
  contactEmail: string;
  smtp: {
    hostConfigured: boolean;
    portConfigured: boolean;
    secure: boolean;
    userConfigured: boolean;
    passConfigured: boolean;
  };
};

const automationGroups = [
  {
    key: "critical",
    title: "Fluxo normal pago",
    description: "Contrato normal continua exigindo assinatura validada e pagamento confirmado para confirmar data.",
    className: "border-red-300/12 bg-red-500/[0.035]",
    keys: [
      "FORM1_TO_LEAD_CLIENT_QUOTE",
      "QUOTE_APPROVED_RELEASE_CONTRACT",
      "CONTRACT_FORM_TO_DRAFT",
      "CONTRACT_APPROVED_RELEASE_PORTAL",
      "CLIENT_DATE_TO_TENTATIVE",
      "SIGNED_PAID_CONFIRM_APPOINTMENT",
      "SELECTION_GALLERY_SENT_WAIT_SELECTION",
    ],
    badges: [
      { label: "Fluxo real", className: "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#f4c7d7]" },
      { label: "Crítico", className: "border-red-300/25 bg-red-400/10 text-red-100" },
    ],
  },
  {
    key: "portfolio",
    title: "Ensaio de Portfólio",
    description: "Fluxo PORTFOLIO_SESSION: assinatura confirma data sem pagamento contratual; extras ficam na galeria.",
    className: "border-[#f4c7d7]/12 bg-[#f4c7d7]/[0.035]",
    keys: [
      "PORTFOLIO_FORM_TO_CLIENT_CONTRACT",
      "PORTFOLIO_CONTRACT_APPROVED_RELEASE_PORTAL",
      "PORTFOLIO_CLIENT_DATE_TO_TENTATIVE",
      "PORTFOLIO_SIGNED_CONFIRM_APPOINTMENT",
      "PORTFOLIO_GALLERY_SENT_WAIT_SELECTION",
      "PORTFOLIO_SELECTION_RECEIVED_NOTIFY_ADMIN",
      "PORTFOLIO_EXTRA_PAYMENT_CONFIRMED",
    ],
    badges: [
      { label: "PORTFOLIO_SESSION", className: "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#f4c7d7]" },
      { label: "Sem pagamento contratual", className: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" },
      { label: "Extras na galeria", className: "border-sky-300/20 bg-sky-300/10 text-sky-100" },
    ],
  },
  {
    key: "internal",
    title: "Tarefas internas",
    description: "Cria lembretes no admin, não envia nada para cliente.",
    className: "border-emerald-300/10 bg-emerald-400/[0.025]",
    keys: [
      "LEAD_FOLLOW_UP_TASKS",
      "APPOINTMENT_REMINDER_TASKS",
      "CONTRACT_SIGNED_FOLLOW_UP",
      "PAYMENT_CONFIRMED_FOLLOW_UP",
      "SELECTION_RECEIVED_NOTIFY_ADMIN",
    ],
    badges: [
      { label: "Tarefa interna", className: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" },
      { label: "Não envia mensagem", className: "border-white/10 bg-white/[0.045] text-white/55" },
      { label: "Seguro", className: "border-sky-300/20 bg-sky-300/10 text-sky-100" },
    ],
  },
  {
    key: "future",
    title: "Tarefas de notificação",
    description: "Tarefas internas que acompanham notificações e entregas.",
    className: "border-sky-300/10 bg-sky-400/[0.025]",
    keys: [
      "FINAL_GALLERY_PUBLISHED_NOTIFY_CLIENT",
    ],
    badges: [
      { label: "Não envia mensagem", className: "border-white/10 bg-white/[0.045] text-white/55" },
      { label: "Seguro", className: "border-sky-300/20 bg-sky-300/10 text-sky-100" },
    ],
  },
  {
    key: "email",
    title: "E-mail automático",
    description: "Envios SMTP com templates seguros, links protegidos e logs sanitizados. Se SMTP estiver sem configuração, o fluxo principal continua.",
    className: "border-[#f4c7d7]/12 bg-[#f4c7d7]/[0.03]",
    keys: [
      "EMAIL_ON_FORM1_SUBMITTED",
      "EMAIL_ON_FORM2_SUBMITTED",
      "EMAIL_ON_CONTRACT_APPROVED",
      "EMAIL_ON_CLIENT_SIGNED_UPLOAD",
      "EMAIL_ON_SIGNATURE_VALIDATED",
      "EMAIL_ON_PAYMENT_CONFIRMED",
      "EMAIL_ON_GALLERY_SELECTION_SUBMITTED",
      "EMAIL_ON_FINAL_GALLERY_PUBLISHED",
    ],
    badges: [
      { label: "SMTP", className: "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#f4c7d7]" },
      { label: "Logs sanitizados", className: "border-sky-300/20 bg-sky-300/10 text-sky-100" },
      { label: "ON/OFF", className: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" },
    ],
  },
];

const fallbackGroup = {
  key: "other",
  title: "Outras automações",
  description: "Regras não classificadas pela interface. Revise antes de alterar.",
  className: "border-white/8 bg-white/[0.025]",
  keys: [],
  badges: [{ label: "Seguro", className: "border-white/10 bg-white/[0.045] text-white/55" }],
};

const groupForRule = (rule: AutomationRule) =>
  automationGroups.find((group) => group.keys.includes(rule.key)) ?? fallbackGroup;

const statusMeta = (status: AutomationRule["lastStatus"]) => {
  if (status === "FAILED") return { label: "Falha", icon: <XCircle size={14} />, className: "border-red-300/20 bg-red-400/10 text-red-100" };
  if (status === "SKIPPED") return { label: "Ignorada", icon: <AlertTriangle size={14} />, className: "border-amber-300/20 bg-amber-300/10 text-amber-100" };
  if (status === "RUN") return { label: "Executada", icon: <CheckCircle2 size={14} />, className: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" };
  if (status === "MANUAL") return { label: "Manual", icon: <Power size={14} />, className: "border-sky-300/20 bg-sky-300/10 text-sky-100" };
  return { label: "Sem run", icon: <Clock3 size={14} />, className: "border-white/10 bg-white/[0.035] text-white/45" };
};

const formatDate = (value: string | null) => {
  if (!value) return "Nunca";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Nunca";
  return date.toLocaleString("pt-BR");
};

const AutomationManager = () => {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [logs, setLogs] = useState<AutomationLog[]>([]);
  const [stats, setStats] = useState({ totalRules: 0, enabledRules: 0, disabledRules: 0, pendingTasks: 0, failedTasks: 0 });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [email, setEmail] = useState<EmailStatus | null>(null);
  const [isTestingEmail, setIsTestingEmail] = useState(false);

  const selectedRule = useMemo(() => rules.find((rule) => rule.key === selectedKey) ?? rules[0] ?? null, [rules, selectedKey]);
  const groupedRules = useMemo(() => {
    const byKey = new Map(rules.map((rule) => [rule.key, rule]));
    const groups = automationGroups.map((group) => ({
      ...group,
      rules: group.keys.map((key) => byKey.get(key)).filter(Boolean) as AutomationRule[],
    }));
    const known = new Set(automationGroups.flatMap((group) => group.keys));
    const otherRules = rules.filter((rule) => !known.has(rule.key));
    return otherRules.length ? [...groups, { ...fallbackGroup, rules: otherRules }] : groups;
  }, [rules]);
  const visibleLogs = useMemo(() => {
    if (!selectedRule) return logs;
    return logs.filter((log) => log.data?.ruleKey === selectedRule.key).slice(0, 12);
  }, [logs, selectedRule]);

  const load = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/automation");
      setRules(res.data.rules ?? []);
      setLogs(res.data.logs ?? []);
      setStats(res.data.stats ?? stats);
      setEmail(res.data.email ?? null);
      if (!selectedKey && res.data.rules?.length) setSelectedKey(res.data.rules[0].key);
    } catch (error: any) {
      console.error("Error loading automation:", error);
      toast.error(error?.response?.data?.message || "Erro ao carregar automações.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleRule = async (rule: AutomationRule, enabled: boolean) => {
    setBusyKey(rule.key);
    try {
      const res = await api.patch(`/automation/${rule.key}`, { enabled });
      setRules((current) => current.map((item) => (item.key === rule.key ? res.data.rule : item)));
      toast.success(enabled ? "Automação ligada." : "Automação desligada.");
      await load();
    } catch (error: any) {
      console.error("Error toggling automation:", error);
      toast.error(error?.response?.data?.message || "Erro ao alterar automação.");
    } finally {
      setBusyKey(null);
    }
  };

  const createTestLog = async (rule: AutomationRule) => {
    setBusyKey(rule.key);
    try {
      await api.post(`/automation/${rule.key}/test-log`);
      toast.success("Log manual criado sem executar ação externa.");
      await load();
    } catch (error: any) {
      console.error("Error creating automation log:", error);
      toast.error(error?.response?.data?.message || "Erro ao criar log.");
    } finally {
      setBusyKey(null);
    }
  };

  const sendTestEmail = async () => {
    setIsTestingEmail(true);
    try {
      const res = await api.post("/automation/email/test");
      setEmail(res.data.email ?? email);
      if (res.data?.ok) toast.success("E-mail de teste enviado.");
      else toast.warning("SMTP ainda não configurado; evento registrado sem quebrar o sistema.");
      await load();
    } catch (error: any) {
      console.error("Error sending test email:", error);
      toast.error(error?.response?.data?.message || "Erro ao enviar e-mail de teste.");
    } finally {
      setIsTestingEmail(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center">
        <Loader2 className="animate-spin text-white/25" size={32} />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="space-y-8 pb-24">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="admin-kicker">Fase 9</p>
          <h1 className="mt-2 text-3xl font-black uppercase italic text-white md:text-4xl">Admin Automation</h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-white/45">
            Controle real das automações do CRM, contrato, agenda e galeria. Contrato normal exige pagamento para confirmar data; Ensaio de Portfólio confirma data pela assinatura e mantém extras separados na galeria.
          </p>
        </div>
        <Button onClick={load} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
          <RefreshCw size={16} className="mr-2" />
          Atualizar
        </Button>
      </header>

      <section className="grid gap-3 md:grid-cols-4">
        <Metric label="Automações" value={String(stats.totalRules)} />
        <Metric label="Ligadas" value={String(stats.enabledRules)} tone="emerald" />
        <Metric label="Desligadas" value={String(stats.disabledRules)} tone="amber" />
        <Metric label="Tasks pendentes" value={String(stats.pendingTasks)} />
      </section>

      <section className="rounded-[28px] border border-white/8 bg-white/[0.035] p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">
              <Mail size={18} />
            </div>
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.26em] text-white/28">Configurações de e-mail</p>
              <h2 className="mt-2 text-xl font-black uppercase italic text-white">
                {email?.configured ? "SMTP configurado" : "SMTP não configurado"}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-white/48">
                Remetente: {email?.fromEmail || officialContacts.generalEmail} · Admin: {email?.adminEmail || officialContacts.generalEmail}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge className={`rounded-full border ${email?.configured ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-amber-300/20 bg-amber-300/10 text-amber-100"}`}>
                  {email?.configured ? "Envio ativo" : "Envio desativado"}
                </Badge>
                <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">
                  Host {email?.smtp?.hostConfigured ? "OK" : "pendente"}
                </Badge>
                <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">
                  Usuário {email?.smtp?.userConfigured ? "OK" : "pendente"}
                </Badge>
                <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">
                  Senha {email?.smtp?.passConfigured ? "OK" : "pendente"}
                </Badge>
              </div>
            </div>
          </div>
          <Button onClick={sendTestEmail} disabled={isTestingEmail} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            {isTestingEmail ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Send className="mr-2" size={16} />}
            Enviar e-mail de teste
          </Button>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_430px]">
        <div className="space-y-6">
          {groupedRules.map((group) => {
            if (!group.rules.length) return null;
            return (
              <section key={group.key} className={`rounded-[30px] border p-4 sm:p-5 ${group.className}`}>
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.26em] text-white/28">Grupo operacional</p>
                    <h2 className="mt-2 text-2xl font-black uppercase italic tracking-tight text-white">{group.title}</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-white/46">{group.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.badges.map((badge) => (
                      <Badge key={badge.label} className={`rounded-full border ${badge.className}`}>
                        {badge.label}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {group.rules.map((rule) => {
                    const meta = statusMeta(rule.lastStatus);
                    const active = selectedRule?.key === rule.key;
                    const ruleGroup = groupForRule(rule);
                    return (
                      <article
                        key={rule.key}
                        className={`rounded-[28px] border p-5 transition ${
                          active ? "border-[#f4c7d7]/35 bg-[#f4c7d7]/8" : "border-white/8 bg-black/20 hover:border-white/16"
                        }`}
                      >
                        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                          <button type="button" onClick={() => setSelectedKey(rule.key)} className="min-w-0 flex-1 text-left">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className={`gap-1 rounded-full border ${rule.enabled ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-white/10 bg-white/5 text-white/40"}`}>
                                {rule.enabled ? <Zap size={13} /> : <Power size={13} />}
                                {rule.enabled ? "ON" : "OFF"}
                              </Badge>
                              <Badge className={`gap-1 rounded-full border ${meta.className}`}>
                                {meta.icon}
                                {meta.label}
                              </Badge>
                              {ruleGroup.badges.map((badge) => (
                                <Badge key={`${rule.key}-${badge.label}`} className={`rounded-full border ${badge.className}`}>
                                  {badge.label}
                                </Badge>
                              ))}
                            </div>
                            <h3 className="mt-4 text-lg font-black uppercase italic text-white">{rule.name}</h3>
                            <p className="mt-2 text-sm leading-6 text-white/46">{rule.description}</p>
                            <div className="mt-4 grid gap-3 md:grid-cols-2">
                              <FlowBox label="Gatilho" value={rule.trigger} />
                              <FlowBox label="Ação" value={rule.action} />
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-white/8 bg-black/20 px-4 py-3">
                            {busyKey === rule.key ? <Loader2 className="animate-spin text-white/35" size={18} /> : null}
                            <Switch checked={rule.enabled} disabled={busyKey === rule.key} onCheckedChange={(checked) => toggleRule(rule, checked)} />
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-28 xl:h-fit">
          {selectedRule ? (
            <div className="rounded-[28px] border border-white/8 bg-[#090909] p-5">
              <div className="flex items-center gap-3">
                <ShieldCheck size={18} className="text-[#f4c7d7]" />
                <h2 className="text-sm font-black uppercase tracking-[0.18em] text-white">Controle</h2>
              </div>
              <div className="mt-5 space-y-3">
                <Detail label="Regra" value={selectedRule.key} />
                <Detail label="Último run" value={formatDate(selectedRule.lastRunAt)} />
                <Detail label="Mensagem" value={selectedRule.lastMessage || "Sem execução registrada."} />
                <Detail label="Execuções" value={`${selectedRule.runCount} runs · ${selectedRule.failureCount} falhas`} />
              </div>
              <Button
                onClick={() => createTestLog(selectedRule)}
                disabled={busyKey === selectedRule.key}
                variant="outline"
                className="mt-5 h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10"
              >
                {busyKey === selectedRule.key ? <Loader2 className="mr-2 animate-spin" size={16} /> : <History className="mr-2" size={16} />}
                Criar log de teste
              </Button>
            </div>
          ) : null}

          <div className="rounded-[28px] border border-white/8 bg-white/[0.03] p-5">
            <div className="flex items-center gap-3">
              <Workflow size={18} className="text-[#f4c7d7]" />
              <h2 className="text-sm font-black uppercase tracking-[0.18em] text-white">Logs</h2>
            </div>
            <div className="mt-5 space-y-3">
              {visibleLogs.length ? (
                visibleLogs.map((log) => (
                  <div key={log.id} className="rounded-2xl border border-white/8 bg-black/20 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">{log.type.replace("AUTOMATION_", "")}</Badge>
                      <span className="text-[10px] font-bold text-white/28">{formatDate(log.createdAt)}</span>
                    </div>
                    <p className="mt-3 text-xs leading-6 text-white/55">{log.data?.message || "Evento registrado."}</p>
                  </div>
                ))
              ) : (
                <p className="rounded-2xl border border-white/8 bg-black/20 p-5 text-sm text-white/35">Sem logs para esta automação.</p>
              )}
            </div>
          </div>
        </aside>
      </section>
    </motion.div>
  );
};

const Metric = ({ label, value, tone }: { label: string; value: string; tone?: "emerald" | "amber" }) => (
  <div className="rounded-[24px] border border-white/8 bg-white/[0.035] p-5">
    <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/28">{label}</p>
    <p className={`mt-3 text-3xl font-black ${tone === "emerald" ? "text-emerald-100" : tone === "amber" ? "text-amber-100" : "text-white"}`}>{value}</p>
  </div>
);

const FlowBox = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-white/8 bg-black/20 p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/28">{label}</p>
    <p className="mt-2 text-xs leading-5 text-white/58">{value}</p>
  </div>
);

const Detail = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-white/8 bg-black/20 p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/28">{label}</p>
    <p className="mt-2 break-words text-xs leading-5 text-white/58">{value}</p>
  </div>
);

export default AutomationManager;
