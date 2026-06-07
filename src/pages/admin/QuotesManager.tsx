import { useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plus, Save, FileText, ScrollText, ExternalLink, Trash2, Copy, Search, GitBranch } from "lucide-react";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import { AdminDocumentsPanel } from "@/components/admin/AdminDocumentsPanel";
import { getContractPortalUrl } from "@/lib/contractLinks";

type QuoteStatus = "DRAFT" | "SENT" | "ACCEPTED" | "EXPIRED" | "CANCELLED";

type QuoteItem = {
  name: string;
  description: string | null;
  kind: string | null;
  quantity: number;
  unitPriceCents: number;
  isOptional: boolean;
  isSelected: boolean;
};

type Quote = {
  id: number;
  status: QuoteStatus;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  notes: string | null;
  expiresAt: string | null;
  createdAt: string;
  lead: { id: number; name: string } | null;
  client: { id: number; name: string } | null;
  items: QuoteItem[];
  contract: { id: number; accessToken: string } | null;
};

const statusLabel: Record<QuoteStatus, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviado",
  ACCEPTED: "Aceito",
  EXPIRED: "Expirado",
  CANCELLED: "Cancelado",
};

const statusBadgeClass: Record<QuoteStatus, string> = {
  DRAFT: "bg-white/5 text-white/60 border-white/10",
  SENT: "bg-blue-500/10 text-blue-300 border-blue-500/20",
  ACCEPTED: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  EXPIRED: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  CANCELLED: "bg-red-500/10 text-red-300 border-red-500/20",
};

const formatMoney = (cents: number, currency: string) => {
  if (currency === "BRL") return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `${currency} ${(cents / 100).toFixed(2)}`;
};

const getContractFormLink = () => `${window.location.origin}/formulario`;

