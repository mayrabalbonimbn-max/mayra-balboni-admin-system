import { useEffect, useState } from "react";
import api from "@/lib/api";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Download, FileArchive, Loader2 } from "lucide-react";

type DocumentRecord = {
  id: number;
  kind: string;
  kindLabel?: string | null;
  status: string;
  title: string;
  originalTitle?: string | null;
  fileName: string;
  originalFileName?: string | null;
  mimeType: string;
  sizeBytes: number;
  quoteId?: number | null;
  contractId?: number | null;
  clientId?: number | null;
  leadId?: number | null;
  galleryId?: number | null;
  paymentId?: number | null;
  createdAt: string;
  downloadable: boolean;
};

const kindLabel: Record<string, string> = {
  FORM1_RESPONSE_PDF: "Respostas Formulário 1",
  CONTRACT_FORM_RESPONSE_PDF: "Respostas Formulário 2",
  CONTRACT_FORM_RESPONSE_JSON: "Respostas Formulário 2",
  PORTFOLIO_FORM_RESPONSE_PDF: "Respostas Ensaio de Portfólio",
  QUOTE_PDF: "Orçamento",
  CONTRACT_REVIEW_PDF: "Contrato",
  CONTRACT_APPROVED_PDF: "Contrato oficial",
  PORTFOLIO_CONTRACT_REVIEW_PDF: "Contrato",
  PORTFOLIO_CONTRACT_APPROVED_PDF: "Contrato oficial",
  CONTRACT_SIGNED_PDF: "Contrato assinado",
  CONTRACT_SIGNED_UPLOAD_PENDING: "Contrato assinado",
  CONTRACT_CLIENT_SIGNED_PARTIAL_PDF: "Contrato assinado pela cliente/modelo",
  CONTRACT_WITNESS_SIGNED_PARTIAL_PDF: "Contrato assinado pela testemunha",
  CONTRACT_STUDIO_SIGNED_PDF: "Contrato assinado pela Mayra",
  GALLERY_SELECTION_PDF: "Seleção de fotos",
  APPOINTMENT_TENTATIVE_CONFIRMATION_PDF: "Pré-reserva de data",
  APPOINTMENT_CONFIRMED_PDF: "Confirmação de data",
  PAYMENT_RECEIPT: "Recibo",
  GALLERY_DOCUMENT: "Galeria",
};

const formatSize = (bytes: number) => {
  if (!bytes) return "registro externo";
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
};

const DocumentsManager = () => {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadDocuments = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/documents");
      setDocuments(res.data.documents ?? []);
    } catch (error) {
      console.error("Error loading documents:", error);
      toast.error("Erro ao carregar documentos");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDocuments();
  }, []);

  const download = async (document: DocumentRecord) => {
    if (!document.downloadable) {
      toast.info("Documento registrado sem arquivo local para download.");
      return;
    }
    setBusyId(document.id);
    try {
      const res = await api.get(`/documents/${document.id}/download`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: document.mimeType || "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = document.fileName;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      console.error("Error downloading document:", error);
      toast.error(error?.response?.data?.message || "Erro ao baixar documento");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="max-w-full space-y-6 overflow-x-hidden pb-24">
      <section className="relative overflow-hidden rounded-[28px] border border-white/[0.06] bg-[#080707]/80 px-5 py-5 shadow-[0_24px_70px_rgba(0,0,0,0.38)] md:px-7">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f4c7d7]/40 to-transparent" />
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="admin-kicker mb-3">Document Vault</p>
            <h2 className="text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">Documentos</h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-white/40">
              PDFs e registros privados gerados pelo admin, com download autenticado e histórico por orçamento, contrato, lead e cliente.
            </p>
          </div>
          <Button onClick={loadDocuments} variant="outline" className="h-11 rounded-2xl border-white/5 bg-white/5 text-white hover:bg-white/10">
            Atualizar
          </Button>
        </div>
      </section>

      <section className="admin-panel rounded-[28px] p-4">
        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-white/20" size={28} /></div>
        ) : documents.length === 0 ? (
          <div className="admin-empty py-16">Nenhum documento registrado ainda.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {documents.map((document) => (
              <div key={document.id} className="rounded-[24px] border border-white/[0.06] bg-white/[0.025] p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="mb-3 flex items-center gap-2 text-[#f4c7d7]">
                      <FileArchive size={15} />
                      <p className="text-[9px] font-black uppercase tracking-[0.18em]">#{document.id}</p>
                    </div>
                    <h3 className="text-base font-black leading-snug text-white" title={document.title}>{document.title}</h3>
                    <p className="mt-2 text-xs font-semibold text-white/40">
                      {new Date(document.createdAt).toLocaleString("pt-BR")} · {formatSize(document.sizeBytes)}
                    </p>
                  </div>
                  <Badge className="shrink-0 rounded-full border border-white/10 bg-white/5 text-[9px] uppercase tracking-[0.12em] text-white/45">
                    {document.kindLabel || kindLabel[document.kind] || document.kind}
                  </Badge>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {document.clientId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Client #{document.clientId}</Badge> : null}
                  {document.contractId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Contrato #{document.contractId}</Badge> : null}
                  {document.quoteId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Quote #{document.quoteId}</Badge> : null}
                  {document.galleryId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Galeria #{document.galleryId}</Badge> : null}
                  {document.leadId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Lead #{document.leadId}</Badge> : null}
                  {document.paymentId ? <Badge className="rounded-full border border-white/10 bg-black/20 text-white/40">Payment #{document.paymentId}</Badge> : null}
                </div>
                <Button
                  onClick={() => download(document)}
                  disabled={busyId === document.id || !document.downloadable}
                  variant="outline"
                  className="mt-4 h-10 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:opacity-40"
                >
                  {busyId === document.id ? <Loader2 className="mr-2 animate-spin" size={14} /> : <Download size={14} className="mr-2" />}
                  {document.downloadable ? "Baixar PDF" : "Registrado no provedor"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </motion.div>
  );
};

export default DocumentsManager;
