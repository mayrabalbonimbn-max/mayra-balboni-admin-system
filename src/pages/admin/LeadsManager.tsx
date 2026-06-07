import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Copy, Loader2, Search, MessageSquareText, FileText, ArrowUpRight, GitBranch, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";

type LeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "BOOKED" | "LOST" | "ARCHIVED";

interface Lead {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  source: string | null;
  status: LeadStatus;
  message: string | null;
  data: any;
  clientId?: number | null;
  client?: { id: number; name: string } | null;
  quotes?: Array<{ id: number; status: string; totalCents?: number; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

const statusLabel: Record<LeadStatus, string> = {
  NEW: "Novo",
  CONTACTED: "Contato",
  QUALIFIED: "Qualificado",
  BOOKED: "Agendado",
  LOST: "Perdido",
  ARCHIVED: "Arquivado",
};

const getContractFormLink = () => `${window.location.origin}/formulario`;

const statusBadgeClass: Record<LeadStatus, string> = {
  NEW: "bg-white/5 text-white/70 border-white/10",
  CONTACTED: "bg-blue-500/10 text-blue-300 border-blue-500/20",
  QUALIFIED: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  BOOKED: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  LOST: "bg-red-500/10 text-red-300 border-red-500/20",
  ARCHIVED: "bg-white/5 text-white/40 border-white/10",
};

const flowSteps = ["Lead", "Client", "Quote"];

const getLeadPackage = (lead: Lead | null) => {
  const snapshot = lead?.data?.recommendedPackageSnapshot ?? lead?.data?.selectedPackageSnapshot;
  if (snapshot?.name) return snapshot;
  return null;
};

const getLeadRecommendation = (lead: Lead | null) => {
  if (!lead?.data) return null;
  const packageSnapshot = getLeadPackage(lead);
  if (!packageSnapshot) return null;
  return {
    packageSnapshot,
    reason: lead.data.recommendedReason ?? "Revisar briefing para confirmar pacote final.",
    confidence: typeof lead.data.recommendedConfidence === "number" ? lead.data.recommendedConfidence : null,
  };
};

const formatPackageMoney = (value?: number) =>
  typeof value === "number" ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : "—";

const LeadsManager = () => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<LeadStatus | "ALL">("ALL");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const queryParams = useMemo(() => {
    const params: any = {};
    if (q.trim()) params.q = q.trim();
    if (status !== "ALL") params.status = status;
    return params;
  }, [q, status]);

  useEffect(() => {
    const fetchLeads = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/leads", { params: queryParams });
        const list = (res.data.leads ?? []) as Lead[];
        setLeads(list);
        setSelectedId((current) => (current && list.some((lead) => lead.id === current) ? current : list[0]?.id ?? null));
      } catch (error) {
        console.error("Error fetching leads:", error);
        toast.error("Erro ao carregar leads");
        setLeads([]);
        setSelectedId(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchLeads();
  }, [queryParams, refreshKey]);

  const selectedLead = leads.find((lead) => lead.id === selectedId) ?? null;
  const selectedPackage = getLeadPackage(selectedLead);
  const selectedRecommendation = getLeadRecommendation(selectedLead);

  const replaceLead = (next: Lead) => {
    setLeads((prev) => prev.map((lead) => (lead.id === next.id ? { ...lead, ...next } : lead)));
  };

  const updateStatus = async (leadId: number, nextStatus: LeadStatus) => {
    const previous = leads;
    setLeads((prev) => prev.map((lead) => (lead.id === leadId ? { ...lead, status: nextStatus } : lead)));
    try {
      const res = await api.patch(`/leads/${leadId}`, { status: nextStatus });
      replaceLead(res.data.lead);
      toast.success("Status atualizado");
    } catch (error) {
      console.error("Error updating lead:", error);
      toast.error("Erro ao atualizar status");
      setLeads(previous);
    }
  };

  const ensureClient = async (leadId: number) => {
    setBusyAction(`client-${leadId}`);
    try {
      const res = await api.post(`/leads/${leadId}/ensure-client`);
      replaceLead(res.data.lead);
      toast.success("Client criado/vinculado");
    } catch (error: any) {
      console.error("Error ensuring client:", error);
      toast.error(error?.response?.data?.message || "Erro ao criar/vincular client");
    } finally {
      setBusyAction(null);
    }
  };

  const createQuoteFromLead = async (leadId: number) => {
    setBusyAction(`quote-${leadId}`);
    try {
      await api.post(`/quotes/from-lead/${leadId}`);
      await updateStatus(leadId, "QUALIFIED");
      setRefreshKey((k) => k + 1);
      toast.success("Quote gerado e lead movido para negociação");
    } catch (error: any) {
      console.error("Error creating quote from lead:", error);
      toast.error(error?.response?.data?.message || "Erro ao criar quote");
    } finally {
      setBusyAction(null);
    }
  };

  const generateContractFormLink = async (quoteId: number) => {
    setBusyAction(`contract-form-${quoteId}`);
    try {
      await navigator.clipboard.writeText(getContractFormLink());
      toast.success("Link público do formulário de contrato copiado");
    } catch (error: any) {
      console.error("Error generating contract form:", error);
      toast.error(error?.response?.data?.message || "Erro ao gerar formulário de contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const archiveLead = async (leadId: number) => {
    setBusyAction(`archive-${leadId}`);
    try {
      const res = await api.post(`/leads/${leadId}/archive`);
      replaceLead(res.data.lead);
      toast.success("Lead arquivado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar lead");
    } finally {
      setBusyAction(null);
    }
  };

  const restoreLead = async (leadId: number) => {
    setBusyAction(`restore-${leadId}`);
    try {
      const res = await api.post(`/leads/${leadId}/restore`);
      replaceLead(res.data.lead);
      toast.success("Lead restaurado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar lead");
    } finally {
      setBusyAction(null);
    }
  };

  const deleteLead = async (leadId: number) => {
    setBusyAction(`delete-${leadId}`);
    try {
      await api.delete(`/leads/${leadId}`, { data: { confirmation: "EXCLUIR" } });
      setLeads((prev) => prev.filter((lead) => lead.id !== leadId));
      setSelectedId((current) => (current === leadId ? null : current));
      toast.success("Lead excluído");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível excluir o lead");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="max-w-full space-y-6 overflow-x-hidden pb-24">
      <section className="relative overflow-hidden rounded-[28px] border border-white/[0.06] bg-[#080707]/80 px-5 py-5 shadow-[0_24px_70px_rgba(0,0,0,0.38)] md:px-7">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/40 to-transparent" />
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="admin-kicker mb-3">Intake Triage</p>
            <h2 className="text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">Leads</h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              Entrada operacional para transformar interesse em Client e Quote sem perder contexto.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(220px,320px)_180px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar lead..."
                className="h-11 rounded-2xl border-white/5 bg-white/5 pl-12 focus:border-white/20"
              />
            </div>
            <Select value={status} onValueChange={(v: any) => setStatus(v)}>
              <SelectTrigger className="h-11 rounded-2xl border-white/5 bg-white/5 focus:border-white/20">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                <SelectItem value="ALL">Todos</SelectItem>
                {Object.entries(statusLabel).map(([key, label]) => (
                  <SelectItem key={key} value={key}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={() => setRefreshKey((k) => k + 1)} variant="outline" className="h-11 rounded-2xl border-white/5 bg-white/5 text-white hover:bg-white/10">
              Atualizar
            </Button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="admin-panel rounded-[26px] p-3">
          <div className="flex items-center justify-between px-3 py-3">
            <p className="admin-kicker">Lead Queue</p>
            <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{leads.length}</Badge>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-white/20" size={28} /></div>
          ) : leads.length === 0 ? (
            <div className="admin-empty py-14">Nenhum lead encontrado.</div>
          ) : (
            <div className="max-h-[calc(100vh-300px)] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
              {leads.map((lead) => {
                const active = lead.id === selectedId;
                return (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => setSelectedId(lead.id)}
                    className={`w-full rounded-[22px] border p-4 text-left transition-all ${
                      active ? "border-[#f4c7d7]/25 bg-[#f4c7d7]/10" : "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.045]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-white">{lead.name}</p>
                        <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">
                          {lead.source || "sem origem"} · {new Date(lead.createdAt).toLocaleDateString("pt-BR")}
                        </p>
                      </div>
                      <Badge className={`shrink-0 rounded-full border text-[9px] uppercase tracking-[0.12em] ${statusBadgeClass[lead.status]}`}>
                        {statusLabel[lead.status]}
                      </Badge>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{lead.clientId ? "client" : "sem client"}</Badge>
                      <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{lead.quotes?.length ?? 0} quotes</Badge>
                      {getLeadPackage(lead) ? (
                        <Badge className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">{getLeadPackage(lead)?.name}</Badge>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <main className="min-w-0">
          {!selectedLead ? (
            <div className="admin-empty py-20">Selecione um lead para operar.</div>
          ) : (
            <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="space-y-5">
                <div className="admin-panel rounded-[28px] p-6">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <p className="admin-kicker">Selected Lead</p>
                      <h3 className="mt-2 break-words text-3xl font-black uppercase italic leading-tight text-white">{selectedLead.name}</h3>
                      <div className="mt-4 flex flex-wrap gap-2 text-xs font-bold text-white/50">
                        <span className="rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">{selectedLead.email || "sem email"}</span>
                        <span className="rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">{selectedLead.phone || "sem telefone"}</span>
                        {selectedPackage ? (
                          <span className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 px-3 py-2 text-[#f4c7d7]">
                            {selectedPackage.name} · {formatPackageMoney(selectedPackage.price)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:w-[360px] lg:grid-cols-1">
                      <Button onClick={() => ensureClient(selectedLead.id)} disabled={busyAction === `client-${selectedLead.id}`} className="h-11 rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.16em] text-[#170d11] hover:bg-[#ffd9e6]">
                        {busyAction === `client-${selectedLead.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <UsersRound size={14} className="mr-2" />}
                        Criar/Vincular Client
                      </Button>
                      <Button onClick={() => createQuoteFromLead(selectedLead.id)} disabled={busyAction === `quote-${selectedLead.id}`} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-[10px] font-black uppercase tracking-[0.16em] text-white hover:bg-white/10">
                        {busyAction === `quote-${selectedLead.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <FileText size={14} className="mr-2" />}
                        Gerar Quote
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="admin-panel rounded-[28px] p-6">
                  <div className="mb-5 flex items-center gap-3">
                    <GitBranch size={16} className="text-[#f4c7d7]" />
                    <div>
                      <p className="admin-kicker">Operational Flow</p>
                      <h3 className="mt-1 text-lg font-black uppercase italic text-white">Lead → Client → Quote</h3>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {flowSteps.map((step) => {
                      const done = step === "Lead" || (step === "Client" && selectedLead.clientId) || (step === "Quote" && (selectedLead.quotes?.length ?? 0) > 0);
                      return (
                        <div key={step} className={`rounded-2xl border px-4 py-2 text-[9px] font-black uppercase tracking-[0.16em] ${done ? "border-[#f4c7d7]/30 bg-[#f4c7d7]/10 text-[#f4c7d7]" : "border-white/10 text-white/25"}`}>
                          {step}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <InfoPanel title="Sugestão interna" icon={<FileText size={16} />}>
                    {selectedRecommendation ? (
                      <div className="space-y-3">
                        <div>
                          <p className="text-xl font-black uppercase italic text-white">{selectedRecommendation.packageSnapshot.name}</p>
                          <p className="mt-1 text-sm font-black text-[#f4c7d7]">{formatPackageMoney(selectedRecommendation.packageSnapshot.price)}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">{selectedRecommendation.packageSnapshot.photosIncluded} fotos</Badge>
                          <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">{selectedRecommendation.packageSnapshot.duration}</Badge>
                          <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">{selectedRecommendation.packageSnapshot.category}</Badge>
                          {selectedRecommendation.confidence !== null ? (
                            <Badge className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">{Math.round(selectedRecommendation.confidence * 100)}% confiança</Badge>
                          ) : null}
                        </div>
                        <p className="text-sm leading-relaxed text-white/55">{selectedRecommendation.packageSnapshot.description}</p>
                        <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Motivo</p>
                          <p className="mt-2 text-sm leading-relaxed text-white/60">{selectedRecommendation.reason}</p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-white/35">Nenhuma recomendação interna encontrada.</p>
                    )}
                  </InfoPanel>
                  <InfoPanel title="Briefing" icon={<MessageSquareText size={16} />}>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/70">{selectedLead.message || "Sem mensagem cadastrada."}</p>
                  </InfoPanel>
                  <InfoPanel title="Form Data" icon={<FileText size={16} />}>
                    {selectedLead.data ? (
                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-[11px] leading-relaxed text-white/60 custom-scrollbar">
                        {JSON.stringify(selectedLead.data, null, 2)}
                      </pre>
                    ) : (
                      <p className="text-sm text-white/35">Sem dados extras.</p>
                    )}
                  </InfoPanel>
                </div>
              </div>

              <aside className="admin-panel h-fit rounded-[28px] p-5 2xl:sticky 2xl:top-6">
                <p className="admin-kicker">Negotiation Control</p>
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="mb-2 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Status</p>
                    <Select value={selectedLead.status} onValueChange={(v: any) => updateStatus(selectedLead.id, v)}>
                      <SelectTrigger className="h-11 rounded-2xl border-white/5 bg-white/5 focus:border-white/20">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                        {Object.entries(statusLabel).map(([key, label]) => (
                          <SelectItem key={key} value={key}>{label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
                    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Client</p>
                    <p className="mt-2 text-sm font-black text-white">{selectedLead.client?.name || (selectedLead.clientId ? `Client #${selectedLead.clientId}` : "Não vinculado")}</p>
                    {selectedLead.clientId ? (
                      <Button asChild variant="outline" className="mt-4 h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                        <Link to="/admin/clients">Abrir Clients <ArrowUpRight size={13} className="ml-2" /></Link>
                      </Button>
                    ) : null}
                  </div>
                  <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
                    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Quotes</p>
                    <div className="mt-3 space-y-2">
                      {(selectedLead.quotes ?? []).slice(0, 4).map((quote) => (
                        <div key={quote.id} className="rounded-2xl border border-white/[0.05] bg-black/20 px-3 py-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-white">#{quote.id}</span>
                            <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">{quote.status}</Badge>
                          </div>
                          <Button asChild variant="outline" className="mt-3 h-9 w-full rounded-xl border-white/10 bg-white/5 text-[9px] font-black uppercase tracking-[0.14em] text-white/60 hover:bg-white/10">
                            <Link to="/admin/quotes">Abrir orçamento <ArrowUpRight size={13} className="ml-2" /></Link>
                          </Button>
                          {quote.status === "ACCEPTED" ? (
                            <Button
                              onClick={() => generateContractFormLink(quote.id)}
                              disabled={busyAction === `contract-form-${quote.id}`}
                              variant="outline"
                              className="mt-3 h-9 w-full rounded-xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[9px] font-black uppercase tracking-[0.14em] text-[#f4c7d7] hover:bg-[#f4c7d7]/15"
                            >
                              {busyAction === `contract-form-${quote.id}` ? <Loader2 className="mr-2 animate-spin" size={13} /> : <Copy size={13} className="mr-2" />}
                              Copiar Formulário de Contrato
                            </Button>
                          ) : null}
                        </div>
                      ))}
                      {(selectedLead.quotes?.length ?? 0) === 0 ? <p className="text-sm text-white/35">Nenhum quote gerado.</p> : null}
                    </div>
                    <Button asChild variant="outline" className="mt-4 h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                      <Link to="/admin/quotes">Abrir Quotes <ArrowUpRight size={13} className="ml-2" /></Link>
                    </Button>
                  </div>
                  <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
                    <p className="mb-3 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Admin</p>
                    <AdminRecordActions
                      actions={[
                        selectedLead.status === "ARCHIVED"
                          ? {
                              label: "Restaurar",
                              title: "Restaurar lead?",
                              description: `O lead ${selectedLead.name} voltará para Novo e reaparecerá nas listas padrão.`,
                              onConfirm: () => restoreLead(selectedLead.id),
                            }
                          : {
                              label: "Arquivar",
                              title: "Arquivar lead?",
                              description: `O lead ${selectedLead.name} sairá das listas padrão sem apagar o histórico.`,
                              onConfirm: () => archiveLead(selectedLead.id),
                            },
                        {
                          label: "Excluir",
                          title: "Excluir lead permanentemente?",
                          description: "Só será permitido se não houver contrato, pagamento ou galeria vinculada. A ação não remove dados em cascata críticos.",
                          confirmText: "EXCLUIR",
                          tone: "danger",
                          onConfirm: () => deleteLead(selectedLead.id),
                        },
                      ]}
                    />
                  </div>
                </div>
              </aside>
            </div>
          )}
        </main>
      </section>
    </motion.div>
  );
};

const InfoPanel = ({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) => (
  <div className="admin-panel rounded-[26px] p-5">
    <div className="mb-4 flex items-center gap-3 text-[#f4c7d7]">
      {icon}
      <p className="admin-kicker">{title}</p>
    </div>
    {children}
  </div>
);

export default LeadsManager;
