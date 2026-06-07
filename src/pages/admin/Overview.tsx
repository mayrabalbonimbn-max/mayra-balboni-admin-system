import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  FolderKanban,
  MapPin,
  ShieldCheck,
  Sparkles,
  Target,
  Ticket,
  Users,
} from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface InsightsData {
  insights: {
    rangeDays: number;
    leads: {
      total: number;
      byStatus: Record<string, number>;
      conversionBooked: number;
      conversionQualified: number;
      funnel: { new: number; contacted: number; qualified: number; booked: number; lost: number };
      topSources: Array<{ source: string; count: number }>;
    };
    revenue: {
      paidCount: number;
      paidTotalCents: number;
      avgTicketCents: number;
      currency: string;
    };
    quotes: {
      total: number;
      accepted: number;
      acceptanceRate: number;
    };
  };
}

interface DashboardData {
  stats: {
    leadsTotal: number;
    quotesTotal: number;
    projectsTotal: number;
    revenueLastMonth: number;
    conversionRate: number;
  };
  latestLeads: Array<{
    id: number;
    name: string;
    source: string;
    status: string;
    estimatedBudget: number;
  }>;
  latestQuotes: Array<{
    id: number;
    leadName: string;
    totalCents: number;
    status: string;
  }>;
  recentPayments: Array<{
    id: number;
    leadName: string;
    amountCents: number;
    paidAt: string;
  }>;
}

interface Appointment {
  id: number;
  title: string;
  startAt: string;
  endAt: string | null;
  location: string | null;
  status: string;
  lead?: { id: number; name: string } | null;
  client?: { id: number; name: string } | null;
}

interface AutomationTask {
  id: number;
  kind: string;
  status: string;
  dueAt: string;
  title: string;
  lead?: { name: string } | null;
  client?: { name: string } | null;
}

const fmt = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

const emptyDashboardData: DashboardData = {
  stats: {
    leadsTotal: 0,
    quotesTotal: 0,
    projectsTotal: 0,
    revenueLastMonth: 0,
    conversionRate: 0,
  },
  latestLeads: [],
  latestQuotes: [],
  recentPayments: [],
};

const emptyInsights: InsightsData["insights"] = {
  rangeDays: 30,
  leads: {
    total: 0,
    byStatus: {},
    conversionBooked: 0,
    conversionQualified: 0,
    funnel: { new: 0, contacted: 0, qualified: 0, booked: 0, lost: 0 },
    topSources: [],
  },
  revenue: {
    paidCount: 0,
    paidTotalCents: 0,
    avgTicketCents: 0,
    currency: "BRL",
  },
  quotes: {
    total: 0,
    accepted: 0,
    acceptanceRate: 0,
  },
};

const leadStatusLabel: Record<string, string> = {
  NEW: "Novo",
  CONTACTED: "Contato",
  QUALIFIED: "Qualificado",
  BOOKED: "Agendado",
  LOST: "Perdido",
  ARCHIVED: "Arquivado",
};

const statusTone: Record<string, string> = {
  NEW: "bg-blue-400",
  CONTACTED: "bg-sky-400",
  QUALIFIED: "bg-amber-400",
  BOOKED: "bg-emerald-400",
  LOST: "bg-red-400",
  ARCHIVED: "bg-white/20",
  TENTATIVE: "bg-amber-400",
  CONFIRMED: "bg-emerald-400",
  CANCELLED: "bg-red-400",
  DONE: "bg-blue-400",
};

const appointmentStatusLabel: Record<string, string> = {
  TENTATIVE: "Reserva",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  DONE: "Concluído",
};

const EmptyState = ({ children }: { children: string }) => (
  <div className="admin-empty py-8">{children}</div>
);

