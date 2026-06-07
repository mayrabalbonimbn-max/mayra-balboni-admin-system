import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowUpRight,
  AtSign,
  CalendarDays,
  CreditCard,
  Edit3,
  ExternalLink,
  FileText,
  GitBranch,
  Image,
  Loader2,
  Mail,
  Phone,
  Plus,
  Search,
  ScrollText,
  Sparkles,
  UserRound,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { ClientTimeline } from "@/components/admin/ClientTimeline";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import { formatCpf, formatPhone, formatRg } from "@/lib/masks";

interface Client {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

type ClientDetails = Client & {
  leads?: any[];
  appointments?: any[];
  quotes?: any[];
  contracts?: any[];
  galleries?: any[];
  orders?: any[];
  tasks?: any[];
  events?: any[];
};

type ClientDraft = {
  name: string;
  cpf: string;
  rg: string;
  email: string;
  phone: string;
  alternatePhone: string;
  instagram: string;
  source: string;
  notes: string;
};

const emptyDraft: ClientDraft = {
  name: "",
  cpf: "",
  rg: "",
  email: "",
  phone: "",
  alternatePhone: "",
  instagram: "",
  source: "WHATSAPP",
  notes: "",
};

const sourceOptions = [
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "REFERRAL", label: "Indicação" },
  { value: "RETURNING_CLIENT", label: "Cliente antigo" },
  { value: "SITE", label: "Site" },
  { value: "OTHER", label: "Outro" },
];

const sourceLabelToValue = new Map(sourceOptions.map((option) => [option.label.toLowerCase(), option.value]));

const fmt = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format((cents || 0) / 100);

const journeySteps = [
  { key: "leads", label: "Lead", tone: "border-blue-400/35 text-blue-300" },
  { key: "quotes", label: "Quote", tone: "border-amber-400/35 text-amber-300" },
  { key: "contracts", label: "Contract", tone: "border-[#f4c7d7]/35 text-[#f4c7d7]" },
  { key: "payments", label: "Payment", tone: "border-emerald-400/35 text-emerald-300" },
  { key: "appointments", label: "Scheduling", tone: "border-sky-400/35 text-sky-300" },
  { key: "galleries", label: "Gallery", tone: "border-pink-300/35 text-pink-200" },
];

const EmptyState = ({ children }: { children: string }) => <div className="admin-empty py-10">{children}</div>;

const parseClientNotes = (notes?: string | null) => {
  const raw = notes ?? "";
  const manualBlock = raw.match(/\[Dados manuais\]([\s\S]*?)\[\/Dados manuais\]/);
  const metadata = manualBlock?.[1] ?? "";
  const sourceLabel = metadata.match(/Origem:\s*(.+)/i)?.[1]?.trim().toLowerCase() ?? "";
  const instagram = metadata.match(/Instagram:\s*@?(.+)/i)?.[1]?.trim() ?? "";
  const alternatePhone = metadata.match(/Telefone alternativo:\s*(.+)/i)?.[1]?.trim() ?? "";
  const cpf = metadata.match(/CPF:\s*(.+)/i)?.[1]?.trim() ?? "";
  const rg = metadata.match(/RG:\s*(.+)/i)?.[1]?.trim() ?? "";
  const cleanedNotes = raw
    .replace(/\[Dados manuais\][\s\S]*?\[\/Dados manuais\]/, "")
    .replace(/^\s*Observações internas:\s*/i, "")
    .trim();

  return {
    source: manualBlock ? sourceLabelToValue.get(sourceLabel) ?? "OTHER" : "OTHER",
    instagram,
    alternatePhone: formatPhone(alternatePhone),
    cpf: formatCpf(cpf),
    rg: formatRg(rg),
    notes: cleanedNotes,
  };
};

const clientToDraft = (client?: Client | null): ClientDraft => {
  if (!client) return { ...emptyDraft };
  const parsed = parseClientNotes(client.notes);
  return {
    name: client.name ?? "",
    cpf: parsed.cpf,
    rg: parsed.rg,
    email: client.email ?? "",
    phone: formatPhone(client.phone ?? ""),
    alternatePhone: parsed.alternatePhone,
    instagram: parsed.instagram,
    source: parsed.source,
    notes: parsed.notes,
  };
};

const getErrorMessage = (error: any, fallback: string) => error?.response?.data?.message || fallback;

