import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Signature,
  Upload,
  XCircle,
} from "lucide-react";
import api from "@/lib/api";
import { AdminDocumentsPanel } from "@/components/admin/AdminDocumentsPanel";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import ContractPdfActions from "@/components/contracts/ContractPdfActions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getContractPortalUrl } from "@/lib/contractLinks";
import { formatBrazilianDocumentValue } from "@/lib/masks";
import { cn } from "@/lib/utils";

type ContractStatus = "DRAFT" | "SENT" | "SIGNED" | "LOCKED" | "CANCELLED";
type ContractFilter = "ALL" | "DRAFT" | "REVIEW" | "SIGNATURE" | "SIGNATURE_SENT" | "SIGNED" | "PAID" | "CANCELLED";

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
  quote: {
    id: number;
    currency: string;
    totalCents: number;
    notes?: string | null;
    client: { name: string; email?: string | null; phone?: string | null } | null;
    lead: { name: string; email?: string | null; phone?: string | null; source?: string | null; data?: any } | null;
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

type QuoteCandidate = {
  id: number;
  status: "ACCEPTED";
  currency: string;
  totalCents: number;
  createdAt: string;
  lead: { id: number; name: string; email?: string | null; phone?: string | null; data?: any } | null;
  client: { id: number; name: string; email?: string | null; phone?: string | null } | null;
  contract: { id: number; accessToken: string } | null;
};

const statusLabel: Record<ContractStatus, string> = {
  DRAFT: "Rascunho",
  SENT: "Aguardando assinatura",
  SIGNED: "Assinado",
  LOCKED: "Assinado",
  CANCELLED: "Cancelado",
};

const filterLabels: Record<ContractFilter, string> = {
  ALL: "Todos",
  DRAFT: "Rascunho",
  REVIEW: "Aguardando revisão",
  SIGNATURE: "Aguardando assinatura",
  SIGNATURE_SENT: "Assinatura enviada",
  SIGNED: "Assinados",
  PAID: "Pagos",
  CANCELLED: "Cancelados",
};

const statusBadgeClass: Record<ContractStatus, string> = {
  DRAFT: "border-white/10 bg-white/[0.045] text-white/58",
  SENT: "border-sky-300/20 bg-sky-300/10 text-sky-100",
  SIGNED: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
  LOCKED: "border-[#f4c7d7]/30 bg-[#f4c7d7]/10 text-[#f4c7d7]",
  CANCELLED: "border-red-300/20 bg-red-300/10 text-red-100",
};

const formStatusLabel: Record<string, string> = {
  not_started: "Não iniciado",
  sent: "Link enviado",
  opened: "Aberto",
  filled: "Preenchido",
  waiting_admin_review: "Aguardando revisão",
  contract_generated: "Contrato gerado",
  reviewed: "Em revisão",
  approved: "Aprovado",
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

const getClientName = (contract: Contract) => contract.quote?.client?.name || contract.quote?.lead?.name || "Cliente não vinculada";
const getClientEmail = (contract: Contract) => contract.quote?.client?.email || contract.quote?.lead?.email || "";
const getClientPhone = (contract: Contract) => contract.quote?.client?.phone || contract.quote?.lead?.phone || "";
const getPackageName = (contract: Contract) =>
  contract.contractFormResponse?.service?.packageName ||
  contract.quote?.items?.find((item) => item.isSelected)?.name ||
  contract.quote?.items?.[0]?.name ||
  "Pacote a confirmar";

const isPaid = (contract: Contract) => (contract.payments ?? []).some((payment) => payment.status === "PAID");
const isPortfolioSessionContract = (contract: Contract) =>
  contract.contractType === "PORTFOLIO_SESSION_CONTRACT" ||
  contract.contractType === "PORTFOLIO_SESSION" ||
  contract.portalStatus?.paymentNotApplicable ||
  contract.portalStatus?.paymentStatus === "NOT_APPLICABLE";
const isSigned = (contract: Contract) => Boolean(contract.signedAt) || contract.status === "SIGNED" || contract.status === "LOCKED";
const isWaitingReview = (contract: Contract) =>
  contract.status === "DRAFT" &&
  ["filled", "waiting_admin_review", "contract_generated", "reviewed"].includes(contract.contractFormStatus || "");

const signatureStatusLabel = (contract: Contract) => {
  if (isSigned(contract)) return "Assinado";
  if (contract.manualSignature?.status === "SIGNATURE_UNDER_REVIEW" || contract.manualSignature?.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW") return "Validação";
  if (contract.manualSignature?.status === "SIGNATURE_REJECTED") return "Recusado";
  if (contract.manualSignature?.status === "CLIENT_SIGNED_PENDING_WITNESS") return "Testemunha";
  if (contract.manualSignature?.status === "WITNESS_SIGNED_PENDING_CLIENT") return "Cliente";
  if (contract.manualSignature?.status === "STUDIO_SIGNED") return "Cliente/testemunha";
  if (contract.manualSignature?.status === "CLIENT_SIGNATURE_PENDING") return "Cliente";
  if (contract.manualSignature?.status === "STUDIO_SIGNATURE_PENDING") return "Mayra";
  return "Aguardando";
};

const paymentStatusLabel = (contract: Contract) => {
  if (isPortfolioSessionContract(contract)) return "Não aplicável";
  if (isPaid(contract)) return "Pago";
  if (contract.portalStatus?.paymentStatus === "PENDING" || (contract.payments?.length ?? 0) > 0) return "Pendente";
  return "Não criado";
};

const appointmentStatusLabel = (contract: Contract) => {
  if (contract.portalStatus?.appointmentStatus === "CONFIRMED") return "Confirmada";
  if (contract.portalStatus?.appointmentStatus === "TENTATIVE") return "Pré-reserva";
  return "Aguardando";
};

const normalize = (value: any) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const matchesFilter = (contract: Contract, filter: ContractFilter) => {
  if (filter === "ALL") return true;
  if (filter === "DRAFT") return contract.status === "DRAFT";
  if (filter === "REVIEW") return isWaitingReview(contract);
  if (filter === "SIGNATURE") return contract.status === "SENT" && !isSigned(contract) && !["SIGNATURE_UNDER_REVIEW", "FULLY_SIGNED_PENDING_ADMIN_REVIEW"].includes(contract.manualSignature?.status || "");
  if (filter === "SIGNATURE_SENT") return ["SIGNATURE_UNDER_REVIEW", "FULLY_SIGNED_PENDING_ADMIN_REVIEW"].includes(contract.manualSignature?.status || "");
  if (filter === "SIGNED") return isSigned(contract);
  if (filter === "PAID") return isPaid(contract);
  if (filter === "CANCELLED") return contract.status === "CANCELLED";
  return true;
};

const formatResponseValue = (value: any, key = ""): string => {
  if (value === true) return "Sim";
  if (value === false) return "Não";
  if (value === null || value === undefined || value === "") return "Não informado";
  if (Array.isArray(value)) return value.length ? value.join("; ") : "Não informado";
  if (typeof value === "object") return "Ver seção relacionada";
  return String(formatBrazilianDocumentValue(key, String(value)));
};

const ContractsDashboard = ({ view = "dashboard" }: { view?: "dashboard" | "documents" | "settings" }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [quoteCandidates, setQuoteCandidates] = useState<QuoteCandidate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<ContractFilter>("ALL");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Dashboard de Contratos | Mayra Balboni";
  }, []);

  useEffect(() => {
    const fetchContracts = async () => {
      setIsLoading(true);
      try {
        const [contractsRes, acceptedQuotesRes] = await Promise.all([
          api.get("/contracts"),
          api.get("/quotes", { params: { status: "ACCEPTED" } }),
        ]);
        const list = (contractsRes.data.contracts ?? []) as Contract[];
        const contractQuoteIds = new Set(list.map((contract) => contract.quote?.id));
        const candidates = ((acceptedQuotesRes.data.quotes ?? []) as QuoteCandidate[]).filter((quote) => !contractQuoteIds.has(quote.id));
        setContracts(list);
        setQuoteCandidates(candidates);
      } catch (error) {
        console.error("Error fetching contract dashboard:", error);
        toast.error("Erro ao carregar central de contratos");
        setContracts([]);
        setQuoteCandidates([]);
      } finally {
        setIsLoading(false);
      }
    };
    fetchContracts();
  }, [refreshKey]);

  const selectedContract = useMemo(() => {
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return null;
    return contracts.find((contract) => contract.id === numericId) ?? null;
  }, [contracts, id]);

  const filteredContracts = useMemo(() => {
    const needle = normalize(q.trim());
    return contracts.filter((contract) => {
      const haystack = normalize([
        getClientName(contract),
        getClientEmail(contract),
        getClientPhone(contract),
        `orcamento ${contract.quote?.id}`,
        `orçamento ${contract.quote?.id}`,
        `quote ${contract.quote?.id}`,
        getPackageName(contract),
      ].join(" "));
      return matchesFilter(contract, filter) && (!needle || haystack.includes(needle));
    });
  }, [contracts, filter, q]);

  const stats = useMemo(
    () => [
      { label: "Contratos em rascunho", value: contracts.filter((contract) => contract.status === "DRAFT").length, icon: FileText, tone: "text-white" },
      { label: "Aguardando revisão", value: contracts.filter(isWaitingReview).length + quoteCandidates.length, icon: ClipboardCheck, tone: "text-[#f4c7d7]" },
      { label: "Aguardando assinatura", value: contracts.filter((contract) => contract.status === "SENT" && !isSigned(contract) && !["SIGNATURE_UNDER_REVIEW", "FULLY_SIGNED_PENDING_ADMIN_REVIEW"].includes(contract.manualSignature?.status || "")).length, icon: Signature, tone: "text-sky-100" },
      { label: "Aguardando validação", value: contracts.filter((contract) => ["SIGNATURE_UNDER_REVIEW", "FULLY_SIGNED_PENDING_ADMIN_REVIEW"].includes(contract.manualSignature?.status || "")).length, icon: Download, tone: "text-amber-100" },
      { label: "Assinados", value: contracts.filter(isSigned).length, icon: ShieldCheck, tone: "text-emerald-100" },
      { label: "Pagos", value: contracts.filter(isPaid).length, icon: CreditCard, tone: "text-emerald-100" },
      { label: "Cancelados", value: contracts.filter((contract) => contract.status === "CANCELLED").length, icon: XCircle, tone: "text-red-100" },
    ],
    [contracts, quoteCandidates.length]
  );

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
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao criar pagamento");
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
      toast.success("PDF assinado pela Mayra enviado. Cliente liberada para assinatura.");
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
      navigate(`/admin/contracts/${contract.id}`);
      toast.success("Rascunho duplicado");
    } catch (error: any) {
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
      setRefreshKey((key) => key + 1);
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
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const copyPrivateLink = async (contract: Contract) => {
    const link = getContractPortalUrl(contract.accessToken);
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link da cliente copiado");
    } catch {
      toast.info(link);
    }
  };

  const copyContractFormLink = async () => {
    const link = getContractFormLink();
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link do Formulário 2 copiado");
    } catch {
      toast.info(link);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 pb-16">
      <section className="relative overflow-hidden rounded-[26px] border border-white/[0.07] bg-[#090707]/86 p-5 shadow-[0_26px_90px_rgba(0,0,0,.45)] sm:p-7">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/45 to-transparent" />
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="admin-kicker">Central de contratos</p>
            <h1 className="mt-3 text-4xl font-black uppercase italic leading-none tracking-tight text-white md:text-5xl">
              Dashboard de Contratos
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-white/48">
              Revisão, documentos, assinatura, pagamento e confirmação de agenda em uma área própria para contratos.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => setRefreshKey((key) => key + 1)} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              {isLoading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <RefreshCw size={15} className="mr-2" />}
              Atualizar
            </Button>
            <Button onClick={copyContractFormLink} className="h-11 rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
              <Copy size={15} className="mr-2" />
              Link Formulário 2
            </Button>
          </div>
        </div>
      </section>

      {view === "settings" ? (
        <section className="admin-panel rounded-[26px] p-6">
          <p className="admin-kicker">Configurações básicas</p>
          <h2 className="mt-2 text-2xl font-black uppercase italic text-white">Área isolada de contratos</h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-white/45">
            Este painel usa a autenticação administrativa existente e mantém as configurações sensíveis no backend. InfinitePay, webhooks e variáveis de ambiente não foram expostos aqui.
          </p>
        </section>
      ) : null}

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-[22px] border border-white/[0.07] bg-white/[0.032] p-4 shadow-[0_18px_60px_rgba(0,0,0,.22)]">
              <div className="flex items-center justify-between gap-3">
                <Icon className={stat.tone} size={18} />
                <span className="text-3xl font-black tabular-nums text-white">{stat.value}</span>
              </div>
              <p className="mt-4 min-h-10 text-[10px] font-black uppercase leading-5 tracking-[0.16em] text-white/42">{stat.label}</p>
            </div>
          );
        })}
      </section>

      <section className="admin-panel rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="admin-kicker">Lista de contratos</p>
            <h2 className="mt-2 text-2xl font-black uppercase italic text-white">Documentos contratuais</h2>
          </div>
          <div className="grid gap-3 xl:grid-cols-[360px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" size={16} />
              <Input
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="Buscar cliente, e-mail, telefone, orçamento ou pacote"
                className="h-11 rounded-2xl border-white/10 bg-black/20 pl-12 text-white placeholder:text-white/24"
              />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {(Object.keys(filterLabels) as ContractFilter[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={cn(
                    "h-11 shrink-0 rounded-2xl border px-3 text-[10px] font-black uppercase tracking-[0.13em] transition",
                    filter === key
                      ? "border-[#f4c7d7]/35 bg-[#f4c7d7]/12 text-[#f4c7d7]"
                      : "border-white/[0.07] bg-white/[0.025] text-white/45 hover:bg-white/[0.055] hover:text-white"
                  )}
                >
                  {filterLabels[key]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {quoteCandidates.length ? (
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {quoteCandidates.map((quote) => (
              <div key={quote.id} className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.055] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-white">{quote.client?.name || quote.lead?.name || "Cliente sem nome"}</p>
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">Orçamento #{quote.id}</p>
                  </div>
                  <Badge className="rounded-full border border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#f4c7d7]">A revisar</Badge>
                </div>
                <div className="mt-4 flex items-center justify-between text-xs font-bold text-white/55">
                  <span>{new Date(quote.createdAt).toLocaleDateString("pt-BR")}</span>
                  <span>{formatMoney(quote.totalCents || 0, quote.currency || "BRL")}</span>
                </div>
                <Button onClick={copyContractFormLink} className="mt-4 h-10 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.13em] text-[#170d11] hover:bg-[#ffd9e6]">
                  <Copy size={14} className="mr-2" />
                  Copiar Formulário 2
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="mt-5 overflow-hidden rounded-[22px] border border-white/[0.06]">
          <div className="hidden grid-cols-[1.2fr_1fr_130px_130px_130px_130px_170px] gap-4 border-b border-white/[0.06] bg-white/[0.025] px-4 py-3 text-[9px] font-black uppercase tracking-[0.16em] text-white/30 xl:grid">
            <span>Cliente</span>
            <span>Pacote</span>
            <span>Status</span>
            <span>Assinatura</span>
            <span>Pagamento</span>
            <span>Agenda</span>
            <span className="text-right">Ações</span>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-14">
              <Loader2 className="animate-spin text-white/30" size={28} />
            </div>
          ) : filteredContracts.length === 0 ? (
            <div className="admin-empty m-4">Nenhum contrato encontrado para os filtros atuais.</div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filteredContracts.map((contract) => (
                <ContractRow
                  key={contract.id}
                  contract={contract}
                  active={selectedContract?.id === contract.id}
                  onCopyLink={copyPrivateLink}
                  onApprove={() => updateStatus(contract.id, "SENT")}
                  busy={busyAction === `status-${contract.id}`}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {selectedContract ? (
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
          onDownloadApprovedPdf={downloadApprovedPdf}
          onUploadStudioSignedPdf={uploadStudioSignedPdf}
          onDownloadStudioSignedPdf={downloadStudioSignedPdf}
          onDownloadSignedUpload={downloadSignedUpload}
          onApproveManualSignature={approveManualSignature}
          onRejectManualSignature={rejectManualSignature}
        />
      ) : id ? (
        <div className="admin-empty">Contrato não encontrado ou ainda carregando.</div>
      ) : null}
    </motion.div>
  );
};

const ContractRow = ({
  contract,
  active,
  busy,
  onCopyLink,
  onApprove,
}: {
  contract: Contract;
  active: boolean;
  busy: boolean;
  onCopyLink: (contract: Contract) => Promise<void>;
  onApprove: () => Promise<void>;
}) => (
  <div className={cn("grid gap-4 p-4 transition xl:grid-cols-[1.2fr_1fr_130px_130px_130px_130px_170px] xl:items-center", active ? "bg-[#f4c7d7]/[0.055]" : "bg-black/10 hover:bg-white/[0.025]")}>
    <div className="min-w-0">
      <Link to={`/admin/contracts/${contract.id}`} className="text-base font-black text-white transition hover:text-[#f4c7d7]">
        {getClientName(contract)}
      </Link>
      <p className="mt-1 truncate text-xs font-semibold text-white/42">
        {getClientEmail(contract) || "sem e-mail"} · Orçamento #{contract.quote?.id} · {new Date(contract.createdAt).toLocaleDateString("pt-BR")}
      </p>
    </div>
    <p className="min-w-0 truncate text-sm font-semibold text-white/66">{getPackageName(contract)}</p>
    <Badge className={cn("w-fit rounded-full border text-[9px] uppercase tracking-[0.12em]", statusBadgeClass[contract.status])}>
      {isWaitingReview(contract) ? "A revisar" : statusLabel[contract.status]}
    </Badge>
    <StatusPill label={signatureStatusLabel(contract)} done={isSigned(contract)} />
    <StatusPill label={paymentStatusLabel(contract)} done={isPortfolioSessionContract(contract) || isPaid(contract)} />
    <StatusPill label={appointmentStatusLabel(contract)} done={contract.portalStatus?.appointmentStatus === "CONFIRMED"} />
    <div className="flex flex-wrap justify-start gap-2 xl:justify-end">
      <Button asChild variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white" title="Ver contrato">
        <Link to={`/admin/contracts/${contract.id}`}>
          <Eye size={15} />
        </Link>
      </Button>
      {contract.status === "DRAFT" ? (
        <Button onClick={onApprove} disabled={busy} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-[#f4c7d7] hover:bg-[#f4c7d7]/10" title="Aprovar contrato">
          {busy ? <Loader2 className="animate-spin" size={15} /> : <CheckCircle2 size={15} />}
        </Button>
      ) : null}
      <Button onClick={() => onCopyLink(contract)} disabled={contract.status === "DRAFT" || contract.status === "CANCELLED"} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white disabled:opacity-35" title="Copiar link da cliente">
        <Copy size={15} />
      </Button>
      <ContractPdfActions contractId={contract.id} contractStatus={contract.status} signedAt={contract.signedAt} compact />
    </div>
  </div>
);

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
  onCopyFormLink: () => Promise<void>;
  onCreatePayment: (contractId: number) => Promise<void>;
  onDuplicate: (contractId: number) => Promise<void>;
  onUpdateStatus: (contractId: number, status: Exclude<ContractStatus, "SIGNED">) => Promise<void>;
  onArchive: (contractId: number) => Promise<void>;
  onRestore: (contractId: number) => Promise<void>;
  onDownloadApprovedPdf: (contractId: number) => Promise<void>;
  onUploadStudioSignedPdf: (contractId: number, file: File) => Promise<void>;
  onDownloadStudioSignedPdf: (contractId: number) => Promise<void>;
  onDownloadSignedUpload: (contractId: number) => Promise<void>;
  onApproveManualSignature: (contractId: number) => Promise<void>;
  onRejectManualSignature: (contractId: number) => Promise<void>;
}) => {
  const [formSnapshot, setFormSnapshot] = useState<any | null>(null);
  const [formSnapshotLoading, setFormSnapshotLoading] = useState(false);
  const [formPdfLoading, setFormPdfLoading] = useState(false);
  const paid = isPaid(contract);
  const isPortfolioSession = isPortfolioSessionContract(contract);
  const paymentResolved = isPortfolioSession || paid;
  const publicUrl = getContractPortalUrl(contract.accessToken);
  const canShareWithClient = ["SENT", "SIGNED", "LOCKED"].includes(contract.status) && (contract.contractWarnings?.length ?? 0) === 0;

  useEffect(() => {
    setFormSnapshot(null);
  }, [contract]);

  const loadFormSnapshot = useCallback(async () => {
    if (!contract.contractFormResponse?.submittedAt) return;
    setFormSnapshotLoading(true);
    try {
      const res = await api.get(`/contracts/${contract.id}/form-response`);
      setFormSnapshot(res.data.response ?? null);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao carregar respostas do Formulário 2");
    } finally {
      setFormSnapshotLoading(false);
    }
  }, [contract.contractFormResponse?.submittedAt, contract.id]);

  useEffect(() => {
    loadFormSnapshot();
  }, [loadFormSnapshot]);

  const downloadFormResponseJson = async () => {
    setFormSnapshotLoading(true);
    try {
      const res = await api.get(`/contracts/${contract.id}/form-response/download`, { responseType: "blob" });
      downloadBlob(new Blob([res.data], { type: "application/json" }), `contract-form-response-contract-${contract.id}.json`);
      toast.success("Respostas baixadas");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar respostas");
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
    <section className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_390px]">
      <div className="min-w-0 space-y-5">
        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <p className="admin-kicker">Detalhe do contrato</p>
              <h2 className="mt-2 text-3xl font-black uppercase italic leading-tight text-white">Contrato #{contract.id}</h2>
              <p className="mt-3 text-sm font-semibold text-white/45">{getClientName(contract)} · Orçamento #{contract.quote?.id}</p>
            </div>
            <div className="text-left lg:text-right">
              <p className="admin-kicker">Valor</p>
              <p className="mt-2 text-3xl font-black text-[#f4c7d7]">
                {formatMoney(contract.quote?.totalCents || 0, contract.quote?.currency || "BRL")}
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <InfoBox label="Cliente" value={getClientName(contract)} sub={getClientEmail(contract) || getClientPhone(contract) || "Contato não informado"} />
            <InfoBox label="Pacote" value={getPackageName(contract)} sub={contract.quote?.notes || "Dados do orçamento vinculado"} />
            <InfoBox label="Pagamento" value={paymentStatusLabel(contract)} sub={isPortfolioSession ? "Pagamento contratual não se aplica" : contract.contractFormResponse?.payment?.method || contract.contractFormResponse?.service?.paymentMethod || "Forma a confirmar"} />
            <InfoBox label="Agenda" value={appointmentStatusLabel(contract)} sub={contract.portalStatus?.appointmentStartAt ? new Date(contract.portalStatus.appointmentStartAt).toLocaleString("pt-BR") : "Data ainda não confirmada"} />
          </div>
        </div>

        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <CalendarCheck size={17} className="text-[#f4c7d7]" />
            <div>
              <p className="admin-kicker">Fluxo visual</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Recebimento até data confirmada</h3>
            </div>
          </div>
          <ContractStepper contract={contract} paid={paymentResolved} />
        </div>

        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="admin-kicker">Formulário 2</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Respostas e aceites da cliente</h3>
            </div>
            <Badge className="w-fit rounded-full border border-white/10 bg-white/5 text-white/50">
              {formStatusLabel[contract.contractFormStatus || "sent"] || contract.contractFormStatus || "Link criado"}
            </Badge>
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
              {formSnapshot ? <ContractFormSnapshotView snapshot={formSnapshot} /> : <div className="admin-empty">Carregando respostas privadas.</div>}
            </>
          ) : (
            <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-5 text-sm leading-7 text-white/45">
              O Formulário 2 ainda não foi preenchido. Use o link público para coletar dados jurídicos, testemunhas e aceites antes de aprovar o contrato.
            </div>
          )}
        </div>

        <div className="admin-panel rounded-[26px] p-5">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="admin-kicker">Contrato</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Visualização do documento</h3>
            </div>
            <Badge className="rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">PDF/HTML oficial</Badge>
          </div>
          <div className="overflow-hidden rounded-[22px] border border-white/[0.08] bg-white shadow-[0_30px_80px_rgba(0,0,0,0.38)]">
            {contract.contentHtml ? (
              <iframe title={`Contrato ${contract.id}`} srcDoc={contract.contentHtml} className="h-[640px] w-full bg-white" />
            ) : (
              <div className="p-12 text-center text-sm text-black/50">Contrato sem HTML salvo.</div>
            )}
          </div>
        </div>
      </div>

      <aside className="admin-panel h-fit rounded-[26px] p-5 2xl:sticky 2xl:top-24">
        <p className="admin-kicker">Ações rápidas</p>
        <div className="mt-4 space-y-3">
          <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
            <div className="flex flex-wrap gap-2">
              <Badge className={cn("rounded-full border", statusBadgeClass[contract.status])}>{isWaitingReview(contract) ? "Aguardando revisão" : statusLabel[contract.status]}</Badge>
              <Badge className={cn("rounded-full border", paymentResolved ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-white/10 bg-white/5 text-white/40")}>
                {paymentStatusLabel(contract)}
              </Badge>
            </div>
            <p className="mt-3 text-xs font-medium leading-6 text-white/45">
              {isPortfolioSession
                ? "Ensaio de Portfólio usa assinatura e agenda sem pagamento contratual. Extras ficam na galeria."
                : "O dashboard de contratos só mostra operações contratuais, documentos, assinatura, pagamento e agenda vinculada a este contrato."}
            </p>
          </div>

          <Button asChild variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <a href={publicUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={14} className="mr-2" />
              Ver contrato da cliente
            </a>
          </Button>
          <Button onClick={() => onCopyLink(contract)} disabled={!canShareWithClient} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:opacity-40">
            <Copy size={14} className="mr-2" />
            Copiar link do cliente
          </Button>
          <Button onClick={onCopyFormLink} variant="outline" className="h-11 w-full rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
            <Copy size={14} className="mr-2" />
            Link Formulário 2
          </Button>
          <ContractPdfActions contractId={contract.id} contractStatus={contract.status} signedAt={contract.signedAt} />
          {contract.status === "DRAFT" ? (
            <Button onClick={() => onUpdateStatus(contract.id, "SENT")} disabled={busyAction === `status-${contract.id}`} className="h-11 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
              {busyAction === `status-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <CheckCircle2 size={14} className="mr-2" />}
              Aprovar contrato
            </Button>
          ) : null}

          <AdminDocumentsPanel
            title="Documentos/PDFs"
            description="PDFs do contrato, respostas do Formulário 2 e arquivos oficiais vinculados."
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
            {busyAction === `duplicate-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <FileText size={14} className="mr-2" />}
            Editar rascunho
          </Button>
          {!isPortfolioSession ? (
            <Button onClick={() => onCreatePayment(contract.id)} disabled={busyAction === `payment-${contract.id}`} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              {busyAction === `payment-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <CreditCard size={14} className="mr-2" />}
              Criar pagamento
            </Button>
          ) : null}

          <ManualSignaturePanel
            contract={contract}
            busyAction={busyAction}
            onDownloadApprovedPdf={onDownloadApprovedPdf}
            onUploadStudioSignedPdf={onUploadStudioSignedPdf}
            onDownloadStudioSignedPdf={onDownloadStudioSignedPdf}
            onDownloadSignedUpload={onDownloadSignedUpload}
            onApproveManualSignature={onApproveManualSignature}
            onRejectManualSignature={onRejectManualSignature}
          />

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
                    label: "Marcar como cancelado",
                    title: "Cancelar/arquivar contrato?",
                    description: "O contrato ficará preservado no histórico e o portal tratará como cancelado.",
                    onConfirm: () => onArchive(contract.id),
                  },
            ]}
          />
        </div>
      </aside>
    </section>
  );
};

const ContractStepper = ({ contract, paid }: { contract: Contract; paid: boolean }) => {
  const isPortfolioSession = isPortfolioSessionContract(contract);
  const steps = [
    { label: "Formulário recebido", done: Boolean(contract.contractFormResponse?.submittedAt) },
    { label: "Contrato em revisão", done: contract.status !== "DRAFT" || isWaitingReview(contract) },
    { label: "Contrato aprovado", done: contract.status !== "DRAFT" && contract.status !== "CANCELLED" },
    { label: "Assinatura", done: isSigned(contract) },
    { label: isPortfolioSession ? "Pagamento não aplicável" : "Pagamento", done: paid },
    { label: "Data confirmada", done: contract.portalStatus?.appointmentStatus === "CONFIRMED" },
  ];

  return (
    <div className="grid gap-2 md:grid-cols-3 2xl:grid-cols-6">
      {steps.map((step, index) => (
        <div key={step.label} className={cn("relative rounded-[20px] border p-4", step.done ? "border-[#f4c7d7]/30 bg-[#f4c7d7]/10" : "border-white/[0.07] bg-white/[0.025]")}>
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border text-[10px] font-black", step.done ? "border-[#f4c7d7]/40 bg-[#f4c7d7]/15 text-[#f4c7d7]" : "border-white/10 text-white/35")}>
            {index + 1}
          </span>
          <p className={cn("mt-4 text-[10px] font-black uppercase leading-5 tracking-[0.15em]", step.done ? "text-white/78" : "text-white/35")}>{step.label}</p>
        </div>
      ))}
    </div>
  );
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

const ManualSignaturePanel = ({
  contract,
  busyAction,
  onDownloadApprovedPdf,
  onUploadStudioSignedPdf,
  onDownloadStudioSignedPdf,
  onDownloadSignedUpload,
  onApproveManualSignature,
  onRejectManualSignature,
}: {
  contract: Contract;
  busyAction: string | null;
  onDownloadApprovedPdf: (contractId: number) => Promise<void>;
  onUploadStudioSignedPdf: (contractId: number, file: File) => Promise<void>;
  onDownloadStudioSignedPdf: (contractId: number) => Promise<void>;
  onDownloadSignedUpload: (contractId: number) => Promise<void>;
  onApproveManualSignature: (contractId: number) => Promise<void>;
  onRejectManualSignature: (contractId: number) => Promise<void>;
}) => {
  const [studioFile, setStudioFile] = useState<File | null>(null);
  const hasStudio = Boolean(contract.manualSignature?.studioDocumentId);
  const hasFinalPending = contract.manualSignature?.status === "SIGNATURE_UNDER_REVIEW" || contract.manualSignature?.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW";
  const hasPartialPending = contract.manualSignature?.status === "CLIENT_SIGNED_PENDING_WITNESS" || contract.manualSignature?.status === "WITNESS_SIGNED_PENDING_CLIENT";
  return (
    <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
      <div className="mb-3 flex items-center gap-2 text-[#f4c7d7]">
        <Signature size={15} />
        <p className="text-[9px] font-black uppercase tracking-[0.18em]">Assinatura manual / gov.br</p>
      </div>
      <div className="space-y-2 text-xs font-semibold text-white/55">
        <StatusLine label="Status" value={contract.signedAt ? "Assinatura validada" : manualSignatureStatusLabel(contract.manualSignature?.status)} />
        {contract.manualSignature?.studioFileName ? <StatusLine label="PDF Mayra" value={contract.manualSignature.studioFileName} /> : null}
        {contract.manualSignature?.studioUploadedAt ? <StatusLine label="Mayra enviou em" value={new Date(contract.manualSignature.studioUploadedAt).toLocaleString("pt-BR")} /> : null}
        {contract.manualSignature?.clientFileName ? <StatusLine label="PDF cliente/modelo" value={contract.manualSignature.clientFileName} /> : null}
        {contract.manualSignature?.clientUploadedAt ? <StatusLine label="Cliente enviou em" value={new Date(contract.manualSignature.clientUploadedAt).toLocaleString("pt-BR")} /> : null}
        {contract.manualSignature?.witnessFileName ? <StatusLine label="PDF testemunha" value={contract.manualSignature.witnessFileName} /> : null}
        {contract.manualSignature?.witnessUploadedAt ? <StatusLine label="Testemunha enviou em" value={new Date(contract.manualSignature.witnessUploadedAt).toLocaleString("pt-BR")} /> : null}
        {(contract.manualSignature?.finalFileName || contract.manualSignature?.fileName) ? <StatusLine label="PDF final" value={contract.manualSignature.finalFileName || contract.manualSignature.fileName || ""} /> : null}
        {(contract.manualSignature?.finalUploadedAt || contract.manualSignature?.uploadedAt) ? <StatusLine label="Final enviado em" value={new Date(contract.manualSignature.finalUploadedAt || contract.manualSignature.uploadedAt || "").toLocaleString("pt-BR")} /> : null}
        {contract.manualSignature?.reviewNote ? <StatusLine label="Observação" value={contract.manualSignature.reviewNote} /> : null}
      </div>

      <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4">
        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">Assinatura da Mayra</p>
        <p className="mt-2 text-xs leading-relaxed text-white/45">
          Baixe o contrato aprovado, assine pelo gov.br, peça para sua testemunha assinar e envie aqui o PDF já assinado por vocês duas.
        </p>
        <div className="mt-3 grid gap-2">
          <Button onClick={() => onDownloadApprovedPdf(contract.id)} disabled={busyAction === `manual-approved-download-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            {busyAction === `manual-approved-download-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
            Baixar contrato em PDF
          </Button>
          <Button asChild variant="outline" className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <a href="https://assinador.iti.br/" target="_blank" rel="noreferrer">Abrir gov.br para assinar</a>
          </Button>
          {hasStudio ? (
            <Button onClick={() => onDownloadStudioSignedPdf(contract.id)} disabled={busyAction === `manual-studio-download-${contract.id}`} variant="outline" className="h-10 w-full rounded-2xl border-emerald-300/20 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/15">
              Baixar PDF assinado pela Mayra
            </Button>
          ) : (
            <>
              <Input type="file" accept="application/pdf,.pdf" onChange={(event) => setStudioFile(event.target.files?.[0] ?? null)} className="h-10 rounded-2xl border-white/10 bg-white/[0.04] text-xs" />
              <Button onClick={() => studioFile && onUploadStudioSignedPdf(contract.id, studioFile)} disabled={!studioFile || busyAction === `manual-studio-upload-${contract.id}`} className="h-10 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
                {busyAction === `manual-studio-upload-${contract.id}` ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Upload size={14} className="mr-2" />}
                Enviar PDF assinado pela Mayra
              </Button>
            </>
          )}
        </div>
      </div>

      {hasFinalPending ? (
        <div className="mt-4 grid gap-2">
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
      {!hasFinalPending && hasPartialPending ? (
        <Button onClick={() => onRejectManualSignature(contract.id)} disabled={busyAction === `manual-reject-${contract.id}`} variant="outline" className="mt-4 h-10 w-full rounded-2xl border-amber-300/20 bg-amber-300/10 text-amber-100 hover:bg-amber-300/15">
          Recusar upload parcial e pedir reenvio
        </Button>
      ) : null}
    </div>
  );
};

const ContractFormSnapshotView = ({ snapshot }: { snapshot: any }) => {
  const sections: Array<[string, Record<string, any>, Record<string, string>]> = [
    ["Dados da cliente", { ...(snapshot.client ?? {}), ...(snapshot.legalData ?? {}), ...(snapshot.address ?? {}) }, { name: "Nome", email: "E-mail", whatsapp: "WhatsApp", cpf: "CPF", rg: "RG", birthDate: "Nascimento", street: "Rua", number: "Número", city: "Cidade", state: "Estado" }],
    ["Pacote e valores", snapshot.service ?? {}, { packageName: "Pacote", serviceType: "Tipo", totalAmount: "Valor aprovado", reservationAmount: "Reserva", remainingAmount: "Restante", desiredDate: "Data desejada", location: "Local", observations: "Observações" }],
    ["Pagamento", snapshot.payment ?? {}, { method: "Forma", totalValue: "Valor total", reservationValue: "Reserva", remainingValue: "Restante", conditions: "Condições" }],
    ["Aceites", { ...(snapshot.acceptances?.budget ?? {}), ...(snapshot.acceptances?.agendaAndDelivery ?? {}), ...(snapshot.acceptances?.final ?? {}) }, { packageAware: "Ciente do pacote", photosAware: "Ciente das fotos inclusas", reserveAware: "Ciente da reserva", dateConfirmationAware: "Data só confirma após assinatura/pagamento", truthfulData: "Dados verdadeiros", contractUse: "Uso para contrato", privacyPolicy: "Política de Privacidade" }],
    ["Testemunha da cliente", snapshot.witnesses?.clientWitness ?? snapshot.witnessData ?? {}, { name: "Nome", fullName: "Nome", email: "E-mail", cpf: "CPF", whatsapp: "WhatsApp", phone: "WhatsApp" }],
    ["Testemunha da Mayra", snapshot.witnesses?.mayraWitness ?? {}, { name: "Nome", email: "E-mail", cpf: "CPF", whatsapp: "WhatsApp" }],
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-[22px] border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.06] p-4">
        <div className="grid gap-3 text-xs font-semibold leading-5 text-white/60 md:grid-cols-3">
          <StatusLine label="Enviado em" value={formatResponseValue(snapshot.submittedAt ? new Date(snapshot.submittedAt).toLocaleString("pt-BR") : null)} />
          <StatusLine label="IP" value={formatResponseValue(snapshot.privacyAndEvidence?.ipAddress)} />
          <StatusLine label="Evidência" value={formatResponseValue(snapshot.privacyAndEvidence?.acceptanceVersion)} />
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {sections.map(([title, data, labels]) => (
          <ResponseBlock key={title} title={title} data={data ?? {}} labels={labels} />
        ))}
      </div>
      <ResponseBlock title="Observações" data={{ observacoes: snapshot.clientNotes }} labels={{ observacoes: "Observações da cliente" }} />
    </div>
  );
};

const ResponseBlock = ({ title, data, labels = {} }: { title: string; data: Record<string, any>; labels?: Record<string, string> }) => (
  <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
    <p className="mb-3 text-[9px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">{title}</p>
    <div className="space-y-2">
      {Object.entries(data ?? {}).length ? (
        Object.entries(data ?? {}).map(([key, value]) => (
          <div key={key} className="grid gap-1 text-xs leading-5 sm:grid-cols-[150px_minmax(0,1fr)]">
            <span className="font-black uppercase tracking-[0.12em] text-white/30">{labels[key] ?? key}</span>
            <span className="break-words text-white/65">{formatResponseValue(value, key)}</span>
          </div>
        ))
      ) : (
        <p className="text-xs leading-6 text-white/35">Não informado.</p>
      )}
    </div>
  </div>
);

const InfoBox = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="rounded-[20px] border border-white/[0.06] bg-white/[0.025] p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.16em] text-white/28">{label}</p>
    <p className="mt-2 line-clamp-2 text-sm font-black text-white">{value}</p>
    <p className="mt-2 line-clamp-2 text-xs font-semibold leading-5 text-white/42">{sub}</p>
  </div>
);

const StatusPill = ({ label, done }: { label: string; done: boolean }) => (
  <Badge className={cn("w-fit rounded-full border text-[9px] uppercase tracking-[0.12em]", done ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-white/10 bg-white/5 text-white/42")}>
    {label}
  </Badge>
);

const StatusLine = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-white/30">{label}</span>
    <span className="text-right text-white/70">{value}</span>
  </div>
);

export default ContractsDashboard;
