import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Download, FileDown, Loader2 } from "lucide-react";

type DocumentRecord = {
  id: number;
  kind: string;
  status: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  downloadable: boolean;
  metadata?: any;
};

type GenerateAction = {
  label: string;
  endpoint: string;
  disabled?: boolean;
  disabledReason?: string;
};

type Props = {
  title?: string;
  description?: string;
  filters: Record<string, number | null | undefined>;
  generateActions?: GenerateAction[];
};

const formatSize = (bytes: number) => {
  if (!bytes) return "registro externo";
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
};

const kindLabel: Record<string, string> = {
  QUOTE_PDF: "Orçamento",
  CONTRACT_REVIEW_PDF: "Contrato para revisão",
  CONTRACT_APPROVED_PDF: "Contrato aprovado",
  CONTRACT_SIGNED_PDF: "Contrato assinado",
  CONTRACT_SIGNED_UPLOAD_PENDING: "Contrato assinado aguardando validação",
  CONTRACT_CLIENT_SIGNED_PARTIAL_PDF: "Contrato assinado pela cliente/modelo",
  CONTRACT_WITNESS_SIGNED_PARTIAL_PDF: "Contrato assinado pela testemunha",
  CONTRACT_STUDIO_SIGNED_PDF: "Contrato assinado pela Mayra",
  CONTRACT_MAYRA_SIGNED_PDF: "Contrato assinado pela Mayra",
  CONTRACT_FORM_RESPONSE_JSON: "Respostas Formulário 2",
  CONTRACT_FORM_RESPONSE_PDF: "PDF Formulário 2",
  APPOINTMENT_TENTATIVE_CONFIRMATION_PDF: "Pré-reserva de Data",
  APPOINTMENT_CONFIRMED_PDF: "Confirmação de Data",
  PAYMENT_RECEIPT: "Recibo",
  GALLERY_DOCUMENT: "Galeria",
};

const downloadLabel = (document: DocumentRecord) => {
  if (document.kind === "CONTRACT_FORM_RESPONSE_PDF") return "Baixar PDF";
  if (document.kind === "CONTRACT_FORM_RESPONSE_JSON") return "Baixar JSON";
  if (document.mimeType === "application/json") return "Baixar JSON";
  return "Baixar PDF";
};

const extensionForDocument = (document: Pick<DocumentRecord, "kind" | "mimeType">) =>
  document.mimeType === "application/json" || document.kind.endsWith("_JSON") ? "json" : "pdf";

const ensureDownloadExtension = (fileName: string | null | undefined, document: Pick<DocumentRecord, "kind" | "mimeType">) => {
  const fallback = `documento.${extensionForDocument(document)}`;
  const clean = String(fileName || fallback).trim() || fallback;
  return /\.[a-z0-9]{2,6}$/i.test(clean) ? clean : `${clean}.${extensionForDocument(document)}`;
};

