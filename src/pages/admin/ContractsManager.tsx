import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  GitBranch,
  Loader2,
  LockKeyhole,
  RefreshCw,
  Search,
  ScrollText,
  Send,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import { AdminDocumentsPanel } from "@/components/admin/AdminDocumentsPanel";
import ContractPdfActions from "@/components/contracts/ContractPdfActions";
import { getContractPortalUrl } from "@/lib/contractLinks";
import { formatBrazilianDocumentValue } from "@/lib/masks";

type ContractStatus = "DRAFT" | "SENT" | "SIGNED" | "LOCKED" | "CANCELLED";

type Contract = {
  id: number;
  status: ContractStatus;
  contractType?: string | null;
  accessToken: string;
  contentHtml?: string | null;
  signedAt: string | null;
  signatureName?: string | null;
  signatureEmail?: string | null;
  contractWarnings?: string[];
  client: { id: number; name: string; email?: string | null } | null;
  lead: { id: number; name: string; email?: string | null; source?: string | null; data?: any } | null;
  quote: {
    id: number;
    currency: string;
    totalCents: number;
    notes?: string | null;
    client: { name: string; email?: string | null } | null;
    lead: { name: string; email?: string | null; source?: string | null; data?: any } | null;
    items?: Array<{ name: string; quantity: number; unitPriceCents: number; isSelected?: boolean }>;
  };
  payments: Array<{ id: number; status: string; amountCents: number; currency: string; paidAt: string | null }>;
  gallery: { id: number; accessToken: string } | null;
  signature?: {
    provider: string | null;
    environment?: "production" | "sandbox" | string | null;
    sandbox?: boolean;
    legalValidity?: string | null;
    providerDocumentId: string | null;
    providerSignUrl: string | null;
    status: string;
    message: string | null;
    requestedAt: string | null;
    signedPdfDocumentId: number | null;
    signers?: Record<string, SignatureSignerSummary> | null;
    signerStatuses?: SignatureSignerStatus[] | null;
    requiredSigners?: Record<string, SignatureSignerStatus> | null;
  };
  manualSignature?: {
    status: "STUDIO_SIGNATURE_PENDING" | "STUDIO_SIGNED" | "CLIENT_SIGNED_PENDING_WITNESS" | "WITNESS_SIGNED_PENDING_CLIENT" | "FULLY_SIGNED_PENDING_ADMIN_REVIEW" | "SIGNED_VALIDATED" | "CLIENT_SIGNATURE_PENDING" | "SIGNATURE_UNDER_REVIEW" | "SIGNED" | "SIGNATURE_REJECTED" | string;
    documentId: number | null;
    fileName: string | null;
    uploadedAt: string | null;
    reviewedAt: string | null;
    reviewNote: string | null;
    reviewedBy?: string | null;
    sizeBytes?: number | null;
    studioDocumentId?: number | null;
    studioFileName?: string | null;
    studioUploadedAt?: string | null;
    canUploadStudio?: boolean;
    canUploadFinal?: boolean;
    clientDocumentId?: number | null;
    clientFileName?: string | null;
    clientUploadedAt?: string | null;
    witnessDocumentId?: number | null;
    witnessFileName?: string | null;
    witnessUploadedAt?: string | null;
    finalDocumentId?: number | null;
    finalFileName?: string | null;
    finalUploadedAt?: string | null;
  };
  contractFormStatus?: "not_started" | "sent" | "opened" | "filled" | "waiting_admin_review" | "contract_generated" | "reviewed" | "approved";
  contractFormResponse?: any;
  portalStatus?: {
    appointmentStatus: "MISSING" | "TENTATIVE" | "CONFIRMED";
    appointmentStartAt: string | null;
    signatureStatus: "PENDING" | "SIGNED";
    paymentStatus: "MISSING" | "PENDING" | "PAID" | "NOT_APPLICABLE";
    paymentNotApplicable?: boolean;
    finalStatus: "IN_PROGRESS" | "READY_FOR_WORKFLOW" | "CONFIRMED";
  };
  createdAt: string;
};

type SignatureSignerSummary = {
  label?: string | null;
  qualification?: string | null;
  name?: string | null;
  hasEmail?: boolean;
  hasPhone?: boolean;
  hasCpf?: boolean;
};

type SignatureSignerStatus = {
  role?: string | null;
  label?: string | null;
  qualification?: string | null;
  status?: string | null;
  signedAt?: string | null;
  hasEmail?: boolean;
  hasPhone?: boolean;
  hasCpf?: boolean;
};

type QuoteCandidate = {
  id: number;
  status: "ACCEPTED";
  currency: string;
  totalCents: number;
  createdAt: string;
  lead: { id: number; name: string; email?: string | null; data?: any } | null;
  client: { id: number; name: string; email?: string | null } | null;
  contract: { id: number; accessToken: string } | null;
};

const statusLabel: Record<ContractStatus, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviado",
  SIGNED: "Assinado",
  LOCKED: "Travado",
  CANCELLED: "Cancelado",
};

const statusBadgeClass: Record<ContractStatus, string> = {
  DRAFT: "bg-white/5 text-white/60 border-white/10",
  SENT: "bg-blue-500/10 text-blue-300 border-blue-500/20",
  SIGNED: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  LOCKED: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  CANCELLED: "bg-red-500/10 text-red-300 border-red-500/20",
};

const formatMoney = (cents: number, currency: string) => {
  if (currency === "BRL") return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `${currency} ${(cents / 100).toFixed(2)}`;
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = window.URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
};

