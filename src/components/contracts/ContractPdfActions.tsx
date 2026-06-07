import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileDown, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";

type DocumentRecord = {
  id: number;
  kind: string;
  status: string;
  title: string;
  fileName: string;
  mimeType: string;
  createdAt: string;
  downloadable: boolean;
};

type Props = {
  contractId: number;
  contractStatus: string;
  signedAt?: string | null;
  compact?: boolean;
  className?: string;
  onGenerated?: () => void;
};

const contractPdfPriority = [
  "CONTRACT_SIGNED_PDF",
  "CONTRACT_CLIENT_SIGNED_PARTIAL_PDF",
  "CONTRACT_WITNESS_SIGNED_PARTIAL_PDF",
  "CONTRACT_SIGNED_UPLOAD_PENDING",
  "CONTRACT_STUDIO_SIGNED_PDF",
  "CONTRACT_MAYRA_SIGNED_PDF",
  "PORTFOLIO_CONTRACT_APPROVED_PDF",
  "CONTRACT_APPROVED_PDF",
  "PORTFOLIO_CONTRACT_REVIEW_PDF",
  "CONTRACT_REVIEW_PDF",
];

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

const documentLabel = (document?: DocumentRecord | null) => {
  if (!document) return "PDF do contrato";
  if (document.kind === "CONTRACT_SIGNED_PDF") return "Contrato assinado";
  if (document.kind === "CONTRACT_CLIENT_SIGNED_PARTIAL_PDF") return "Contrato assinado pela cliente/modelo";
  if (document.kind === "CONTRACT_WITNESS_SIGNED_PARTIAL_PDF") return "Contrato assinado pela testemunha";
  if (document.kind === "CONTRACT_SIGNED_UPLOAD_PENDING") return "Contrato assinado aguardando validação";
  if (document.kind === "CONTRACT_STUDIO_SIGNED_PDF" || document.kind === "CONTRACT_MAYRA_SIGNED_PDF") return "Contrato assinado pela Mayra";
  if (document.kind === "CONTRACT_REVIEW_PDF") return "Contrato para revisão";
  return "Contrato aprovado para assinatura";
};

const ContractPdfActions = ({ contractId, contractStatus, signedAt, compact = false, className = "", onGenerated }: Props) => {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<"generate" | "download" | null>(null);
  const isSigned = Boolean(signedAt) || ["SIGNED", "LOCKED"].includes(contractStatus);
  const canGenerate = !isSigned && contractStatus !== "CANCELLED";

  const latestPdf = useMemo(() => {
    const localDocs = documents.filter((document) => contractPdfPriority.includes(document.kind) && document.downloadable);
    for (const kind of contractPdfPriority) {
      const document = localDocs.find((item) => item.kind === kind);
      if (document) return document;
    }
    return null;
  }, [documents]);
  const hasStudioSignedPdf = documents.some((document) => ["CONTRACT_STUDIO_SIGNED_PDF", "CONTRACT_MAYRA_SIGNED_PDF"].includes(document.kind) && document.downloadable);

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/documents", { params: { contractId } });
      setDocuments(res.data.documents ?? []);
    } catch (error) {
      console.error("Error loading contract PDFs:", error);
    } finally {
      setIsLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    const onDocumentsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ contractId?: number }>).detail;
      if (!detail?.contractId || Number(detail.contractId) === Number(contractId)) void loadDocuments();
    };
    window.addEventListener("mayra-contract-documents-updated", onDocumentsUpdated);
    return () => window.removeEventListener("mayra-contract-documents-updated", onDocumentsUpdated);
  }, [contractId, loadDocuments]);

  const generatePdf = async () => {
    if (!canGenerate) {
      toast.info(isSigned ? "Contrato assinado não pode ser regenerado." : "Contrato cancelado não gera PDF.");
      return;
    }
    if (hasStudioSignedPdf && !window.confirm("Este contrato já possui PDF assinado pela Mayra. Regenerar cria uma nova versão aprovada/revisão, mas não substitui o PDF assinado no portal da cliente. Continuar?")) return;
    setBusyAction("generate");
    try {
      const res = await api.post(`/documents/contracts/${contractId}/pdf`, {});
      setDocuments((current) => [res.data.document, ...current.filter((document) => document.id !== res.data.document?.id)]);
      toast.success("PDF do contrato gerado");
      onGenerated?.();
      await loadDocuments();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao gerar PDF do contrato");
    } finally {
      setBusyAction(null);
    }
  };

  const downloadPdf = async () => {
    const document = latestPdf;
    if (!document) {
      toast.info("Gere o PDF do contrato antes de baixar.");
      return;
    }
    setBusyAction("download");
    try {
      const res = await api.get(`/documents/${document.id}/download`, { responseType: "blob" });
      downloadBlob(new Blob([res.data], { type: document.mimeType || "application/pdf" }), document.fileName);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar PDF do contrato");
    } finally {
      setBusyAction(null);
    }
  };

  if (compact) {
    return (
      <div className={`flex flex-wrap gap-2 ${className}`}>
        {latestPdf ? (
          <Button onClick={downloadPdf} disabled={busyAction === "download"} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white" title={`Baixar ${documentLabel(latestPdf)}`}>
            {busyAction === "download" ? <Loader2 className="animate-spin" size={15} /> : <Download size={15} />}
          </Button>
        ) : null}
        {canGenerate ? (
          <Button onClick={generatePdf} disabled={busyAction === "generate" || isLoading} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-[#f4c7d7] hover:bg-[#f4c7d7]/10" title="Gerar PDF do contrato">
            {busyAction === "generate" || isLoading ? <Loader2 className="animate-spin" size={15} /> : <FileDown size={15} />}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {latestPdf ? (
        <Button onClick={downloadPdf} disabled={busyAction === "download"} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
          {busyAction === "download" ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
          Baixar PDF
        </Button>
      ) : null}
      {canGenerate ? (
        <Button onClick={generatePdf} disabled={busyAction === "generate" || isLoading} className="h-11 w-full rounded-2xl bg-[#f4c7d7] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
          {busyAction === "generate" || isLoading ? <Loader2 className="mr-2 animate-spin" size={14} /> : latestPdf ? <RefreshCw size={14} className="mr-2" /> : <FileDown size={14} className="mr-2" />}
          {latestPdf ? "Regenerar PDF do contrato" : "Gerar PDF do contrato"}
        </Button>
      ) : null}
      {latestPdf ? (
        <p className="text-center text-[10px] font-semibold leading-5 text-white/35">{documentLabel(latestPdf)} · {new Date(latestPdf.createdAt).toLocaleDateString("pt-BR")}</p>
      ) : null}
    </div>
  );
};

export default ContractPdfActions;