const fileNameFromDisposition = (value: string | undefined) => {
  if (!value) return null;
  const utf8 = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8?.[1]) return decodeURIComponent(utf8[1].replace(/["']/g, ""));
  const ascii = value.match(/filename="?([^";]+)"?/i);
  return ascii?.[1] ? ascii[1].trim() : null;
};

const statusLabel = (document: DocumentRecord) => {
  if (document.kind === "CONTRACT_STUDIO_SIGNED_PDF" || document.kind === "CONTRACT_MAYRA_SIGNED_PDF") return "válido";
  return String(document.status || "ativo").toLowerCase().replace(/_/g, " ");
};

const hasStudioSignedContractPdf = (documents: DocumentRecord[]) =>
  documents.some((document) => ["CONTRACT_STUDIO_SIGNED_PDF", "CONTRACT_MAYRA_SIGNED_PDF"].includes(document.kind) && document.downloadable);

export const AdminDocumentsPanel = ({ title = "Documentos", description = "Histórico privado, com download protegido no admin.", filters, generateActions = [] }: Props) => {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const { leadId, clientId, quoteId, contractId, galleryId, paymentId } = filters;

  const loadDocuments = useCallback(async () => {
    const params: Record<string, number> = {};
    Object.entries({ leadId, clientId, quoteId, contractId, galleryId, paymentId }).forEach(([key, value]) => {
      if (typeof value === "number" && Number.isFinite(value)) params[key] = value;
    });
    if (!Object.keys(params).length) {
      setDocuments([]);
      return;
    }
    setIsLoading(true);
    try {
      const res = await api.get("/documents", { params });
      setDocuments(res.data.documents ?? []);
    } catch (error) {
      console.error("Error loading documents:", error);
      toast.error("Erro ao carregar documentos");
    } finally {
      setIsLoading(false);
    }
  }, [leadId, clientId, quoteId, contractId, galleryId, paymentId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments, refreshKey]);

  useEffect(() => {
    const onDocumentsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ contractId?: number; clientId?: number; quoteId?: number; leadId?: number }>).detail;
      if (!detail) return void loadDocuments();
      if (
        (contractId && Number(detail.contractId) === Number(contractId)) ||
        (quoteId && Number(detail.quoteId) === Number(quoteId)) ||
        (clientId && Number(detail.clientId) === Number(clientId)) ||
        (leadId && Number(detail.leadId) === Number(leadId))
      ) {
        void loadDocuments();
      }
    };
    window.addEventListener("mayra-contract-documents-updated", onDocumentsUpdated);
    return () => window.removeEventListener("mayra-contract-documents-updated", onDocumentsUpdated);
  }, [clientId, contractId, leadId, loadDocuments, quoteId]);

  const downloadDocument = async (document: DocumentRecord) => {
    const res = await api.get(`/documents/${document.id}/download`, { responseType: "blob" });
    const blob = new Blob([res.data], { type: document.mimeType || "application/pdf" });
    const url = window.URL.createObjectURL(blob);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = ensureDownloadExtension(fileNameFromDisposition(res.headers["content-disposition"]) || document.fileName, document);
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  };

  const generate = async (action: GenerateAction) => {
    if (action.disabled) {
      toast.info(action.disabledReason || "Ação indisponível para este registro");
      return;
    }
    if (
      contractId &&
      /contrato/i.test(action.label) &&
      hasStudioSignedContractPdf(documents) &&
      !window.confirm("Este contrato já possui PDF assinado pela Mayra. Gerar outro PDF não substitui o PDF assinado exibido no portal da cliente. Continuar?")
    ) {
      return;
    }
    setBusyAction(action.endpoint);
    try {
      const res = await api.post(action.endpoint, {});
      const generated = res.data?.document as DocumentRecord | undefined;
      if (generated?.id && generated.downloadable) {
        await downloadDocument(generated);
        toast.success("Documento gerado e download iniciado");
      } else {
        toast.success("Documento gerado");
      }
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      console.error("Error generating document:", error);
      toast.error(error?.response?.data?.message || "Erro ao gerar documento");
    } finally {
      setBusyAction(null);
    }
  };

  const download = async (document: DocumentRecord) => {
    if (!document.downloadable) {
      toast.info("Documento registrado sem arquivo local para download.");
      return;
    }
    setBusyAction(`download-${document.id}`);
    try {
      await downloadDocument(document);
    } catch (error: any) {
      console.error("Error downloading document:", error);
      toast.error(error?.response?.data?.message || "Erro ao baixar documento");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{title}</p>
          <p className="mt-1 text-xs font-semibold text-white/45">{description}</p>
        </div>
        {isLoading ? <Loader2 className="animate-spin text-white/30" size={16} /> : null}
      </div>

      {generateActions.length ? (
        <div className="mt-4 space-y-2">
          {generateActions.map((action) => (
            <Button
              key={action.endpoint}
              onClick={() => generate(action)}
              disabled={busyAction === action.endpoint}
              variant="outline"
              className="h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:opacity-45"
            >
              {busyAction === action.endpoint ? <Loader2 className="mr-2 animate-spin" size={14} /> : <FileDown size={14} className="mr-2" />}
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        {!isLoading && documents.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.05] bg-black/10 p-4 text-xs font-semibold text-white/35">
            Nenhum documento registrado ainda.
          </div>
        ) : null}
        {documents.map((document) => (
          <div key={document.id} className="rounded-2xl border border-white/[0.05] bg-black/10 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-white/80">{document.title}</p>
                <p className="mt-1 text-[10px] font-semibold text-white/35">
                  {new Date(document.createdAt).toLocaleString("pt-BR")} · {formatSize(document.sizeBytes)}
                </p>
                <p className="mt-1 text-[10px] font-semibold text-white/35">
                  Status: {statusLabel(document)}
                  {document.metadata?.uploadedBy ? ` · Enviado por ${document.metadata.uploadedBy}` : ""}
                </p>
              </div>
              <Badge className="shrink-0 rounded-full border border-white/10 bg-white/5 text-[9px] uppercase tracking-[0.12em] text-white/45">
                {kindLabel[document.kind] || document.kind}
              </Badge>
            </div>
            <Button
              onClick={() => download(document)}
              disabled={busyAction === `download-${document.id}` || !document.downloadable}
              variant="ghost"
              className="mt-3 h-9 w-full rounded-xl text-white/70 hover:bg-white/5 hover:text-white disabled:opacity-40"
            >
              {busyAction === `download-${document.id}` ? <Loader2 className="mr-2 animate-spin" size={13} /> : <Download size={13} className="mr-2" />}
              {document.downloadable ? downloadLabel(document) : "Registrado no provedor"}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
};