const Overview = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [insights, setInsights] = useState<InsightsData["insights"] | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [tasks, setTasks] = useState<AutomationTask[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const fetchAll = async () => {
      const now = new Date();
      const to = new Date(now);
      to.setDate(to.getDate() + 14);
      const dueBefore = new Date(now);
      dueBefore.setDate(dueBefore.getDate() + 3);

      try {
        const [dashRes, insightsRes, appointmentsRes, tasksRes] = await Promise.allSettled([
          api.get("/crm/dashboard"),
          api.get("/crm/insights", { params: { days: 30 } }),
          api.get("/appointments", { params: { from: now.toISOString(), to: to.toISOString() } }),
          api.get("/crm/tasks", { params: { status: "PENDING", dueBefore: dueBefore.toISOString() } }),
        ]);

        const failed = [dashRes, insightsRes, appointmentsRes, tasksRes].some((res) => res.status === "rejected");

        if (dashRes.status === "fulfilled") {
          setData(dashRes.value.data ?? emptyDashboardData);
        } else {
          console.error("Error fetching overview dashboard:", dashRes.reason);
          setData(emptyDashboardData);
        }

        if (insightsRes.status === "fulfilled") {
          setInsights(insightsRes.value.data?.insights ?? emptyInsights);
        } else {
          console.error("Error fetching overview insights:", insightsRes.reason);
          setInsights(emptyInsights);
        }

        if (appointmentsRes.status === "fulfilled") {
          setAppointments(appointmentsRes.value.data?.appointments ?? []);
        } else {
          console.error("Error fetching overview appointments:", appointmentsRes.reason);
          setAppointments([]);
        }

        if (tasksRes.status === "fulfilled") {
          setTasks(tasksRes.value.data?.tasks ?? []);
        } else {
          console.error("Error fetching overview tasks:", tasksRes.reason);
          setTasks([]);
        }

        setLoadError(failed ? "Alguns blocos operacionais não puderam ser carregados." : null);
      } catch (error) {
        console.error("Error fetching overview:", error);
        setData(emptyDashboardData);
        setInsights(emptyInsights);
        setAppointments([]);
        setTasks([]);
        setLoadError("Não foi possível carregar as métricas agora.");
      } finally {
        setIsLoading(false);
      }
    };
    fetchAll();
  }, []);

  const overviewData = data ?? emptyDashboardData;
  const overviewInsights = insights ?? emptyInsights;
  const rev = overviewInsights.revenue;
  const quo = overviewInsights.quotes;
  const leads = overviewInsights.leads;

  const alerts = useMemo(() => {
    const items: Array<{ title: string; body: string; tone: "amber" | "rose" | "emerald" }> = [];
    if (loadError) {
      items.push({ title: "Sincronização parcial", body: loadError, tone: "amber" });
    }
    if (tasks.length > 0) {
      items.push({
        title: `${tasks.length} follow-up${tasks.length > 1 ? "s" : ""} pendente${tasks.length > 1 ? "s" : ""}`,
        body: "Tarefas com vencimento nos próximos 3 dias.",
        tone: "amber",
      });
    }
    if (leads.funnel.new > 0) {
      items.push({
        title: `${leads.funnel.new} lead${leads.funnel.new > 1 ? "s" : ""} novo${leads.funnel.new > 1 ? "s" : ""}`,
        body: "Entrada comercial aguardando triagem.",
        tone: "rose",
      });
    }
    if (appointments.length === 0) {
      items.push({
        title: "Agenda sem próximos eventos",
        body: "Nenhum agendamento encontrado para os próximos 14 dias.",
        tone: "emerald",
      });
    }
    return items.slice(0, 5);
  }, [appointments.length, leads.funnel.new, loadError, tasks.length]);

  const topSource = leads.topSources[0];
  const confirmedAppointments = appointments.filter((a) => a.status === "CONFIRMED").length;
  const tentativeAppointments = appointments.filter((a) => a.status === "TENTATIVE").length;

  const metricCards = [
    {
      title: "Leads",
      value: leads.total,
      icon: <Users className="text-blue-300" size={20} />,
      sub: `${leads.funnel.new} novos · ${leads.funnel.booked} agendados`,
    },
    {
      title: "Orçamentos",
      value: quo.total,
      icon: <FileText className="text-[#f4c7d7]" size={20} />,
      sub: `${quo.accepted} aceitos no período`,
    },
    {
      title: "Projetos",
      value: overviewData.stats.projectsTotal,
      icon: <FolderKanban className="text-violet-300" size={20} />,
      sub: "portfólio publicado e rascunhos",
    },
    {
      title: "Pagamentos",
      value: rev.paidCount,
      icon: <CreditCard className="text-emerald-300" size={20} />,
      sub: "confirmados nos últimos 30 dias",
    },
    {
      title: "Faturamento mensal",
      value: fmt(rev.paidTotalCents || overviewData.stats.revenueLastMonth),
      icon: <DollarSign className="text-emerald-300" size={20} />,
      sub: "pagamentos em BRL",
    },
    {
      title: "Fechamento",
      value: pct(quo.acceptanceRate),
      icon: <Target className="text-amber-300" size={20} />,
      sub: `${quo.accepted} de ${quo.total} orçamentos`,
    },
    {
      title: "Ticket médio",
      value: fmt(rev.avgTicketCents),
      icon: <Ticket className="text-sky-300" size={20} />,
      sub: rev.paidCount ? `${rev.paidCount} pagamentos analisados` : "sem pagamentos no período",
    },
    {
      title: "Origem líder",
      value: topSource?.source || "—",
      icon: <MapPin className="text-pink-200" size={20} />,
      sub: topSource ? `${topSource.count} lead${topSource.count > 1 ? "s" : ""}` : "sem origem capturada",
    },
  ];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-40">
        <div className="text-white/20 animate-pulse tracking-[1em] uppercase font-black text-[10px]">
          Carregando...
        </div>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-10 pb-20">
      <div className="relative overflow-hidden rounded-[34px] border border-white/[0.06] bg-[#080707]/80 px-8 py-8 shadow-[0_34px_100px_rgba(0,0,0,0.42)]">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/40 to-transparent" />
        <div className="relative flex flex-col gap-8 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <div className="mb-5 flex items-center gap-3">
              <span className="h-px w-12 bg-[#f4c7d7]/50" />
              <span className="admin-kicker">Business Intelligence</span>
            </div>
            <h2 className="admin-title italic">Visão Geral</h2>
            <p className="mt-4 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              Central operacional dos últimos 30 dias: aquisição, negociação, recebimento,
              agenda e alertas conectados aos dados reais do backend.
            </p>
            {loadError ? (
              <p className="mt-4 rounded-full border border-amber-300/15 bg-amber-300/5 px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-amber-200/70">
                {loadError}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:min-w-[520px]">
            <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] px-5 py-4">
              <p className="text-[9px] font-black uppercase tracking-[0.24em] text-white/25">Sistema</p>
              <div className="mt-2 flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#f4c7d7]" />
                <span className="text-xs font-black uppercase tracking-[0.14em] text-white/70">
                  {loadError ? "Parcial" : "Operacional"}
                </span>
              </div>
            </div>
            <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] px-5 py-4">
              <p className="text-[9px] font-black uppercase tracking-[0.24em] text-white/25">Agenda</p>
              <div className="mt-2 flex items-center gap-2">
                <CalendarDays size={16} className="text-emerald-300" />
                <span className="text-xs font-black uppercase tracking-[0.14em] text-white/70">
                  {confirmedAppointments} confirmados
                </span>
              </div>
            </div>
            <Button
              variant="outline"
              asChild
              className="h-full min-h-16 rounded-[22px] border-[#f4c7d7]/25 bg-[#f4c7d7] px-6 text-[10px] font-black uppercase tracking-[0.2em] text-[#170d11] hover:bg-[#ffd9e6] hover:text-[#170d11]"
            >
              <a href="/" target="_blank">
                Ver Site Público
                <ArrowUpRight size={14} className="ml-2" />
              </a>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
        {metricCards.map((card, index) => (
          <motion.div
            key={card.title}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.04 }}
            className="group relative min-h-[168px] overflow-hidden rounded-[30px] border border-white/[0.06] bg-[#080707]/[0.78] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.34)]"
          >
            <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
            <div className="relative z-10 flex h-full flex-col justify-between gap-6">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-[18px] border border-white/[0.07] bg-white/[0.035]">
                  {card.icon}
                </div>
                <Activity size={14} className="text-white/20 transition-colors group-hover:text-[#f4c7d7]/70" />
              </div>
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.26em] text-white/30">{card.title}</p>
                <p className="mt-2 truncate text-3xl font-black tracking-tight text-white">{card.value}</p>
                <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-white/30">{card.sub}</p>
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-7 xl:grid-cols-[minmax(0,1.55fr)_minmax(360px,0.85fr)]">
        <div className="space-y-7">
          <section className="space-y-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="admin-kicker">Pipeline Recente</p>
                <h3 className="mt-2 text-2xl font-black uppercase tracking-tight text-white italic">Últimos Leads</h3>
              </div>
              <Button
                variant="link"
                asChild
                className="h-auto p-0 text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]/70 hover:text-[#f4c7d7]"
              >
                <Link to="/admin/leads">
                  Ver todos <ArrowRight size={12} className="ml-1" />
                </Link>
              </Button>
            </div>

            <div className="admin-panel overflow-hidden rounded-[30px]">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/[0.06] hover:bg-transparent">
                    <TableHead className="h-14 text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Nome</TableHead>
                    <TableHead className="h-14 text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Origem</TableHead>
                    <TableHead className="h-14 text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Status</TableHead>
                    <TableHead className="h-14 text-right text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Orçamento</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overviewData.latestLeads.map((lead) => (
                    <TableRow key={lead.id} className="border-white/[0.06] transition-colors">
                      <TableCell className="py-5 text-sm font-black italic text-white/90">{lead.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="rounded-full border-white/[0.08] bg-white/[0.035] text-[9px] font-black uppercase tracking-[0.16em] text-white/40">
                          {lead.source || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className={`h-1.5 w-1.5 rounded-full ${statusTone[lead.status] ?? "bg-white/20"}`} />
                          <span className="text-[10px] font-black uppercase tracking-[0.16em] text-white/60">
                            {leadStatusLabel[lead.status] ?? lead.status}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-white/40">
                        {lead.estimatedBudget > 0 ? fmt(lead.estimatedBudget) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                  {overviewData.latestLeads.length === 0 && (
                    <TableRow className="border-white/[0.06]">
                      <TableCell colSpan={4} className="py-10">
                        <EmptyState>Nenhum lead ainda.</EmptyState>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="admin-panel rounded-[30px] p-6">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="admin-kicker">Negotiation</p>
                  <h3 className="mt-2 text-xl font-black uppercase italic text-white">Últimos Orçamentos</h3>
                </div>
                <FileText size={18} className="text-[#f4c7d7]" />
              </div>
              <div className="space-y-4">
                {overviewData.latestQuotes.length === 0 && <EmptyState>Nenhum orçamento ainda.</EmptyState>}
                {overviewData.latestQuotes.map((q) => (
                  <div key={q.id} className="flex items-center justify-between gap-4 rounded-[20px] border border-white/[0.05] bg-white/[0.025] p-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-white/85">{q.leadName}</p>
                      <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em] text-white/25">{q.status}</p>
                    </div>
                    <p className="text-xs font-black text-white/55">{fmt(q.totalCents)}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="admin-panel rounded-[30px] p-6">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="admin-kicker">Cashflow</p>
                  <h3 className="mt-2 text-xl font-black uppercase italic text-white">Recebimentos</h3>
                </div>
                <Sparkles size={18} className="text-emerald-300" />
              </div>
              <div className="space-y-4">
                {overviewData.recentPayments.length === 0 && <EmptyState>Nenhum pagamento ainda.</EmptyState>}
                {overviewData.recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-4 rounded-[20px] border border-white/[0.05] bg-white/[0.025] p-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-white/85">{p.leadName}</p>
                      <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em] text-white/25">
                        {p.paidAt ? new Date(p.paidAt).toLocaleDateString("pt-BR") : "sem data"}
                      </p>
                    </div>
                    <p className="text-xs font-black text-emerald-300">{fmt(p.amountCents)}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <div className="admin-panel rounded-[30px] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="admin-kicker">Calendar Lock</p>
                <h3 className="mt-2 text-xl font-black uppercase italic text-white">Próximos Agendamentos</h3>
              </div>
              <CalendarDays size={18} className="text-[#f4c7d7]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.025] p-4">
                <p className="text-2xl font-black text-white">{confirmedAppointments}</p>
                <p className="mt-1 text-[9px] font-black uppercase tracking-[0.2em] text-white/25">confirmados</p>
              </div>
              <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.025] p-4">
                <p className="text-2xl font-black text-white">{tentativeAppointments}</p>
                <p className="mt-1 text-[9px] font-black uppercase tracking-[0.2em] text-white/25">reservas</p>
              </div>
            </div>
            <div className="space-y-3">
              {appointments.length === 0 && <EmptyState>Nenhum agendamento nos próximos 14 dias.</EmptyState>}
              {appointments.slice(0, 5).map((appointment) => (
                <div key={appointment.id} className="rounded-[20px] border border-white/[0.05] bg-white/[0.025] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-white/85">{appointment.title}</p>
                      <p className="mt-1 text-[10px] font-bold text-white/35">
                        {new Date(appointment.startAt).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={`h-1.5 w-1.5 rounded-full ${statusTone[appointment.status] ?? "bg-white/20"}`} />
                      <span className="text-[9px] font-black uppercase tracking-[0.16em] text-white/40">
                        {appointmentStatusLabel[appointment.status] ?? appointment.status}
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-white/25">
                    {appointment.client?.name || appointment.lead?.name || appointment.location || "sem vínculo"}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="admin-panel rounded-[30px] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="admin-kicker">Signal Board</p>
                <h3 className="mt-2 text-xl font-black uppercase italic text-white">Alertas</h3>
              </div>
              <AlertTriangle size={18} className="text-amber-300" />
            </div>
            <div className="space-y-3">
              {alerts.length === 0 && (
                <div className="rounded-[22px] border border-emerald-400/10 bg-emerald-400/[0.035] p-5">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 size={17} className="text-emerald-300" />
                    <p className="text-sm font-black text-white/85">Operação sem alertas críticos.</p>
                  </div>
                </div>
              )}
              {alerts.map((alert) => (
                <div key={`${alert.title}-${alert.body}`} className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-5">
                  <div className="flex gap-3">
                    <div className={alert.tone === "emerald" ? "text-emerald-300" : alert.tone === "rose" ? "text-[#f4c7d7]" : "text-amber-300"}>
                      {alert.tone === "emerald" ? <CheckCircle2 size={17} /> : <Clock size={17} />}
                    </div>
                    <div>
                      <p className="text-sm font-black text-white/85">{alert.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-white/35">{alert.body}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="admin-panel rounded-[30px] p-6 space-y-4">
            <div className="flex items-center gap-3">
              <MapPin className="text-amber-400" size={14} />
              <p className="text-[9px] font-black uppercase tracking-widest text-white/50">Origem dos Leads</p>
            </div>
            <div className="space-y-3">
              {leads.topSources.length === 0 && <EmptyState>Nenhuma origem capturada.</EmptyState>}
              {leads.topSources.slice(0, 5).map((s) => {
                const pctVal = leads.total ? s.count / leads.total : 0;
                return (
                  <div key={s.source} className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="font-bold text-white/70 uppercase tracking-tighter">{s.source || "—"}</span>
                      <span className="text-white/30 font-black">
                        {s.count} · {pct(pctVal)}
                      </span>
                    </div>
                    <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pctVal * 100}%` }}
                        transition={{ delay: 0.3, duration: 0.6 }}
                        className="h-full bg-amber-400/60 rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="admin-panel rounded-[30px] p-6 space-y-4">
            <div className="flex items-center gap-3">
              <BarChart3 className="text-[#f4c7d7]" size={14} />
              <p className="text-[9px] font-black uppercase tracking-widest text-white/50">Funil de Leads</p>
            </div>
            {[
              { label: "Novos", val: leads.funnel.new, color: "bg-blue-400" },
              { label: "Contato", val: leads.funnel.contacted, color: "bg-sky-400" },
              { label: "Qualificados", val: leads.funnel.qualified, color: "bg-amber-400" },
              { label: "Agendados", val: leads.funnel.booked, color: "bg-emerald-400" },
              { label: "Perdidos", val: leads.funnel.lost, color: "bg-red-400" },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${row.color}`} />
                  <span className="text-[10px] text-white/60 font-bold uppercase tracking-tight">{row.label}</span>
                </div>
                <span className="text-sm font-black text-white">{row.val}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </motion.div>
  );
};

export default Overview;