const ClientsManager = () => {
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [details, setDetails] = useState<ClientDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [q, setQ] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState<ClientDraft>({ ...emptyDraft });
  const [editDraft, setEditDraft] = useState<ClientDraft>({ ...emptyDraft });

  const queryParams = useMemo(() => {
    const params: any = {};
    if (q.trim()) params.q = q.trim();
    if (showArchived) params.archived = "true";
    return params;
  }, [q, showArchived]);

  useEffect(() => {
    const fetchClients = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/clients", { params: queryParams });
        const list = (res.data.clients ?? []) as Client[];
        setClients(list);
        setSelectedId((current) => {
          if (current && list.some((client) => client.id === current)) return current;
          return list[0]?.id ?? null;
        });
      } catch (error) {
        console.error("Error fetching clients:", error);
        toast.error("Erro ao carregar clientes");
        setClients([]);
        setSelectedId(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchClients();
  }, [queryParams, refreshKey]);

  useEffect(() => {
    const loadDetails = async () => {
      if (!selectedId) {
        setDetails(null);
        return;
      }
      setIsLoadingDetails(true);
      try {
        const res = await api.get(`/clients/${selectedId}`);
        setDetails(res.data.client ?? null);
      } catch (error) {
        console.error("Error fetching client details:", error);
        toast.error("Erro ao carregar ecossistema do cliente");
        setDetails(null);
      } finally {
        setIsLoadingDetails(false);
      }
    };
    loadDetails();
  }, [selectedId, refreshKey]);

  useEffect(() => {
    setEditDraft(clientToDraft(details));
  }, [details]);

  const validateDraft = (clientDraft: ClientDraft) => {
    if (!clientDraft.name.trim()) {
      toast.error("Nome completo é obrigatório.");
      return false;
    }
    if (!clientDraft.email.trim() && !clientDraft.phone.trim()) {
      toast.error("Informe WhatsApp ou e-mail.");
      return false;
    }
    return true;
  };

  const clientPayload = (clientDraft: ClientDraft) => ({
    fullName: clientDraft.name.trim(),
    cpf: clientDraft.cpf.trim() || null,
    rg: clientDraft.rg.trim() || null,
    email: clientDraft.email.trim() || null,
    whatsapp: clientDraft.phone.trim() || null,
    phone: clientDraft.phone.trim() || null,
    alternatePhone: clientDraft.alternatePhone.trim() || null,
    instagram: clientDraft.instagram.trim() || null,
    source: clientDraft.source,
    notes: clientDraft.notes.trim() || null,
  });

  const createClient = async () => {
    if (!validateDraft(draft)) return;
    setIsCreating(true);
    try {
      const res = await api.post("/clients", clientPayload(draft));
      const client = res.data.client as Client;
      setClients((prev) => [client, ...prev]);
      setSelectedId(client.id);
      setDraft({ ...emptyDraft });
      setCreateOpen(false);
      toast.success("Cliente criado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      console.error("Error creating client:", error);
      toast.error(getErrorMessage(error, "Erro ao criar cliente"));
    } finally {
      setIsCreating(false);
    }
  };

  const updateClient = async () => {
    if (!selectedClient || !validateDraft(editDraft)) return;
    setIsSavingEdit(true);
    try {
      const res = await api.patch(`/clients/${selectedClient.id}`, clientPayload(editDraft));
      const client = res.data.client as Client;
      setClients((prev) => prev.map((item) => (item.id === client.id ? client : item)));
      setDetails((current) => (current && current.id === client.id ? ({ ...current, ...client } as ClientDetails) : current));
      setEditOpen(false);
      toast.success("Cliente atualizado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      console.error("Error updating client:", error);
      toast.error(getErrorMessage(error, "Erro ao atualizar cliente"));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const selectedClient = details ?? clients.find((client) => client.id === selectedId) ?? null;
  const selectedManualData = useMemo(() => parseClientNotes(selectedClient?.notes), [selectedClient?.notes]);
  const paidPayments =
    details?.contracts?.flatMap((contract: any) => contract.payments ?? []).filter((payment: any) => payment.status === "PAID") ?? [];
  const firstGallery = details?.galleries?.[0];
  const hasBusinessLinks =
    (details?.quotes?.length ?? 0) > 0 ||
    (details?.contracts?.length ?? 0) > 0 ||
    (details?.galleries?.length ?? 0) > 0;

  const relationStats = [
    { label: "Leads", value: details?.leads?.length ?? 0, icon: <UserRound size={16} className="text-blue-300" /> },
    { label: "Quotes", value: details?.quotes?.length ?? 0, icon: <FileText size={16} className="text-amber-300" /> },
    { label: "Contracts", value: details?.contracts?.length ?? 0, icon: <ScrollText size={16} className="text-[#f4c7d7]" /> },
    { label: "Payments", value: paidPayments.length, icon: <CreditCard size={16} className="text-emerald-300" /> },
    { label: "Scheduling", value: details?.appointments?.length ?? 0, icon: <CalendarDays size={16} className="text-sky-300" /> },
    { label: "Galleries", value: details?.galleries?.length ?? 0, icon: <Image size={16} className="text-pink-200" /> },
  ];

  const archiveClient = async (clientId: number) => {
    try {
      await api.post(`/clients/${clientId}/archive`);
      toast.success("Cliente arquivado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar cliente");
    }
  };

  const restoreClient = async (clientId: number) => {
    try {
      await api.post(`/clients/${clientId}/restore`);
      toast.success("Cliente restaurado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar cliente");
    }
  };

  const deleteClient = async (clientId: number) => {
    try {
      await api.delete(`/clients/${clientId}`, { data: { confirmation: "EXCLUIR" } });
      toast.success("Cliente excluído");
      setClients((prev) => prev.filter((client) => client.id !== clientId));
      setSelectedId(null);
      setDetails(null);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível excluir cliente");
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="max-w-full space-y-6 overflow-x-hidden pb-20">
      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.06] bg-[#080707]/80 px-5 py-5 shadow-[0_24px_70px_rgba(0,0,0,0.38)] md:px-7 md:py-6">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/40 to-transparent" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-3">
              <span className="h-px w-9 bg-[#f4c7d7]/50" />
              <span className="admin-kicker">Client Operating Layer</span>
            </div>
            <h2 className="text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">
              Client Ecosystem
            </h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              Base viva de clientes com histórico, vínculos comerciais, agenda, pagamentos e entrega final.
            </p>
          </div>

          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button className="h-12 shrink-0 rounded-[18px] bg-[#f4c7d7] px-5 text-[10px] font-black uppercase tracking-[0.2em] text-[#170d11] hover:bg-[#ffd9e6]">
                <Plus size={16} className="mr-2" />
                Novo Cliente
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border border-white/10 bg-[#0c0c0c] text-white max-w-xl">
              <DialogHeader>
                <DialogTitle>Criar Cliente</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <ClientFormFields draft={draft} onChange={setDraft} />
                <div className="flex justify-end gap-3 pt-2">
                  <Button
                    onClick={createClient}
                    disabled={isCreating || !draft.name.trim() || (!draft.email.trim() && !draft.phone.trim())}
                    className="bg-white text-black hover:bg-white/90 h-12 rounded-2xl font-bold"
                  >
                    {isCreating ? <Loader2 className="animate-spin" size={18} /> : "Salvar"}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[340px_minmax(0,1fr)] 2xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <div className="admin-panel rounded-[26px] p-4">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar clientes..."
                className="h-11 rounded-2xl border-white/5 bg-white/5 pl-12 focus:border-white/20"
              />
            </div>
            <Button
              onClick={() => setShowArchived((value) => !value)}
              variant="outline"
              className="mt-3 h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10"
            >
              {showArchived ? "Ver ativos" : "Ver arquivados"}
            </Button>
          </div>

          <div className="admin-panel rounded-[26px] p-3">
            <div className="px-3 py-3 flex items-center justify-between">
              <p className="admin-kicker">Client Index</p>
              <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{clients.length}</Badge>
            </div>

            {isLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="animate-spin text-white/20" size={28} />
              </div>
            ) : clients.length === 0 ? (
              <EmptyState>Nenhum cliente encontrado.</EmptyState>
            ) : (
              <div className="max-h-[calc(100vh-310px)] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
                {clients.map((client) => {
                  const active = client.id === selectedId;
                  return (
                    <button
                      key={client.id}
                      type="button"
                      onClick={() => setSelectedId(client.id)}
                      className={`w-full rounded-[22px] border p-3.5 text-left transition-all ${
                        active
                          ? "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 shadow-[0_18px_50px_rgba(244,199,215,0.08)]"
                          : "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.045]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-white">{client.name}</p>
                          <p className="mt-1 text-[9px] font-black uppercase tracking-[0.2em] text-white/25">
                            #{client.id} · {new Date(client.updatedAt).toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                        <UsersRound size={16} className={active ? "text-[#f4c7d7]" : "text-white/25"} />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Badge className="rounded-full border border-white/10 bg-white/5 text-[9px] font-black uppercase tracking-[0.14em] text-white/40">
                          {client.email ? "email" : "sem email"}
                        </Badge>
                        <Badge className="rounded-full border border-white/10 bg-white/5 text-[9px] font-black uppercase tracking-[0.14em] text-white/40">
                          {client.phone ? "telefone" : "sem telefone"}
                        </Badge>
                        {client.archivedAt ? (
                          <Badge className="rounded-full border border-white/10 bg-white/5 text-[9px] font-black uppercase tracking-[0.14em] text-white/40">
                            arquivado
                          </Badge>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        <main className="min-w-0">
          {!selectedClient ? (
            <EmptyState>Selecione ou crie um cliente para visualizar o ecossistema.</EmptyState>
          ) : (
            <div className="space-y-5">
              <section className="admin-panel rounded-[28px] p-5 md:p-6">
                <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,380px)] xl:items-start">
                  <div className="min-w-0">
                    <div className="mb-4 flex items-start gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[18px] border border-[#f4c7d7]/20 bg-[#f4c7d7]/10">
                        <UserRound size={18} className="text-[#f4c7d7]" />
                      </div>
                      <div className="min-w-0">
                        <p className="admin-kicker">Selected Client</p>
                        <h3 className="mt-1 break-words text-2xl font-black uppercase italic leading-tight tracking-tight text-white md:text-3xl">
                          {selectedClient.name}
                        </h3>
                      </div>
                    </div>
                    <div className="flex max-w-full flex-wrap gap-2 text-xs font-bold text-white/50">
                      <span className="flex min-w-0 items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">
                        <Mail size={13} /> {selectedClient.email || "sem email"}
                      </span>
                      <span className="flex min-w-0 items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">
                        <Phone size={13} /> {formatPhone(selectedClient.phone || "") || "sem telefone"}
                      </span>
                      {selectedManualData.instagram ? (
                        <span className="flex min-w-0 items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">
                          <AtSign size={13} /> @{selectedManualData.instagram}
                        </span>
                      ) : null}
                      <span className="flex min-w-0 items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.025] px-3 py-2">
                        Origem: {sourceOptions.find((option) => option.value === selectedManualData.source)?.label ?? "Outro"}
                      </span>
                    </div>
                    <div className="mt-4 rounded-[22px] border border-white/[0.05] bg-white/[0.025] p-4">
                      <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Observações internas</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/55">
                        {selectedManualData.notes || "Sem observações internas."}
                      </p>
                      {selectedManualData.alternatePhone ? (
                        <p className="mt-3 text-xs font-bold text-white/40">Telefone alternativo: {selectedManualData.alternatePhone}</p>
                      ) : null}
                      {selectedManualData.cpf || selectedManualData.rg ? (
                        <p className="mt-3 text-xs font-bold text-white/40">
                          {[selectedManualData.cpf ? `CPF: ${selectedManualData.cpf}` : "", selectedManualData.rg ? `RG: ${selectedManualData.rg}` : ""].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                    <Dialog open={editOpen} onOpenChange={setEditOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" className="h-11 min-w-0 rounded-[16px] border-white/[0.08] bg-white/[0.035] text-[9px] font-black uppercase tracking-[0.16em] text-white hover:bg-white/[0.07]">
                          <Edit3 size={13} className="mr-2" />
                          Editar cliente
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border border-white/10 bg-[#0c0c0c] text-white max-w-xl">
                        <DialogHeader>
                          <DialogTitle>Editar cliente</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4">
                          <ClientFormFields draft={editDraft} onChange={setEditDraft} />
                          <div className="flex justify-end gap-3 pt-2">
                            <Button
                              onClick={updateClient}
                              disabled={isSavingEdit || !editDraft.name.trim() || (!editDraft.email.trim() && !editDraft.phone.trim())}
                              className="h-12 rounded-2xl bg-white font-bold text-black hover:bg-white/90"
                            >
                              {isSavingEdit ? <Loader2 className="animate-spin" size={18} /> : "Salvar alterações"}
                            </Button>
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>
                    <Button asChild className="h-11 min-w-0 rounded-[16px] bg-[#f4c7d7] text-[9px] font-black uppercase tracking-[0.16em] text-[#170d11] hover:bg-[#ffd9e6]">
                      <Link to={`/admin/quotes?clientId=${selectedClient.id}`}>
                        Criar orçamento <ArrowUpRight size={13} className="ml-2" />
                      </Link>
                    </Button>
                    <Button asChild variant="outline" className="h-11 min-w-0 rounded-[16px] border-white/[0.08] bg-white/[0.035] text-[9px] font-black uppercase tracking-[0.16em] text-white hover:bg-white/[0.07]">
                      <Link to={`/admin/contracts?clientId=${selectedClient.id}`}>
                        Criar contrato <ArrowUpRight size={13} className="ml-2" />
                      </Link>
                    </Button>
                    <Button asChild variant="outline" className="h-11 min-w-0 rounded-[16px] border-white/[0.08] bg-white/[0.035] text-[9px] font-black uppercase tracking-[0.16em] text-white hover:bg-white/[0.07]">
                      {firstGallery?.accessToken ? (
                        <a href={`/cliente/${firstGallery.accessToken}`} target="_blank" rel="noreferrer">
                          Open Gallery <ExternalLink size={13} className="ml-2" />
                        </a>
                      ) : (
                        <Link to={`/admin/client-galleries?clientId=${selectedClient.id}`}>
                          Criar galeria <ArrowUpRight size={13} className="ml-2" />
                        </Link>
                      )}
                    </Button>
                  </div>
                </div>
                <div className="mt-5 max-w-sm">
                  <AdminRecordActions
                    actions={[
                      selectedClient.archivedAt
                        ? {
                            label: "Restaurar",
                            title: "Restaurar cliente?",
                            description: `${selectedClient.name} voltará para as listas padrão.`,
                            onConfirm: () => restoreClient(selectedClient.id),
                          }
                        : {
                            label: "Arquivar",
                            title: "Arquivar cliente?",
                            description: `${selectedClient.name} ficará oculto nas listas padrão sem perder histórico comercial, financeiro ou de entrega.`,
                            onConfirm: () => archiveClient(selectedClient.id),
                          },
                      {
                        label: "Excluir",
                        title: "Excluir cliente permanentemente?",
                        description: "Só será permitido sem contratos, pagamentos, agendamentos, pedidos ou galerias vinculadas.",
                        confirmText: "EXCLUIR",
                        tone: "danger",
                        onConfirm: () => deleteClient(selectedClient.id),
                      },
                    ]}
                  />
                </div>
              </section>

              {isLoadingDetails ? (
                <div className="flex items-center justify-center py-24">
                  <Loader2 className="animate-spin text-white/20" size={30} />
                </div>
              ) : !details ? (
                <EmptyState>Não foi possível carregar os detalhes deste cliente.</EmptyState>
              ) : (
                <>
                  <section className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
                    {relationStats.map((stat) => (
                      <div key={stat.label} className="admin-panel rounded-[22px] p-4">
                        <div className="flex items-center justify-between">
                          {stat.icon}
                          <span className="text-xl font-black text-white">{stat.value}</span>
                        </div>
                        <p className="mt-3 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{stat.label}</p>
                      </div>
                    ))}
                  </section>

                  {!hasBusinessLinks ? (
                    <div className="admin-panel rounded-[24px] border border-white/[0.06] p-5 text-sm font-medium text-white/45">
                      Nenhum orçamento, contrato ou galeria vinculados ainda.
                    </div>
                  ) : null}

                  <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
                    <div className="min-w-0 space-y-5">
                      <div className="admin-panel rounded-[28px] p-5">
                        <div className="mb-5 flex items-start gap-3">
                          <GitBranch size={16} className="mt-1 shrink-0 text-[#f4c7d7]" />
                          <div className="min-w-0">
                            <p className="admin-kicker">Journey Map</p>
                            <h3 className="mt-1 text-base font-black uppercase italic leading-tight text-white md:text-lg">
                              Lead → Quote → Contract → Payment → Scheduling → Gallery
                            </h3>
                          </div>
                        </div>
                        <div className="flex max-w-full flex-wrap gap-2">
                          {journeySteps.map((step) => {
                            const done =
                              step.key === "payments"
                                ? paidPayments.length > 0
                                : ((details as any)[step.key]?.length ?? 0) > 0;
                            return (
                              <div
                                key={step.key}
                                className={`rounded-2xl border px-3 py-2 text-[9px] font-black uppercase tracking-[0.14em] ${
                                  done ? `${step.tone} bg-white/[0.035]` : "border-white/10 text-white/25"
                                }`}
                              >
                                {step.label}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
                        <RelationPanel title="Leads" items={details.leads ?? []} empty="Nenhum lead vinculado." render={(lead: any) => (
                          <RelationRow key={lead.id} title={lead.name} meta={`${lead.status || "NEW"} · ${lead.source || "sem origem"}`} />
                        )} />

                        <RelationPanel title="Quotes" items={details.quotes ?? []} empty="Nenhum orçamento vinculado." render={(quote: any) => (
                          <RelationRow key={quote.id} title={`Quote #${quote.id}`} meta={`${quote.status} · ${fmt(quote.totalCents || 0)}`} />
                        )} />

                        <RelationPanel title="Contracts & Payments" items={details.contracts ?? []} empty="Nenhum contrato vinculado." render={(contract: any) => {
                          const paid = (contract.payments ?? []).some((payment: any) => payment.status === "PAID");
                          return (
                            <RelationRow
                              key={contract.id}
                              title={`Contract #${contract.id}`}
                              meta={`${contract.status} · ${paid ? "pago" : "pagamento pendente"}`}
                              accent={paid ? "text-emerald-300" : "text-amber-300"}
                            />
                          );
                        }} />

                        <RelationPanel title="Scheduling & Galleries" items={[...(details.appointments ?? []), ...(details.galleries ?? [])]} empty="Nenhum agendamento ou galeria." render={(item: any) => (
                          item.startAt ? (
                            <RelationRow key={`a-${item.id}`} title={item.title} meta={`${item.status} · ${new Date(item.startAt).toLocaleDateString("pt-BR")}`} />
                          ) : (
                            <RelationRow key={`g-${item.id}`} title={item.title} meta={`${item.isUnlocked ? "liberada" : "travada"} · ${(item._count?.photos ?? 0)} fotos`} accent="text-pink-200" />
                          )
                        )} />
                      </div>
                    </div>

                    <div className="admin-panel h-fit rounded-[28px] p-5 xl:sticky xl:top-6">
                      <div className="mb-5 flex items-center justify-between gap-4">
                        <div>
                          <p className="admin-kicker">ActivityEvent</p>
                          <h3 className="mt-1 text-lg font-black uppercase italic text-white">Timeline</h3>
                        </div>
                        <Sparkles size={17} className="text-[#f4c7d7]" />
                      </div>
                      <ClientTimeline events={details.events ?? []} />

                      {(details.tasks ?? []).filter((task: any) => task.status === "PENDING").length > 0 ? (
                        <div className="mt-7 border-t border-white/[0.06] pt-6">
                          <p className="mb-3 text-[9px] font-black uppercase tracking-[0.22em] text-white/30">Tarefas pendentes</p>
                          <div className="space-y-2">
                            {(details.tasks ?? []).filter((task: any) => task.status === "PENDING").slice(0, 5).map((task: any) => (
                              <div key={task.id} className="rounded-[18px] border border-amber-300/10 bg-amber-300/[0.035] px-4 py-3">
                                <p className="text-xs font-black text-white/80">{task.title}</p>
                                <p className="mt-1 text-[9px] font-black uppercase tracking-[0.16em] text-amber-200/60">
                                  {new Date(task.dueAt).toLocaleDateString("pt-BR")}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </section>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </motion.div>
  );
};

const RelationPanel = ({
  title,
  items,
  empty,
  render,
}: {
  title: string;
  items: any[];
  empty: string;
  render: (item: any) => ReactNode;
}) => (
  <div className="admin-panel rounded-[30px] p-6">
    <div className="mb-5 flex items-center justify-between">
      <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">{title}</p>
      <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{items.length}</Badge>
    </div>
    {items.length === 0 ? <EmptyState>{empty}</EmptyState> : <div className="space-y-3">{items.slice(0, 8).map(render)}</div>}
  </div>
);

const fieldLabelClass = "text-[9px] font-black uppercase tracking-[0.18em] text-white/35";
const fieldClass = "h-12 rounded-2xl border-white/5 bg-white/5 focus:border-white/20";

const ClientFormFields = ({
  draft,
  onChange,
}: {
  draft: ClientDraft;
  onChange: (next: ClientDraft | ((current: ClientDraft) => ClientDraft)) => void;
}) => (
  <div className="space-y-4">
    <div className="space-y-2">
      <p className={fieldLabelClass}>Nome completo *</p>
      <Input
        value={draft.name}
        onChange={(e) => onChange((current) => ({ ...current, name: e.target.value }))}
        placeholder="Cliente Manual Teste"
        className={fieldClass}
      />
    </div>

    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <p className={fieldLabelClass}>CPF</p>
        <Input
          value={draft.cpf}
          inputMode="numeric"
          maxLength={14}
          onChange={(e) => onChange((current) => ({ ...current, cpf: formatCpf(e.target.value) }))}
          placeholder="444.555.666-77"
          className={fieldClass}
        />
      </div>
      <div className="space-y-2">
        <p className={fieldLabelClass}>RG</p>
        <Input
          value={draft.rg}
          inputMode="text"
          maxLength={12}
          onChange={(e) => onChange((current) => ({ ...current, rg: formatRg(e.target.value) }))}
          placeholder="60.607.453-1"
          className={fieldClass}
        />
      </div>
    </div>

    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <p className={fieldLabelClass}>WhatsApp</p>
        <Input
          value={draft.phone}
          inputMode="numeric"
          maxLength={15}
          onChange={(e) => onChange((current) => ({ ...current, phone: formatPhone(e.target.value) }))}
          placeholder="(11) 99999-9999"
          className={fieldClass}
        />
      </div>
      <div className="space-y-2">
        <p className={fieldLabelClass}>E-mail</p>
        <Input
          value={draft.email}
          onChange={(e) => onChange((current) => ({ ...current, email: e.target.value }))}
          placeholder="cliente@example.com"
          className={fieldClass}
        />
      </div>
    </div>

    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <p className={fieldLabelClass}>Telefone alternativo</p>
        <Input
          value={draft.alternatePhone}
          inputMode="numeric"
          maxLength={15}
          onChange={(e) => onChange((current) => ({ ...current, alternatePhone: formatPhone(e.target.value) }))}
          placeholder="Opcional"
          className={fieldClass}
        />
      </div>
      <div className="space-y-2">
        <p className={fieldLabelClass}>Instagram</p>
        <Input
          value={draft.instagram}
          onChange={(e) => onChange((current) => ({ ...current, instagram: e.target.value }))}
          placeholder="@usuario"
          className={fieldClass}
        />
      </div>
    </div>

    <div className="space-y-2">
      <p className={fieldLabelClass}>Origem do cliente</p>
      <Select value={draft.source} onValueChange={(value) => onChange((current) => ({ ...current, source: value }))}>
        <SelectTrigger className={fieldClass}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-white/10 bg-[#0c0c0c] text-white">
          {sourceOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>

    <div className="space-y-2">
      <p className={fieldLabelClass}>Observações internas</p>
      <Textarea
        value={draft.notes}
        onChange={(e) => onChange((current) => ({ ...current, notes: e.target.value }))}
        placeholder="Contexto comercial, preferências e histórico de conversa."
        className="min-h-28 rounded-2xl border-white/5 bg-white/5 focus:border-white/20"
      />
    </div>
    <p className="text-xs leading-relaxed text-white/35">Informe nome e pelo menos WhatsApp ou e-mail. CPF e RG são preservados nos dados manuais do cadastro.</p>
  </div>
);

const RelationRow = ({ title, meta, accent = "text-white/40" }: { title: string; meta: string; accent?: string }) => (
  <div className="flex items-center justify-between gap-4 rounded-[20px] border border-white/[0.05] bg-white/[0.025] p-4">
    <div className="min-w-0">
      <p className="truncate text-sm font-black text-white/80">{title}</p>
      <p className={`mt-1 text-[9px] font-black uppercase tracking-[0.16em] ${accent}`}>{meta}</p>
    </div>
    <ArrowUpRight size={14} className="shrink-0 text-white/20" />
  </div>
);

export default ClientsManager;