const QuotesManager = () => {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<QuoteStatus | "ALL">("ALL");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [formLinks, setFormLinks] = useState<Record<number, string>>({});

  const queryParams = useMemo(() => {
    const params: any = {};
    if (q.trim()) params.q = q.trim();
    if (status !== "ALL") params.status = status;
    return params;
  }, [q, status]);

  useEffect(() => {
    const fetchQuotes = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/quotes", { params: queryParams });
        const list = (res.data.quotes ?? []) as Quote[];
        setQuotes(list);
        setSelectedId((current) => (current && list.some((quote) => quote.id === current) ? current : list[0]?.id ?? null));
      } catch (error) {
        console.error("Error fetching quotes:", error);
        toast.error("Erro ao carregar orçamentos");
        setQuotes([]);
        setSelectedId(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchQuotes();
  }, [queryParams, refreshKey]);

  const selectedQuote = quotes.find((quote) => quote.id === selectedId) ?? null;

  const replaceQuote = (next: Quote) => {
    setQuotes((prev) => prev.map((quote) => (quote.id === next.id ? next : quote)));
  };

  const ensureContract = async (quoteId: number) => {
    setBusyAction(`contract-${quoteId}`);
    try {
      const res = await api.post(`/contracts/from-quote/${quoteId}`);
      setQuotes((prev) => prev.map((quote) => (quote.id === quoteId ? { ...quote, contract: res.data.contract } : quote)));
      toast.success("Contrato criado");
    } catch (error: any) {
      console.error("Error creating contract:", error);
      toast.error(error?.response?.data?.message || "Erro ao criar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const createContractFormLink = async (quoteId: number) => {
    setBusyAction(`form-link-${quoteId}`);
    try {
      const formUrl = getContractFormLink();
      await navigator.clipboard.writeText(formUrl);
      setFormLinks((prev) => ({ ...prev, [quoteId]: formUrl }));
      toast.success("Link público do Formulário 2 copiado");
    } catch (error: any) {
      console.error("Error creating contract form link:", error);
      toast.error(error?.response?.data?.message || "Erro ao gerar link do Formulário 2");
    } finally {
      setBusyAction(null);
    }
  };

  const copyExistingContractFormLink = async (quote: Quote) => {
    const link = formLinks[quote.id] || getContractFormLink();
    try {
      await navigator.clipboard.writeText(link);
      setFormLinks((prev) => ({ ...prev, [quote.id]: link }));
      toast.success("Link do Formulário 2 copiado");
    } catch {
      toast.info(link);
    }
  };

  const updateStatus = async (quoteId: number, nextStatus: QuoteStatus) => {
    const previous = quotes;
    setQuotes((prev) => prev.map((quote) => (quote.id === quoteId ? { ...quote, status: nextStatus } : quote)));
    try {
      const res = await api.patch(`/quotes/${quoteId}`, { status: nextStatus });
      replaceQuote(res.data.quote);
      toast.success("Status atualizado");
    } catch (error) {
      console.error("Error updating quote:", error);
      toast.error("Erro ao atualizar status");
      setQuotes(previous);
    }
  };

  const duplicateQuote = async (quoteId: number) => {
    setBusyAction(`duplicate-${quoteId}`);
    try {
      const res = await api.post(`/quotes/${quoteId}/duplicate`);
      const quote = res.data.quote as Quote;
      setQuotes((prev) => [quote, ...prev]);
      setSelectedId(quote.id);
      toast.success("Orçamento duplicado como rascunho");
    } catch (error: any) {
      console.error("Error duplicating quote:", error);
      toast.error(error?.response?.data?.message || "Erro ao duplicar orçamento");
    } finally {
      setBusyAction(null);
    }
  };

  const archiveQuote = async (quoteId: number) => {
    setBusyAction(`archive-${quoteId}`);
    try {
      const res = await api.post(`/quotes/${quoteId}/archive`);
      replaceQuote(res.data.quote);
      toast.success("Orçamento arquivado/cancelado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar orçamento");
    } finally {
      setBusyAction(null);
    }
  };

  const restoreQuote = async (quoteId: number) => {
    setBusyAction(`restore-${quoteId}`);
    try {
      const res = await api.post(`/quotes/${quoteId}/restore`);
      replaceQuote(res.data.quote);
      toast.success("Orçamento restaurado como rascunho");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar orçamento");
    } finally {
      setBusyAction(null);
    }
  };

  const deleteQuote = async (quoteId: number) => {
    setBusyAction(`delete-${quoteId}`);
    try {
      await api.delete(`/quotes/${quoteId}`, { data: { confirmation: "EXCLUIR" } });
      setQuotes((prev) => prev.filter((quote) => quote.id !== quoteId));
      setSelectedId(null);
      toast.success("Orçamento excluído");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível excluir orçamento");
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
            <p className="admin-kicker mb-3">Commercial Engine</p>
            <h2 className="text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">Quotes</h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              Orçamentos conectados ao lead, client e contrato, com editor rápido e status operacional.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(220px,320px)_180px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar quote..."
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
            <p className="admin-kicker">Quote Queue</p>
            <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{quotes.length}</Badge>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-white/20" size={28} /></div>
          ) : quotes.length === 0 ? (
            <div className="admin-empty py-14">Nenhum orçamento encontrado.</div>
          ) : (
            <div className="max-h-[calc(100vh-300px)] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
              {quotes.map((quote) => {
                const active = quote.id === selectedId;
                return (
                  <button
                    key={quote.id}
                    type="button"
                    onClick={() => setSelectedId(quote.id)}
                    className={`w-full rounded-[22px] border p-4 text-left transition-all ${
                      active ? "border-[#f4c7d7]/25 bg-[#f4c7d7]/10" : "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.045]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-black text-white">Quote #{quote.id}</p>
                        <p className="mt-1 truncate text-[9px] font-black uppercase tracking-[0.18em] text-white/30">
                          {quote.client?.name || quote.lead?.name || "sem vínculo"}
                        </p>
                      </div>
                      <Badge className={`shrink-0 rounded-full border text-[9px] uppercase tracking-[0.12em] ${statusBadgeClass[quote.status]}`}>
                        {statusLabel[quote.status]}
                      </Badge>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs font-black text-white/60">
                      <span>{new Date(quote.createdAt).toLocaleDateString("pt-BR")}</span>
                      <span>{formatMoney(quote.totalCents || 0, quote.currency)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <main className="min-w-0">
          {!selectedQuote ? (
            <div className="admin-empty py-20">Selecione um orçamento para operar.</div>
          ) : (
            <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="space-y-5">
                <div className="admin-panel rounded-[28px] p-6">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <p className="admin-kicker">Selected Quote</p>
                      <h3 className="mt-2 text-3xl font-black uppercase italic leading-tight text-white">Orçamento #{selectedQuote.id}</h3>
                      <p className="mt-3 text-sm font-medium text-white/45">
                        {selectedQuote.client?.name || selectedQuote.lead?.name || "Sem cliente vinculado"}
                      </p>
                    </div>
                    <div className="text-left lg:text-right">
                      <p className="admin-kicker">Total</p>
                      <p className="mt-2 text-3xl font-black text-[#f4c7d7]">{formatMoney(selectedQuote.totalCents || 0, selectedQuote.currency)}</p>
                    </div>
                  </div>
                </div>

                <div className="admin-panel rounded-[28px] p-6">
                  <div className="mb-5 flex items-center gap-3">
                    <GitBranch size={16} className="text-[#f4c7d7]" />
                    <div>
                      <p className="admin-kicker">Operational Flow</p>
                      <h3 className="mt-1 text-lg font-black uppercase italic text-white">Lead → Client → Quote → Contract</h3>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      ["Lead", Boolean(selectedQuote.lead)],
                      ["Client", Boolean(selectedQuote.client)],
                      ["Quote", true],
                      ["Contract", Boolean(selectedQuote.contract)],
                    ].map(([label, done]) => (
                      <div key={String(label)} className={`rounded-2xl border px-4 py-2 text-[9px] font-black uppercase tracking-[0.16em] ${done ? "border-[#f4c7d7]/30 bg-[#f4c7d7]/10 text-[#f4c7d7]" : "border-white/10 text-white/25"}`}>
                        {label}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <div className="admin-panel rounded-[26px] p-5">
                    <p className="admin-kicker mb-4">Items Preview</p>
                    <div className="space-y-3">
                      {(selectedQuote.items ?? []).slice(0, 6).map((item, index) => (
                        <div key={`${item.name}-${index}`} className="rounded-[20px] border border-white/[0.05] bg-white/[0.025] p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-black text-white/85">{item.name}</p>
                              <p className="mt-1 text-[9px] font-black uppercase tracking-[0.16em] text-white/35">
                                {item.kind || "ITEM"} · qtd {item.quantity}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs font-black text-white/70">{formatMoney((item.quantity || 0) * (item.unitPriceCents || 0), selectedQuote.currency)}</span>
                          </div>
                        </div>
                      ))}
                      {(selectedQuote.items?.length ?? 0) === 0 ? <div className="admin-empty py-10">Sem itens cadastrados.</div> : null}
                    </div>
                  </div>
                  <div className="admin-panel rounded-[26px] p-5">
                    <p className="admin-kicker mb-4">Notes</p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/65">{selectedQuote.notes || "Sem observações cadastradas."}</p>
                  </div>
                </div>
              </div>

              <aside className="admin-panel h-fit rounded-[28px] p-5 2xl:sticky 2xl:top-6">
                <p className="admin-kicker">Quote Control</p>
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="mb-2 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Status</p>
                    <Select value={selectedQuote.status} onValueChange={(v: any) => updateStatus(selectedQuote.id, v)}>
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
                  <QuoteEditor quote={selectedQuote} onUpdate={replaceQuote} />
                  <AdminDocumentsPanel
                    filters={{ quoteId: selectedQuote.id }}
                    generateActions={[
                      {
                        label: "Baixar proposta em PDF",
                        endpoint: `/documents/quotes/${selectedQuote.id}/pdf`,
                      },
                    ]}
                  />
                  <div className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-4">
                    <div className="flex items-start gap-3">
                      <ScrollText size={16} className="mt-1 shrink-0 text-[#f4c7d7]" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">Formulário 2</p>
                        <p className="mt-2 text-sm font-semibold leading-6 text-white/55">
                          {selectedQuote.status === "ACCEPTED"
                            ? selectedQuote.contract?.accessToken
                              ? "Link gerado. Aguardando preenchimento da cliente."
                              : "Copie o link público para a cliente preencher os dados contratuais sem pré-preenchimento."
                            : "Disponível somente após o orçamento ser aceito/aprovado."}
                        </p>
                        {(formLinks[selectedQuote.id] || selectedQuote.contract?.accessToken) ? (
                          <p className="mt-3 break-all rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-[11px] font-semibold leading-5 text-white/45">
                            {formLinks[selectedQuote.id] || getContractFormLink()}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-4 grid gap-2">
                      <Button
                        onClick={() => createContractFormLink(selectedQuote.id)}
                        disabled={selectedQuote.status !== "ACCEPTED" || busyAction === `form-link-${selectedQuote.id}`}
                        className="h-11 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.16em] text-[#170d11] hover:bg-[#ffd9e6] disabled:opacity-40"
                      >
                        {busyAction === `form-link-${selectedQuote.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Copy size={14} className="mr-2" />}
                        {selectedQuote.contract?.accessToken ? "Copiar link do Formulário 2" : "Gerar link do Formulário 2"}
                      </Button>
                      {selectedQuote.contract?.accessToken ? (
                        <Button onClick={() => copyExistingContractFormLink(selectedQuote)} variant="outline" className="h-11 w-full rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
                          <Copy size={14} className="mr-2" />
                          Copiar sem regenerar
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {selectedQuote.status === "DRAFT" ? (
                    <Button onClick={() => updateStatus(selectedQuote.id, "SENT")} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                      <FileText size={14} className="mr-2" />
                      Marcar como enviado
                    </Button>
                  ) : null}
                  <Button onClick={() => duplicateQuote(selectedQuote.id)} disabled={busyAction === `duplicate-${selectedQuote.id}`} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                    {busyAction === `duplicate-${selectedQuote.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Copy size={14} className="mr-2" />}
                    Duplicar Orçamento
                  </Button>
                  <Button onClick={() => ensureContract(selectedQuote.id)} disabled={busyAction === `contract-${selectedQuote.id}`} className="h-11 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.16em] text-[#170d11] hover:bg-[#ffd9e6]">
                    {busyAction === `contract-${selectedQuote.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <ScrollText size={14} className="mr-2" />}
                    Gerar Contract
                  </Button>
                  {selectedQuote.contract?.accessToken ? (
                    <Button asChild variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                      <a href={getContractPortalUrl(selectedQuote.contract.accessToken)} target="_blank" rel="noreferrer">
                        Abrir Contract <ExternalLink size={13} className="ml-2" />
                      </a>
                    </Button>
                  ) : null}
                  <AdminRecordActions
                    actions={[
                      selectedQuote.status === "CANCELLED"
                        ? {
                            label: "Restaurar",
                            title: "Restaurar orçamento?",
                            description: "O orçamento voltará como rascunho.",
                            onConfirm: () => restoreQuote(selectedQuote.id),
                          }
                        : {
                            label: "Arquivar",
                            title: "Arquivar/cancelar orçamento?",
                            description: "O orçamento sairá das listas padrão. Orçamentos com contrato assinado permanecem protegidos.",
                            onConfirm: () => archiveQuote(selectedQuote.id),
                          },
                      {
                        label: "Excluir",
                        title: "Excluir orçamento permanentemente?",
                        description: "Apenas rascunhos sem contrato podem ser excluídos.",
                        confirmText: "EXCLUIR",
                        tone: "danger",
                        onConfirm: () => deleteQuote(selectedQuote.id),
                      },
                    ]}
                  />
                </div>
              </aside>
            </div>
          )}
        </main>
      </section>
    </motion.div>
  );
};

const QuoteEditor = ({ quote, onUpdate }: { quote: Quote; onUpdate: (quote: Quote) => void }) => {
  const [draftDiscount, setDraftDiscount] = useState<number>(quote.discountCents || 0);
  const [draftItems, setDraftItems] = useState<QuoteItem[]>(quote.items ?? []);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDraftDiscount(quote.discountCents || 0);
    setDraftItems(quote.items ?? []);
  }, [quote.id, quote.discountCents, quote.items]);

  const saveItems = async () => {
    setIsSaving(true);
    try {
      const res = await api.put(`/quotes/${quote.id}/items`, { items: draftItems, discountCents: draftDiscount });
      onUpdate(res.data.quote);
      toast.success("Orçamento atualizado");
    } catch (error) {
      console.error("Error saving quote items:", error);
      toast.error("Erro ao salvar orçamento");
    } finally {
      setIsSaving(false);
    }
  };

  const addItem = () => {
    setDraftItems((prev) => [
      ...prev,
      { name: "Novo item", description: null, kind: "EXTRA", quantity: 1, unitPriceCents: 0, isOptional: true, isSelected: false },
    ]);
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
          <FileText size={14} className="mr-2" />
          Editar Itens
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto rounded-3xl border border-white/10 bg-[#0c0c0c] text-white custom-scrollbar">
        <DialogHeader>
          <DialogTitle>Orçamento #{quote.id}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="flex items-center justify-between">
              <p className="admin-kicker">Itens e upsell</p>
              <Button onClick={addItem} className="h-10 rounded-2xl bg-white text-black hover:bg-white/90">
                <Plus size={16} className="mr-2" />
                Item
              </Button>
            </div>

            <div className="space-y-3">
              {draftItems.map((item, index) => (
                <div key={index} className="space-y-3 rounded-2xl border border-white/5 bg-white/5 p-4">
                  <div className="flex items-center gap-3">
                    <Input
                      value={item.name}
                      onChange={(e) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, name: e.target.value } : p)))}
                      className="h-10 rounded-xl border-white/10 bg-white/5 focus:border-white/20"
                    />
                    <Input
                      value={item.kind || ""}
                      onChange={(e) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, kind: e.target.value } : p)))}
                      placeholder="kind"
                      className="h-10 w-32 rounded-xl border-white/10 bg-white/5 text-xs focus:border-white/20"
                    />
                    <Button
                      variant="ghost"
                      className="h-10 w-10 rounded-xl text-red-400/70 hover:bg-red-500/10 hover:text-red-300"
                      onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                    <Input
                      value={item.description || ""}
                      onChange={(e) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, description: e.target.value || null } : p)))}
                      placeholder="Descrição"
                      className="h-10 rounded-xl border-white/10 bg-white/5 focus:border-white/20 md:col-span-2"
                    />
                    <Input
                      value={String(item.quantity)}
                      onChange={(e) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, quantity: Math.max(1, Number(e.target.value || 1)) } : p)))}
                      placeholder="Qtd"
                      className="h-10 rounded-xl border-white/10 bg-white/5 focus:border-white/20"
                    />
                    <Input
                      value={String(item.unitPriceCents)}
                      onChange={(e) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, unitPriceCents: Math.max(0, Number(e.target.value || 0)) } : p)))}
                      placeholder="Centavos"
                      className="h-10 rounded-xl border-white/10 bg-white/5 focus:border-white/20"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-xs font-bold text-white/60">
                        <Switch checked={item.isOptional} onCheckedChange={(checked) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, isOptional: checked } : p)))} />
                        Optional
                      </label>
                      <label className="flex items-center gap-2 text-xs font-bold text-white/60">
                        <Switch checked={item.isSelected} onCheckedChange={(checked) => setDraftItems((prev) => prev.map((p, i) => (i === index ? { ...p, isSelected: checked } : p)))} />
                        Selecionado
                      </label>
                    </div>
                    <p className="text-xs font-bold text-white/50">{formatMoney((item.quantity || 0) * (item.unitPriceCents || 0), quote.currency)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-3 rounded-3xl border border-white/5 bg-white/5 p-5">
              <p className="admin-kicker">Desconto</p>
              <Input
                value={String(draftDiscount)}
                onChange={(e) => setDraftDiscount(Math.max(0, Number(e.target.value || 0)))}
                placeholder="Desconto em centavos"
                className="h-12 rounded-2xl border-white/10 bg-white/5 focus:border-white/20"
              />
              <Button onClick={saveItems} disabled={isSaving} className="h-12 w-full rounded-2xl bg-white text-black hover:bg-white/90">
                {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} className="mr-2" />}
                Salvar
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default QuotesManager;