const fileNameFromDisposition = (value?: string | null) => {
  const match = value?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  if (!match?.[1]) return "";
  try {
    return decodeURIComponent(match[1].replace(/"/g, ""));
  } catch {
    return match[1].replace(/"/g, "");
  }
};

const getContractFormLink = () => `${window.location.origin}/formulario`;

const contractOriginLabel = (contract: Contract) => {
  const source = contract.quote?.lead?.source || contract.quote?.lead?.data?.source;
  if (source === "formulario_contrato_publico") return "Formulário contratual público";
  if (source === "formulario_1_site") return "Formulário 1";
  return source || "Admin / orçamento";
};

const manualSignatureStatusLabel = (status?: string | null) => {
  if (status === "SIGNED" || status === "SIGNED_VALIDATED") return "Assinatura validada";
  if (status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW" || status === "SIGNATURE_UNDER_REVIEW") return "Aguardando validação";
  if (status === "SIGNATURE_REJECTED") return "Assinatura recusada";
  if (status === "CLIENT_SIGNED_PENDING_WITNESS") return "Cliente assinou; falta testemunha";
  if (status === "WITNESS_SIGNED_PENDING_CLIENT") return "Testemunha assinou; falta cliente/modelo";
  if (status === "STUDIO_SIGNED") return "PDF Mayra pronto";
  if (status === "CLIENT_SIGNATURE_PENDING") return "Cliente/testemunha precisam assinar";
  return "Aguardando Mayra/testemunha";
};

const ContractsManager = () => {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [quoteCandidates, setQuoteCandidates] = useState<QuoteCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ContractStatus | "ALL">("ALL");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const queryParams = useMemo(() => {
    const params: any = {};
    if (q.trim()) params.q = q.trim();
    if (status !== "ALL") params.status = status;
    return params;
  }, [q, status]);

  useEffect(() => {
    const fetchContracts = async () => {
      setIsLoading(true);
      try {
        const [contractsRes, acceptedQuotesRes] = await Promise.all([
          api.get("/contracts", { params: queryParams }),
          api.get("/quotes", { params: { status: "ACCEPTED", q: queryParams.q } }),
        ]);
        const list = (contractsRes.data.contracts ?? []) as Contract[];
        const contractQuoteIds = new Set(list.map((contract) => contract.quote?.id));
        const candidates = ((acceptedQuotesRes.data.quotes ?? []) as QuoteCandidate[]).filter((quote) => !contractQuoteIds.has(quote.id));
        setContracts(list);
        setQuoteCandidates(candidates);
        setSelectedId((current) => (current && list.some((contract) => contract.id === current) ? current : list[0]?.id ?? null));
      } catch (error) {
        console.error("Error fetching contracts:", error);
        toast.error("Erro ao carregar contratos");
        setContracts([]);
        setQuoteCandidates([]);
        setSelectedId(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchContracts();
  }, [queryParams, refreshKey]);

  const selectedContract = contracts.find((contract) => contract.id === selectedId) ?? null;

  const replaceContract = (next: Contract) => {
    setContracts((prev) => prev.map((contract) => (contract.id === next.id ? next : contract)));
  };

  const updateStatus = async (contractId: number, nextStatus: Exclude<ContractStatus, "SIGNED">) => {
    setBusyAction(`status-${contractId}`);
    try {
      const res = await api.patch(`/contracts/${contractId}`, { status: nextStatus });
      replaceContract(res.data.contract);
      toast.success("Status atualizado");
    } catch (error: any) {
      console.error("Error updating contract:", error);
      toast.error(error?.response?.data?.message || "Erro ao atualizar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const createPayment = async (contractId: number) => {
    setBusyAction(`payment-${contractId}`);
    try {
      await api.post(`/payments/for-contract/${contractId}`, {});
      toast.success("Pagamento criado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      console.error("Error creating payment:", error);
      toast.error(error?.response?.data?.message || "Erro ao criar pagamento");
    } finally {
      setBusyAction(null);
    }
  };

  const downloadSignedUpload = async (contractId: number) => {
    setBusyAction(`manual-download-${contractId}`);
    try {
      const res = await api.get(`/contracts/${contractId}/signed-upload`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `contrato-assinado-govbr-${contractId}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar PDF assinado");
    } finally {
      setBusyAction(null);
    }
  };

  const downloadApprovedPdf = async (contractId: number) => {
    setBusyAction(`manual-approved-download-${contractId}`);
    try {
      const res = await api.get(`/contracts/${contractId}/approved-pdf/download`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `contrato-aprovado-${contractId}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar contrato aprovado");
    } finally {
      setBusyAction(null);
    }
  };

  const uploadStudioSignedPdf = async (contractId: number, file: File) => {
    if (file.type && file.type !== "application/pdf") return toast.error("Envie apenas arquivo PDF.");
    setBusyAction(`manual-studio-upload-${contractId}`);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post(`/contracts/${contractId}/manual-signature/studio-upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      replaceContract(res.data.contract);
      window.dispatchEvent(new CustomEvent("mayra-contract-documents-updated", { detail: { contractId } }));
      toast.success("PDF assinado pela Mayra enviado.");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao enviar PDF assinado pela Mayra");
    } finally {
      setBusyAction(null);
    }
  };

  const downloadStudioSignedPdf = async (contractId: number) => {
    setBusyAction(`manual-studio-download-${contractId}`);
    try {
      const res = await api.get(`/contracts/${contractId}/manual-signature/studio-signed/download`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `contrato-assinado-mayra-${contractId}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar PDF assinado pela Mayra");
    } finally {
      setBusyAction(null);
    }
  };

  const approveManualSignature = async (contractId: number) => {
    const note = window.prompt("Observação obrigatória para validar a assinatura:");
    if (!note?.trim()) return toast.error("Informe uma observação para validar.");
    if (!window.confirm("Validar assinatura manual/gov.br? Contratos normais liberam pagamento; Ensaio de Portfólio confirma a data sem pagamento contratual.")) return;
    setBusyAction(`manual-approve-${contractId}`);
    try {
      const res = await api.post(`/contracts/${contractId}/manual-signature/approve`, { note: note.trim() });
      replaceContract(res.data.contract);
      toast.success(res.data.workflow?.confirmed ? "Assinatura validada e data confirmada." : "Assinatura validada.");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao validar assinatura");
    } finally {
      setBusyAction(null);
    }
  };

  const rejectManualSignature = async (contractId: number) => {
    const note = window.prompt("Motivo obrigatório da recusa:");
    if (!note?.trim()) return toast.error("Informe o motivo da recusa.");
    setBusyAction(`manual-reject-${contractId}`);
    try {
      const res = await api.post(`/contracts/${contractId}/manual-signature/reject`, { note: note.trim() });
      replaceContract(res.data.contract);
      toast.success("Assinatura recusada. Cliente poderá reenviar.");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao recusar assinatura");
    } finally {
      setBusyAction(null);
    }
  };

  const duplicateContract = async (contractId: number) => {
    setBusyAction(`duplicate-${contractId}`);
    try {
      const res = await api.post(`/contracts/${contractId}/duplicate`);
      const contract = res.data.contract as Contract;
      setContracts((prev) => [contract, ...prev]);
      setSelectedId(contract.id);
      toast.success("Contrato duplicado como rascunho");
    } catch (error: any) {
      console.error("Error duplicating contract:", error);
      toast.error(error?.response?.data?.message || "Erro ao duplicar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const archiveContract = async (contractId: number) => {
    setBusyAction(`archive-${contractId}`);
    try {
      const res = await api.post(`/contracts/${contractId}/archive`);
      replaceContract(res.data.contract);
      toast.success("Contrato cancelado/arquivado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const restoreContract = async (contractId: number) => {
    setBusyAction(`restore-${contractId}`);
    try {
      const res = await api.post(`/contracts/${contractId}/restore`);
      replaceContract(res.data.contract);
      toast.success("Contrato restaurado");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const deleteContract = async (contractId: number) => {
    setBusyAction(`delete-${contractId}`);
    try {
      await api.delete(`/contracts/${contractId}`, { data: { confirmation: "EXCLUIR" } });
      setContracts((prev) => prev.filter((contract) => contract.id !== contractId));
      setSelectedId(null);
      toast.success("Contrato excluído");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível excluir contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const copyPrivateLink = async (contract: Contract) => {
    const link = getContractPortalUrl(contract.accessToken);
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link privado copiado");
    } catch {
      toast.info(link);
    }
  };

  const copyContractFormLink = async (contract: Contract) => {
    const link = getContractFormLink();
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link público do Formulário 2 copiado");
    } catch {
      toast.info(link);
    }
  };

  const createContractFormLink = async (quoteId: number) => {
    setBusyAction(`form-link-${quoteId}`);
    try {
      await navigator.clipboard.writeText(getContractFormLink());
      toast.success("Link público do Formulário 2 copiado");
    } catch (error: any) {
      console.error("Error creating contract form link:", error);
      toast.error(error?.response?.data?.message || "Erro ao gerar Formulário 2");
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
            <p className="admin-kicker mb-3">Legal Operations</p>
            <h2 className="text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">Contract Engine</h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              Motor operacional para rascunho, envio, assinatura real e bloqueio do contrato sem violar o workflow.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(220px,320px)_180px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar contrato..."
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
            <p className="admin-kicker">Contract Queue</p>
            <Badge className="rounded-full border border-white/10 bg-white/5 text-white/40">{contracts.length + quoteCandidates.length}</Badge>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-white/20" size={28} /></div>
          ) : contracts.length === 0 && quoteCandidates.length === 0 ? (
            <div className="admin-empty py-14">Nenhum contrato encontrado.</div>
          ) : (
            <div className="max-h-[calc(100vh-300px)] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
              {quoteCandidates.map((quote) => {
                const clientName = quote.client?.name || quote.lead?.name || "sem cliente";
                const formResponse = quote.lead?.data?.contractForms?.[String(quote.id)] || quote.lead?.data?.contractFormResponse;
                const formFilled = Boolean(formResponse?.submittedAt);
                return (
                  <div key={`quote-${quote.id}`} className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-black text-white">Quote #{quote.id}</p>
                        <p className="mt-1 truncate text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{clientName}</p>
                      </div>
                      <Badge className="shrink-0 rounded-full border border-emerald-500/20 bg-emerald-500/10 text-[9px] uppercase tracking-[0.12em] text-emerald-300">
                        {formFilled ? "Formulário preenchido" : "Aceito"}
                      </Badge>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs font-black text-white/60">
                      <span>{new Date(quote.createdAt).toLocaleDateString("pt-BR")}</span>
                      <span>{formatMoney(quote.totalCents || 0, quote.currency || "BRL")}</span>
                    </div>
                    <Button
                      onClick={() => createContractFormLink(quote.id)}
                      disabled={busyAction === `form-link-${quote.id}`}
                      className="mt-3 h-9 w-full rounded-xl bg-[#f4c7d7] text-[9px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]"
                    >
                      {busyAction === `form-link-${quote.id}` ? <Loader2 className="mr-2 animate-spin" size={13} /> : <Copy size={13} className="mr-2" />}
                      {formFilled ? "Gerar contrato preenchido" : "Gerar/Copiar Formulário 2"}
                    </Button>
                  </div>
                );
              })}
              {contracts.map((contract) => {
                const active = contract.id === selectedId;
                const clientName = contract.client?.name || contract.quote?.client?.name || contract.lead?.name || contract.quote?.lead?.name || "sem cliente";
                return (
                  <div
                    key={contract.id}
                    className={`rounded-[22px] border transition-all ${
                      active ? "border-[#f4c7d7]/25 bg-[#f4c7d7]/10" : "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.045]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(contract.id)}
                      className="w-full p-4 text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-black text-white">Contract #{contract.id}</p>
                          <p className="mt-1 truncate text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{clientName}</p>
                        </div>
                        <Badge className={`shrink-0 rounded-full border text-[9px] uppercase tracking-[0.12em] ${statusBadgeClass[contract.status]}`}>
                          {statusLabel[contract.status]}
                        </Badge>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs font-black text-white/60">
                        <span>{new Date(contract.createdAt).toLocaleDateString("pt-BR")}</span>
                        <span>{formatMoney(contract.quote?.totalCents || 0, contract.quote?.currency || "BRL")}</span>
                      </div>
                    </button>
                    <div className="border-t border-white/[0.05] px-3 py-2">
                      <ContractPdfActions contractId={contract.id} contractStatus={contract.status} signedAt={contract.signedAt} compact />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        <main className="min-w-0">
          {!selectedContract ? (
            <div className="admin-empty py-20">Selecione um contrato para operar.</div>
          ) : (
            <ContractDetail
              contract={selectedContract}
              busyAction={busyAction}
              onCopyLink={copyPrivateLink}
              onCopyFormLink={copyContractFormLink}
              onCreatePayment={createPayment}
              onDuplicate={duplicateContract}
              onUpdateStatus={updateStatus}
		              onArchive={archiveContract}
		              onRestore={restoreContract}
		              onDelete={deleteContract}
		              onDownloadApprovedPdf={downloadApprovedPdf}
		              onUploadStudioSignedPdf={uploadStudioSignedPdf}
		              onDownloadStudioSignedPdf={downloadStudioSignedPdf}
		              onDownloadSignedUpload={downloadSignedUpload}
	              onApproveManualSignature={approveManualSignature}
	              onRejectManualSignature={rejectManualSignature}
	            />
          )}
        </main>
      </section>
    </motion.div>
  );
};

const ContractDetail = ({
  contract,
  busyAction,
  onCopyLink,
  onCopyFormLink,
  onCreatePayment,
  onDuplicate,
  onUpdateStatus,
  onArchive,
  onRestore,
  onDelete,
  onDownloadApprovedPdf,
  onUploadStudioSignedPdf,
  onDownloadStudioSignedPdf,
  onDownloadSignedUpload,
  onApproveManualSignature,
  onRejectManualSignature,
}: {
  contract: Contract;
  busyAction: string | null;
  onCopyLink: (contract: Contract) => Promise<void>;
  onCopyFormLink: (contract: Contract) => Promise<void>;
  onCreatePayment: (contractId: number) => Promise<void>;
  onDuplicate: (contractId: number) => Promise<void>;
  onUpdateStatus: (contractId: number, status: Exclude<ContractStatus, "SIGNED">) => Promise<void>;
  onArchive: (contractId: number) => Promise<void>;
  onRestore: (contractId: number) => Promise<void>;
  onDelete: (contractId: number) => Promise<void>;
  onDownloadApprovedPdf: (contractId: number) => Promise<void>;
  onUploadStudioSignedPdf: (contractId: number, file: File) => Promise<void>;
  onDownloadStudioSignedPdf: (contractId: number) => Promise<void>;
  onDownloadSignedUpload: (contractId: number) => Promise<void>;
  onApproveManualSignature: (contractId: number) => Promise<void>;
  onRejectManualSignature: (contractId: number) => Promise<void>;
}) => {
	  const paid = (contract.payments ?? []).some((payment) => payment.status === "PAID");
  const isPortfolioSession = contract.contractType === "PORTFOLIO_SESSION_CONTRACT" || contract.contractType === "PORTFOLIO_SESSION" || contract.portalStatus?.paymentNotApplicable || contract.portalStatus?.paymentStatus === "NOT_APPLICABLE";
  const paymentResolved = isPortfolioSession || paid;
  const [formSnapshot, setFormSnapshot] = useState<any | null>(null);
  const [formSnapshotSource, setFormSnapshotSource] = useState<string | null>(null);
  const [formSnapshotLoading, setFormSnapshotLoading] = useState(false);
  const [formPdfLoading, setFormPdfLoading] = useState(false);
  const [studioSignedFile, setStudioSignedFile] = useState<File | null>(null);
	  const clientName = contract.client?.name || contract.quote?.client?.name || contract.lead?.name || contract.quote?.lead?.name || "Cliente não vinculado";
  const publicUrl = getContractPortalUrl(contract.accessToken);
  const canShareWithClient = ["SENT", "SIGNED", "LOCKED"].includes(contract.status) && (contract.contractWarnings?.length ?? 0) === 0;
  const shareHint =
    contract.status === "DRAFT"
      ? "O portal da cliente fica bloqueado até aprovar/enviar o contrato."
      : contract.status === "SENT"
        ? isPortfolioSession ? "Portal liberado para data e assinatura externa. Pagamento contratual não se aplica." : "Portal liberado para data, assinatura externa e pagamento."
        : "Portal disponível para acompanhamento. Nova assinatura fica bloqueada após signedAt.";
	  const formStatusLabel: Record<string, string> = {
    not_started: "Não iniciado",
    sent: "Link criado",
    opened: "Aberto",
    filled: "Preenchido",
    waiting_admin_review: "Aguardando revisão",
    contract_generated: "Contrato gerado",
    reviewed: "Em revisão",
    approved: "Aprovado",
	  };
  const originLabel = contractOriginLabel(contract);
	  useEffect(() => {
    setFormSnapshot(null);
    setFormSnapshotSource(null);
	  }, [contract]);
  const loadFormSnapshot = useCallback(async () => {
    if (!contract.contractFormResponse?.submittedAt) return;
      setFormSnapshotLoading(true);
      try {
        const res = await api.get(`/contracts/${contract.id}/form-response`);
        setFormSnapshot(res.data.response ?? null);
        setFormSnapshotSource(res.data.source ?? null);
      } catch (error: any) {
        toast.error(error?.response?.data?.message || "Erro ao carregar respostas privadas do Formulário 2");
      } finally {
      setFormSnapshotLoading(false);
    }
  }, [contract.id, contract.contractFormResponse?.submittedAt]);
  useEffect(() => {
    loadFormSnapshot();
  }, [loadFormSnapshot]);
  const downloadFormResponseJson = async () => {
    setFormSnapshotLoading(true);
    try {
      const res = await api.get(`/contracts/${contract.id}/form-response/download`, { responseType: "blob" });
      downloadBlob(new Blob([res.data], { type: "application/json" }), `contract-form-response-contract-${contract.id}.json`);
      toast.success("JSON privado baixado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar respostas do formulário");
    } finally {
      setFormSnapshotLoading(false);
    }
  };
  const downloadFormResponsePdf = async () => {
    setFormPdfLoading(true);
    try {
      const res = await api.get(`/contracts/${contract.id}/form-response/pdf`, { responseType: "blob" });
      const fileName = fileNameFromDisposition(res.headers["content-disposition"]) || `formulario-2-respostas-contrato-${contract.id}.pdf`;
      downloadBlob(new Blob([res.data], { type: "application/pdf" }), fileName);
      toast.success("PDF das respostas baixado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao gerar PDF das respostas");
    } finally {
      setFormPdfLoading(false);
    }
  };
  return (
    <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        <section className="admin-panel rounded-[28px] p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <p className="admin-kicker">Selected Contract</p>
              <h3 className="mt-2 text-3xl font-black uppercase italic leading-tight text-white">Contrato #{contract.id}</h3>
              <p className="mt-3 text-sm font-medium text-white/45">{clientName} · Quote #{contract.quote?.id}</p>
              <Badge className="mt-3 rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">
                Origem: {originLabel}
              </Badge>
            </div>
            <div className="text-left lg:text-right">
              <p className="admin-kicker">Valor</p>
              <p className="mt-2 text-3xl font-black text-[#f4c7d7]">
                {formatMoney(contract.quote?.totalCents || 0, contract.quote?.currency || "BRL")}
              </p>
            </div>
          </div>
        </section>

        <section className="admin-panel rounded-[28px] p-6">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="admin-kicker">Respostas do Formulário</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Registro privado do Formulário 2</h3>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Badge className="rounded-full border border-white/10 bg-white/5 text-white/50">
                {formStatusLabel[contract.contractFormStatus || "sent"] || contract.contractFormStatus || "Link gerado"}
              </Badge>
              {formSnapshotSource ? (
                <Badge className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">
                  {formSnapshotSource === "private-document" ? "Arquivo privado" : "Lead.data"}
                </Badge>
              ) : null}
            </div>
          </div>
          {contract.contractFormResponse?.submittedAt ? (
            <>
              <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                <Button onClick={loadFormSnapshot} disabled={formSnapshotLoading} variant="outline" className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                  {formSnapshotLoading ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Eye size={14} className="mr-2" />}
                  Ver respostas
                </Button>
                <Button onClick={downloadFormResponsePdf} disabled={formPdfLoading} variant="outline" className="h-10 rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
                  {formPdfLoading ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
                  {formPdfLoading ? "Gerando PDF..." : "Baixar PDF"}
                </Button>
                <Button onClick={downloadFormResponseJson} disabled={formSnapshotLoading} variant="outline" className="h-10 rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
                  {formSnapshotLoading ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
                  Baixar JSON
                </Button>
              </div>
              {formSnapshot ? (
                <ContractFormSnapshotView snapshot={formSnapshot} />
              ) : (
                <div className="rounded-[24px] border border-white/[0.06] bg-white/[0.025] p-5 text-sm leading-7 text-white/45">
                  Carregando o registro privado das respostas completas...
                </div>
              )}
            </>
          ) : (
            <div className="rounded-[24px] border border-white/[0.06] bg-white/[0.025] p-5 text-sm leading-7 text-white/45">
              O formulário de contrato ainda não foi preenchido. Envie o link público do Formulário 2 para coletar os dados jurídicos antes de aprovar o contrato.
            </div>
          )}
          <div className="mt-4 rounded-[24px] border border-white/[0.06] bg-black/20 p-5">
            <p className="mb-3 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Checklist de campos faltantes</p>
            {(contract.contractWarnings?.length ?? 0) > 0 ? (
              <div className="flex flex-wrap gap-2">
                {contract.contractWarnings?.map((warning) => (
                  <Badge key={warning} className="rounded-full border border-amber-300/15 bg-amber-300/10 text-amber-100">
                    {warning}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm font-semibold text-emerald-200/70">Checklist completo para revisão administrativa.</p>
            )}
          </div>
        </section>

        <section className="admin-panel rounded-[28px] p-6">
          <div className="mb-5 flex items-center gap-3">
            <GitBranch size={16} className="text-[#f4c7d7]" />
            <div>
              <p className="admin-kicker">Signature Flow</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">{isPortfolioSession ? "Formulário → Assinatura → Data confirmada → Galeria" : "Draft → Sent → Signed → Payment Lock"}</h3>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ["Draft", true],
              ["Data", ["TENTATIVE", "CONFIRMED"].includes(contract.portalStatus?.appointmentStatus || "")],
              ["Assinatura", Boolean(contract.signedAt)],
              [isPortfolioSession ? "Pagamento não aplicável" : "Pagamento", paymentResolved],
              ["Agenda", contract.portalStatus?.appointmentStatus === "CONFIRMED"],
            ].map(([label, done]) => (
              <div key={String(label)} className={`rounded-2xl border px-4 py-2 text-[9px] font-black uppercase tracking-[0.16em] ${done ? "border-[#f4c7d7]/30 bg-[#f4c7d7]/10 text-[#f4c7d7]" : "border-white/10 text-white/25"}`}>
                {label}
              </div>
            ))}
          </div>
        </section>

        <section className="admin-panel rounded-[28px] p-5">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="admin-kicker">Premium Preview</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Documento do contrato</h3>
            </div>
            <Badge className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">Contrato oficial</Badge>
          </div>
          <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-white shadow-[0_30px_80px_rgba(0,0,0,0.4)]">
            {contract.contentHtml ? (
              <iframe title={`Contrato ${contract.id}`} srcDoc={contract.contentHtml} className="h-[620px] w-full bg-white" />
            ) : (
              <div className="p-12 text-center text-sm text-black/50">Contrato sem HTML salvo.</div>
            )}
          </div>
        </section>
      </div>

      <aside className="admin-panel h-fit rounded-[28px] p-5 2xl:sticky 2xl:top-6">
        <p className="admin-kicker">Contract Control</p>
        <div className="mt-4 space-y-4">
          <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Status atual</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge className={`rounded-full border ${statusBadgeClass[contract.status]}`}>{statusLabel[contract.status]}</Badge>
              <Badge className={`rounded-full border ${paymentResolved ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300" : "border-white/10 bg-white/5 text-white/40"}`}>
                {isPortfolioSession ? "Pagamento contratual não aplicável" : paid ? "Pagamento pago" : "Pagamento pendente"}
              </Badge>
            </div>
            <p className="mt-3 text-xs font-medium leading-relaxed text-white/45">{shareHint}</p>
          </div>

          <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Portal da cliente</p>
            <div className="mt-3 space-y-2 text-xs font-semibold text-white/55">
              <PortalStatusLine label="Data" value={contract.portalStatus?.appointmentStatus === "CONFIRMED" ? "Confirmada" : contract.portalStatus?.appointmentStatus === "TENTATIVE" ? "Pré-reservada" : "Aguardando escolha"} />
              <PortalStatusLine label="Assinatura" value={contract.signedAt ? "Assinada" : manualSignatureStatusLabel(contract.manualSignature?.status)} />
              <PortalStatusLine label="Pagamento" value={isPortfolioSession ? "Não aplicável" : paid ? "Confirmado" : contract.portalStatus?.paymentStatus === "PENDING" ? "Pendente" : "Aguardando"} />
            </div>
          </div>

          {canShareWithClient ? (
            <Button asChild variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              <a href={publicUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} className="mr-2" />
                Visualizar Link Cliente
              </a>
            </Button>
          ) : null}
          <Button onClick={() => onCopyLink(contract)} disabled={!canShareWithClient} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:opacity-40">
            <Copy size={14} className="mr-2" />
            Copiar Link do Portal
          </Button>
          <ContractPdfActions contractId={contract.id} contractStatus={contract.status} signedAt={contract.signedAt} />
          {!contract.contractFormResponse?.submittedAt ? (
            <div className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-4">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">Link do Formulário 2</p>
              <p className="mt-2 break-all text-[11px] font-semibold leading-5 text-white/45">{getContractFormLink()}</p>
              <Button onClick={() => onCopyFormLink(contract)} variant="outline" className="mt-3 h-11 w-full rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
                <Copy size={14} className="mr-2" />
                Copiar Link Formulário 2
              </Button>
            </div>
          ) : null}
          {contract.status === "DRAFT" ? (
            <Button onClick={() => onUpdateStatus(contract.id, "SENT")} disabled={busyAction === `status-${contract.id}`} className="h-11 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.16em] text-[#170d11] hover:bg-[#ffd9e6]">
              {busyAction === `status-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Send size={14} className="mr-2" />}
              Aprovar / Enviar
            </Button>
          ) : null}
          {(contract.contractWarnings?.length ?? 0) > 0 ? (
            <div className="rounded-[22px] border border-amber-300/10 bg-amber-300/[0.035] p-4">
              <div className="mb-3 flex items-center gap-2 text-amber-200">
                <LockKeyhole size={15} />
                <p className="text-[9px] font-black uppercase tracking-[0.18em]">Revisão pendente</p>
              </div>
              <p className="text-sm leading-relaxed text-amber-100/70">
                Complete antes de liberar: {contract.contractWarnings?.join(", ")}.
              </p>
            </div>
          ) : null}
          <AdminDocumentsPanel
            filters={{ contractId: contract.id }}
            generateActions={[
              {
                label: "Gerar PDF do contrato",
                endpoint: `/documents/contracts/${contract.id}/pdf`,
                disabled: Boolean(contract.signedAt) || contract.status === "SIGNED" || contract.status === "LOCKED" || contract.status === "CANCELLED",
                disabledReason: contract.status === "CANCELLED" ? "Contrato cancelado não gera PDF." : "Contrato assinado não pode ser regenerado. Baixe o PDF assinado.",
              },
            ]}
          />
          <Button onClick={() => onDuplicate(contract.id)} disabled={busyAction === `duplicate-${contract.id}`} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            {busyAction === `duplicate-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <ScrollText size={14} className="mr-2" />}
            Duplicar Rascunho
          </Button>
          {!isPortfolioSession ? (
            <Button onClick={() => onCreatePayment(contract.id)} disabled={busyAction === `payment-${contract.id}`} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              {busyAction === `payment-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <CreditCard size={14} className="mr-2" />}
              Criar Pagamento
            </Button>
          ) : null}
          <AdminRecordActions
            actions={[
              contract.status === "CANCELLED"
                ? {
                    label: "Restaurar",
                    title: "Restaurar contrato?",
                    description: "Só contratos não assinados podem voltar para rascunho.",
                    disabled: Boolean(contract.signedAt) || contract.status === "SIGNED" || contract.status === "LOCKED",
                    disabledReason: "Contrato assinado/travado deve permanecer preservado.",
                    onConfirm: () => onRestore(contract.id),
                  }
                : {
                    label: "Cancelar",
                    title: "Cancelar/arquivar contrato?",
                    description: "O contrato ficará preservado no histórico e o portal tratará como cancelado.",
                    onConfirm: () => onArchive(contract.id),
                  },
              {
                label: "Excluir",
                title: "Excluir contrato permanentemente?",
                description: "Somente contrato DRAFT, sem assinatura, sem pagamento e sem galeria pode ser excluído.",
                confirmText: "EXCLUIR",
                tone: "danger",
                disabled: Boolean(contract.signedAt) || contract.status !== "DRAFT" || (contract.payments?.length ?? 0) > 0 || Boolean(contract.gallery),
                disabledReason: "Contratos assinados, enviados/cancelados, com pagamento ou galeria devem ser mantidos.",
                onConfirm: () => onDelete(contract.id),
              },
            ]}
          />

	          <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
	            <div className="mb-3 flex items-center gap-2 text-[#f4c7d7]">
	              <CheckCircle2 size={15} />
	              <p className="text-[9px] font-black uppercase tracking-[0.18em]">Assinatura manual / gov.br</p>
	            </div>
	            <div className="space-y-2 text-xs font-semibold text-white/55">
	              <PortalStatusLine label="Status" value={contract.signedAt ? "Assinatura validada" : manualSignatureStatusLabel(contract.manualSignature?.status)} />
	              {contract.manualSignature?.studioFileName ? <PortalStatusLine label="PDF Mayra" value={contract.manualSignature.studioFileName} /> : null}
	              {contract.manualSignature?.studioUploadedAt ? <PortalStatusLine label="Mayra enviou em" value={new Date(contract.manualSignature.studioUploadedAt).toLocaleString("pt-BR")} /> : null}
	              {contract.manualSignature?.clientFileName ? <PortalStatusLine label="PDF cliente/modelo" value={contract.manualSignature.clientFileName} /> : null}
	              {contract.manualSignature?.clientUploadedAt ? <PortalStatusLine label="Cliente enviou em" value={new Date(contract.manualSignature.clientUploadedAt).toLocaleString("pt-BR")} /> : null}
	              {contract.manualSignature?.witnessFileName ? <PortalStatusLine label="PDF testemunha" value={contract.manualSignature.witnessFileName} /> : null}
	              {contract.manualSignature?.witnessUploadedAt ? <PortalStatusLine label="Testemunha enviou em" value={new Date(contract.manualSignature.witnessUploadedAt).toLocaleString("pt-BR")} /> : null}
	              {(contract.manualSignature?.finalFileName || contract.manualSignature?.fileName) ? <PortalStatusLine label="PDF final" value={contract.manualSignature.finalFileName || contract.manualSignature.fileName || ""} /> : null}
	              {(contract.manualSignature?.finalUploadedAt || contract.manualSignature?.uploadedAt) ? <PortalStatusLine label="Final enviado em" value={new Date(contract.manualSignature.finalUploadedAt || contract.manualSignature.uploadedAt || "").toLocaleString("pt-BR")} /> : null}
	              {contract.manualSignature?.reviewNote ? <PortalStatusLine label="Observação" value={contract.manualSignature.reviewNote} /> : null}
	            </div>
	            <p className="mt-3 text-xs font-medium leading-relaxed text-white/45">
	              Primeiro a Mayra e sua testemunha assinam o PDF pelo gov.br; depois a cliente e a testemunha dela assinam e enviam o PDF final.
	            </p>
	            <div className="mt-3 grid gap-2 rounded-2xl border border-white/10 bg-black/20 p-3">
	              <Button onClick={() => onDownloadApprovedPdf(contract.id)} disabled={busyAction === `manual-approved-download-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
	                {busyAction === `manual-approved-download-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
	                Baixar contrato em PDF
	              </Button>
	              <Button asChild variant="outline" className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
	                <a href="https://assinador.iti.br/" target="_blank" rel="noreferrer">Abrir gov.br para assinar</a>
	              </Button>
	              {contract.manualSignature?.studioDocumentId ? (
	                <Button onClick={() => onDownloadStudioSignedPdf(contract.id)} disabled={busyAction === `manual-studio-download-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-emerald-300/20 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/15">
	                  Baixar PDF assinado pela Mayra
	                </Button>
	              ) : (
	                <>
	                  <Input type="file" accept="application/pdf,.pdf" onChange={(event) => setStudioSignedFile(event.target.files?.[0] ?? null)} className="h-10 rounded-2xl border-white/10 bg-white/[0.04] text-xs" />
	                  <Button onClick={() => studioSignedFile && onUploadStudioSignedPdf(contract.id, studioSignedFile)} disabled={!studioSignedFile || busyAction === `manual-studio-upload-${contract.id}`} className="h-10 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
	                    {busyAction === `manual-studio-upload-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Upload size={14} className="mr-2" />}
	                    Enviar PDF assinado pela Mayra
	                  </Button>
	                </>
	              )}
	            </div>
	            {(contract.manualSignature?.status === "SIGNATURE_UNDER_REVIEW" || contract.manualSignature?.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW") ? (
	              <div className="mt-3 grid gap-2">
	                <Button onClick={() => onDownloadSignedUpload(contract.id)} disabled={busyAction === `manual-download-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
	                  {busyAction === `manual-download-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
	                  Baixar PDF final
	                </Button>
	                <Button onClick={() => onApproveManualSignature(contract.id)} disabled={busyAction === `manual-approve-${contract.id}`} className="h-10 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
	                  {busyAction === `manual-approve-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <CheckCircle2 size={14} className="mr-2" />}
	                  Validar assinatura
	                </Button>
	                <Button onClick={() => onRejectManualSignature(contract.id)} disabled={busyAction === `manual-reject-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-amber-300/20 bg-amber-300/10 text-amber-100 hover:bg-amber-300/15">
	                  Recusar e pedir reenvio
	                </Button>
	              </div>
	            ) : null}
	            {contract.manualSignature?.status === "CLIENT_SIGNED_PENDING_WITNESS" || contract.manualSignature?.status === "WITNESS_SIGNED_PENDING_CLIENT" ? (
	              <Button onClick={() => onRejectManualSignature(contract.id)} disabled={busyAction === `manual-reject-${contract.id}`} variant="outline" className="mt-3 h-10 w-full rounded-2xl border-amber-300/20 bg-amber-300/10 text-amber-100 hover:bg-amber-300/15">
	                Recusar upload parcial e pedir reenvio
	              </Button>
	            ) : null}
	          </div>

	          <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
            <div className="mb-3 flex items-center gap-2 text-white/45">
              <ShieldCheck size={15} />
              <p className="text-[9px] font-black uppercase tracking-[0.18em]">Testemunhas</p>
            </div>
	            <p className="text-sm leading-relaxed text-white/40">
	              No fluxo gov.br, a cliente assina o PDF fora do sistema e anexa o arquivo assinado. A Mayra valida manualmente antes de liberar pagamento.
	            </p>
	          </div>

          <div className="rounded-[22px] border border-amber-300/10 bg-amber-300/[0.035] p-4">
            <div className="mb-3 flex items-center gap-2 text-amber-200">
              <LockKeyhole size={15} />
              <p className="text-[9px] font-black uppercase tracking-[0.18em]">Regra crítica</p>
            </div>
            <p className="text-sm leading-relaxed text-amber-100/70">
              O portal apenas cria pré-reserva. A agenda só confirma quando existe signedAt real e pagamento PAID, pela regra do workflow.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
};

const formatResponseValue = (value: any, key = ""): string => {
  if (value === true) return "Sim";
  if (value === false) return "Não";
  if (value === null || value === undefined || value === "") return "Não informado";
  if (Array.isArray(value)) return value.length ? value.join("; ") : "Não informado";
  if (typeof value === "object") return "Ver seção relacionada";
  return String(formatBrazilianDocumentValue(key, String(value)));
};

const ContractFormSnapshotView = ({ snapshot }: { snapshot: any }) => {
  const sections: Array<[string, Record<string, any>, Record<string, string>]> = [
    ["Dados pessoais", snapshot.legalData, { cpf: "CPF", rg: "RG", birthDate: "Nascimento", nationality: "Nacionalidade", civilStatus: "Estado civil", profession: "Profissão" }],
    ["Contato", snapshot.client, { name: "Nome", email: "E-mail", whatsapp: "WhatsApp", alternatePhone: "Telefone alternativo", instagram: "Instagram" }],
    ["Endereço", snapshot.address, { cep: "CEP", street: "Rua", number: "Número", complement: "Complemento", neighborhood: "Bairro", city: "Cidade", state: "Estado" }],
    ["Serviço contratado", snapshot.service, { packageId: "ID do pacote", packageName: "Pacote", serviceType: "Tipo", photosIncluded: "Fotos inclusas", totalAmount: "Valor aprovado", reservationAmount: "Reserva/sinal", remainingAmount: "Restante", paymentMethod: "Pagamento combinado", desiredDate: "Data desejada", desiredPeriod: "Período", desiredTime: "Horário", location: "Local", locationAddress: "Endereço do local", peopleCount: "Pessoas", photographedPeople: "Pessoas fotografadas", objective: "Objetivo", observations: "Observações", extraPhotos: "Fotos extras", extraHours: "Horas extras" }],
    ["Pagamento", snapshot.payment, { method: "Forma", totalValue: "Valor total", reservationValue: "Reserva/sinal", reservationDueDate: "Vencimento da reserva", remainingValue: "Restante", remainingDueDate: "Vencimento do restante", conditions: "Condições" }],
    ["Uso de imagem", snapshot.imageUse, { allowsImageUse: "Autoriza uso de imagem", allowsInstagramTag: "Autoriza marcação", instagramForTag: "Instagram para marcação" }],
    ["Menores", snapshot.minors, { hasMinor: "Há menor de idade", minorName: "Nome do menor", minorBirthDate: "Nascimento do menor", minorRg: "RG do menor", responsibleName: "Responsável", responsibleCpf: "CPF do responsável", responsibleRg: "RG do responsável", responsiblePhone: "Telefone do responsável", responsibleEmail: "E-mail do responsável", relationship: "Parentesco", minorImageAuthorization: "Uso de imagem do menor", guardianAttendanceAware: "Acompanhamento do responsável" }],
    ["Testemunha da cliente", snapshot.witnesses?.clientWitness, { name: "Nome", email: "E-mail", cpf: "CPF", whatsapp: "WhatsApp" }],
    ["Testemunha da Mayra", snapshot.witnesses?.mayraWitness, { name: "Nome", email: "E-mail", cpf: "CPF", whatsapp: "WhatsApp" }],
    ["Agenda e entrega", snapshot.acceptances?.agendaAndDelivery, { temporaryReservationAware: "Pré-reserva até assinatura e pagamento", dateReleaseAware: "Data pode ser liberada", selectionGalleryAware: "Seleção em galeria", deliveryDeadlineAware: "Prazo de entrega", onlineDeliveryAware: "Entrega online/link privado" }],
    ["Aceites finais", { ...(snapshot.acceptances?.budget ?? {}), ...(snapshot.acceptances?.final ?? {}) }, { packageAware: "Ciente do pacote", photosAware: "Ciente das fotos inclusas", reserveAware: "Ciente da reserva/sinal", dateConfirmationAware: "Data só confirma após contrato e pagamento", truthfulData: "Dados verdadeiros", contractUse: "Uso dos dados para contrato", dataProcessing: "Tratamento de dados", contractGenerationAware: "Contrato gerado pelo formulário", adminApprovalAware: "Revisão/aprovação da fotógrafa", privacyPolicy: "Política de Privacidade" }],
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-[24px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-4">
        <div className="grid grid-cols-1 gap-3 text-xs font-semibold leading-5 text-white/60 md:grid-cols-3">
          <PortalStatusLine label="Enviado em" value={formatResponseValue(snapshot.submittedAt ? new Date(snapshot.submittedAt).toLocaleString("pt-BR") : null)} />
          <PortalStatusLine label="IP" value={formatResponseValue(snapshot.privacyAndEvidence?.ipAddress)} />
          <PortalStatusLine label="Evidência" value={formatResponseValue(snapshot.privacyAndEvidence?.acceptanceVersion)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {sections.map(([title, data, labels]) => (
          <ResponseBlock key={title} title={title} data={data ?? {}} labels={labels} />
        ))}
      </div>
      <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
        <p className="mb-3 text-[9px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">Textos aceitos</p>
        {snapshot.acceptances?.acceptedTexts?.length ? (
          <ol className="list-decimal space-y-2 pl-5 text-xs leading-6 text-white/65">
            {snapshot.acceptances.acceptedTexts.map((item: string) => <li key={item}>{item}</li>)}
          </ol>
        ) : (
          <p className="text-xs leading-6 text-white/45">Textos dos aceites preservados no contrato e nas flags acima.</p>
        )}
      </div>
      <ResponseBlock title="Observações" data={{ observacoes: snapshot.clientNotes }} labels={{ observacoes: "Observações da cliente" }} />
    </div>
  );
};

const ResponseBlock = ({ title, data, labels = {} }: { title: string; data: Record<string, any>; labels?: Record<string, string> }) => (
  <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
    <p className="mb-3 text-[9px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">{title}</p>
    <div className="space-y-2">
      {Object.entries(data ?? {}).map(([key, value]) => (
        <div key={key} className="flex gap-3 text-xs leading-5">
          <span className="min-w-28 font-black uppercase tracking-[0.12em] text-white/30">{labels[key] ?? key}</span>
          <span className="break-words text-white/65">{formatResponseValue(value, key)}</span>
        </div>
      ))}
    </div>
  </div>
);

const PortalStatusLine = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-white/30">{label}</span>
    <span className="text-right text-white/70">{value}</span>
  </div>
);

export default ContractsManager;
