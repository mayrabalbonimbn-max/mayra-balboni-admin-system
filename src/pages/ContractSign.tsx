import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import api, { getApiUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, CheckCircle2, CreditCard, Download, FileSignature, Loader2, LockKeyhole, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import LegalLinks from "@/components/LegalLinks";

type StepState = "available" | "locked" | "done" | "pending";

type PortalContractPdf = {
  id: number;
  kind: string;
  kindLabel?: string;
  status: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  previewable?: boolean;
  isStudioSigned?: boolean;
  isFinalSigned?: boolean;
  isClientPending?: boolean;
};

type ClosingPortal = {
  type: "closing";
  isPortfolioSession?: boolean;
  paymentNotApplicable?: boolean;
  clientName: string;
  contractApproved: boolean;
  appointmentTentative: boolean;
  signatureStatus: string;
  paymentStatus: string;
  appointmentConfirmed: boolean;
  contractPdf: PortalContractPdf | null;
  appointmentDocument: (PortalContractPdf & { isConfirmed?: boolean; isTentative?: boolean }) | null;
  contract: {
    id: number;
    status: string;
    contentHtml: string;
    signedAt: string | null;
    totalCents: number;
    originalCents?: number;
    discountCents?: number;
    reservationCents?: number;
    remainingCents?: number;
    paymentMethod?: string | null;
    currency: string;
    contractType?: string | null;
    currentPdf?: PortalContractPdf | null;
  };
  appointment: { id: number; status: string; startAt: string; endAt: string | null; location: string | null } | null;
	  signature: {
	    provider: string | null;
	    providerDocumentId: string | null;
	    providerSignUrl: string | null;
	    message: string | null;
	    requiredSigners?: Record<string, SignatureSignerStatus> | null;
	    signerStatuses?: SignatureSignerStatus[] | null;
	  };
  manualSignature: {
    status: "STUDIO_SIGNATURE_PENDING" | "STUDIO_SIGNED" | "CLIENT_SIGNED_PENDING_WITNESS" | "WITNESS_SIGNED_PENDING_CLIENT" | "FULLY_SIGNED_PENDING_ADMIN_REVIEW" | "SIGNED_VALIDATED" | "SIGNED" | "SIGNATURE_REJECTED" | string;
    documentId: number | null;
    fileName: string | null;
    uploadedAt: string | null;
    reviewedAt: string | null;
    reviewNote: string | null;
    canUpload: boolean;
    canUploadFinal?: boolean;
    canUploadClient?: boolean;
    canUploadWitness?: boolean;
    studioDocumentId: number | null;
    studioFileName: string | null;
    studioUploadedAt: string | null;
    clientDocumentId?: number | null;
    clientFileName?: string | null;
    clientUploadedAt?: string | null;
    witnessDocumentId?: number | null;
    witnessFileName?: string | null;
    witnessUploadedAt?: string | null;
    finalDocumentId?: number | null;
    finalFileName?: string | null;
    finalUploadedAt?: string | null;
    currentBaseDocumentId?: number | null;
  };
  payment: { id: number; status: string; amountCents: number; currency: string; checkoutUrl: string | null; message: string | null } | null;
  steps: Record<"data" | "contract" | "payment" | "confirmation", StepState>;
};

type SignatureSignerStatus = {
  role?: string | null;
  label?: string | null;
  status?: string | null;
  signedAt?: string | null;
};

type AvailabilitySlot = {
  startAt: string;
  endAt: string;
  date: string;
  label: string;
};

type AvailabilityRange = {
  start: string | null;
  end: string | null;
};

const formatMoney = (cents: number, currency: string) => {
  if (currency === "BRL") return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `${currency} ${(cents / 100).toFixed(2)}`;
};

const ensurePdfFileName = (value: string | null | undefined, fallback = "contrato.pdf") => {
  const clean = String(value || fallback)
    .trim()
    .replace(/[<>:"/\\|?*]/g, "-")
    .replace(/\s+/g, " ") || fallback;
  return /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`;
};

const filenameFromContentDisposition = (value: unknown) => {
  const header = typeof value === "string" ? value : "";
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) return decodeURIComponent(utf8Match[1].replace(/"/g, ""));
  const asciiMatch = header.match(/filename="?([^";]+)"?/i);
  return asciiMatch?.[1] ? asciiMatch[1] : null;
};

const INFINITEPAY_RETURN_KEYS = ["capture_method", "transaction_id", "transaction_nsu", "slug", "order_nsu", "receipt_url"];

const infinitePayReturnParams = () => {
  if (typeof window === "undefined") return {};
  const source = new URLSearchParams(window.location.search);
  const params: Record<string, string> = {};
  INFINITEPAY_RETURN_KEYS.forEach((key) => {
    const value = source.get(key);
    if (value) params[key] = value;
  });
  return params;
};

const hasInfinitePayReturnParams = () => Object.keys(infinitePayReturnParams()).length > 0;

const toLocalDateTimeValue = (value: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
};

const saoPauloDateKey = (value: string | Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(typeof value === "string" ? new Date(value) : value);

const addDateKeyDays = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0, 0));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
};

const dateKeysFrom = (start: string | null, count: number) => {
  if (!start) return [];
  const first = saoPauloDateKey(start);
  return Array.from({ length: count }, (_, index) => addDateKeyDays(first, index));
};

const ContractSign = () => {
  const { token } = useParams();
  const [portal, setPortal] = useState<ClosingPortal | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dateDraft, setDateDraft] = useState({ startAt: "", endAt: "", location: "" });
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [availabilityRange, setAvailabilityRange] = useState<AvailabilityRange>({ start: null, end: null });
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [clientSignedPdfFile, setClientSignedPdfFile] = useState<File | null>(null);
  const [witnessSignedPdfFile, setWitnessSignedPdfFile] = useState<File | null>(null);
  const [returnStatusChecked, setReturnStatusChecked] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || window.location.hostname !== "contrato.mayrabalboni.com.br") return;
    document.title = "Contrato | Mayra Balboni";
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex,nofollow,noarchive";
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/portal/${token}`);
      const next = res.data.portal as ClosingPortal;
      setPortal(next);
      setError("");
      setDateDraft({
        startAt: toLocalDateTimeValue(next.appointment?.startAt ?? null),
        endAt: toLocalDateTimeValue(next.appointment?.endAt ?? null),
        location: next.appointment?.location || "",
      });
      setAvailabilityLoading(true);
      try {
        const availabilityRes = await api.get(`/portal/${token}/availability`);
        const nextAvailability = availabilityRes.data.availability ?? {};
        setAvailability(nextAvailability.slots ?? []);
        setAvailabilityRange({ start: nextAvailability.start ?? null, end: nextAvailability.end ?? null });
      } catch (availabilityError) {
        console.error("Error loading availability:", availabilityError);
        setAvailability([]);
        setAvailabilityRange({ start: null, end: null });
      } finally {
        setAvailabilityLoading(false);
      }
    } catch (err: any) {
      console.error("Error loading closing portal:", err);
      setError(err?.response?.data?.message || "Não foi possível carregar o portal.");
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const reservationAmount = useMemo(
    () => portal?.contract.reservationCents ?? Math.round((portal?.contract.totalCents || 0) / 2),
    [portal?.contract.reservationCents, portal?.contract.totalCents]
  );
  const remainingAmount = useMemo(
    () => portal?.contract.remainingCents ?? Math.max(0, (portal?.contract.totalCents || 0) - reservationAmount),
    [portal?.contract.remainingCents, portal?.contract.totalCents, reservationAmount]
  );

  const chooseDate = async () => {
    if (!token || !dateDraft.startAt) return toast.error("Escolha um horário disponível.");
    setBusy("date");
    try {
      const res = await api.post(`/portal/${token}/choose-date`, {
        startAt: new Date(dateDraft.startAt).toISOString(),
        endAt: dateDraft.endAt ? new Date(dateDraft.endAt).toISOString() : null,
        location: dateDraft.location.trim() || null,
      });
      setPortal(res.data.portal);
      toast.success("Data pré-reservada.");
    } catch (err: any) {
      console.error("Error choosing date:", err);
      toast.error(err?.response?.data?.message || "Erro ao pré-reservar data");
    } finally {
      setBusy(null);
    }
  };

  const downloadContractPdf = async () => {
    if (!token) return;
    setBusy("contract-download");
    try {
      const res = await api.get(`/portal/${token}/contract-pdf/download`, { responseType: "blob" });
      const sourceBlob = res.data instanceof Blob ? res.data : new Blob([res.data]);
      if (!sourceBlob.size) throw new Error("empty_pdf_response");
      const contentType = String(res.headers?.["content-type"] || sourceBlob.type || "");
      if (contentType && !contentType.includes("application/pdf")) throw new Error("invalid_pdf_response");
      const blob = sourceBlob.type === "application/pdf" ? sourceBlob : new Blob([sourceBlob], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = ensurePdfFileName(
        filenameFromContentDisposition(res.headers?.["content-disposition"]) || currentContractPdf?.fileName,
        `contrato-assinado-mayra-balboni-${portal?.contract.id || "cliente"}.pdf`,
      );
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      console.error("Error downloading contract PDF:", err);
      toast.error(err?.response?.data?.message || "Não foi possível baixar o contrato. Tente novamente ou fale com a Mayra.");
    } finally {
      setBusy(null);
    }
  };

  const downloadAppointmentPdf = async () => {
    if (!token) return;
    setBusy("appointment-download");
    try {
      const res = await api.get(`/portal/${token}/appointment-pdf/download`, { responseType: "blob" });
      const sourceBlob = res.data instanceof Blob ? res.data : new Blob([res.data]);
      if (!sourceBlob.size) throw new Error("empty_pdf_response");
      const contentType = String(res.headers?.["content-type"] || sourceBlob.type || "");
      if (contentType && !contentType.includes("application/pdf")) throw new Error("invalid_pdf_response");
      const blob = sourceBlob.type === "application/pdf" ? sourceBlob : new Blob([sourceBlob], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = ensurePdfFileName(
        filenameFromContentDisposition(res.headers?.["content-disposition"]) || portal?.appointmentDocument?.fileName,
        `comprovante-data-${portal?.contract.id || "cliente"}.pdf`,
      );
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      console.error("Error downloading appointment PDF:", err);
      toast.error(err?.response?.data?.message || "Não foi possível baixar o comprovante da data.");
    } finally {
      setBusy(null);
    }
  };

  const uploadSignedPdf = async (role: "client" | "witness") => {
    const file = role === "client" ? clientSignedPdfFile : witnessSignedPdfFile;
    if (!token || !file) return toast.error("Selecione o PDF assinado.");
    if (file.type && file.type !== "application/pdf") return toast.error("Envie apenas arquivo PDF.");
    if (!currentContractPdf?.id) return toast.error("Baixe novamente a versão atualizada do contrato antes de enviar.");
    setBusy(`signed-upload-${role}`);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("baseDocumentId", String(currentContractPdf.id));
      const res = await api.post(`/portal/${token}/contract-signed-upload/${role}`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setPortal(res.data.portal);
      if (role === "client") setClientSignedPdfFile(null);
      else setWitnessSignedPdfFile(null);
      toast.success(res.data.portal?.manualSignature?.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW" ? "PDF final enviado para validação da Mayra." : "PDF enviado. A próxima pessoa deve baixar a versão atualizada no portal.");
    } catch (err: any) {
      console.error("Error uploading signed PDF:", err);
      toast.error(err?.response?.data?.message || "Erro ao enviar PDF assinado");
    } finally {
      setBusy(null);
    }
  };

  const startPayment = async () => {
    if (!token) return;
    setBusy("payment");
    try {
      const res = await api.post(`/portal/${token}/payment/start`);
      setPortal(res.data.portal);
      const checkoutUrl = res.data.checkout?.checkoutUrl;
      if (checkoutUrl) {
        window.location.assign(checkoutUrl);
      } else {
        toast.message(res.data.checkout?.message || "Pagamento criado como pendente.");
      }
    } catch (err: any) {
      console.error("Error starting payment:", err);
      toast.error(err?.response?.data?.message || "Erro ao iniciar pagamento");
    } finally {
      setBusy(null);
    }
  };

  const refreshPaymentStatus = useCallback(async (silent = false) => {
    if (!token) return;
    setBusy("payment-status");
    try {
      const res = await api.get(`/portal/${token}/payment/status`, { params: infinitePayReturnParams() });
      setPortal(res.data.portal);
      const status = res.data.payment?.status;
      if (status === "PAID") toast.success("Pagamento confirmado.");
      else if (status === "PENDING" && !silent) toast.message("Pagamento ainda aguardando confirmação segura.");
      else if (!silent) toast.message("Status atualizado.");
    } catch (err: any) {
      console.error("Error refreshing payment status:", err);
      if (!silent) toast.error(err?.response?.data?.message || "Erro ao consultar pagamento");
    } finally {
      setBusy(null);
    }
  }, [token]);

  useEffect(() => {
    if (!token || returnStatusChecked || portal?.paymentStatus !== "PENDING" || !hasInfinitePayReturnParams()) return;
    setReturnStatusChecked(true);
    void refreshPaymentStatus(true);
  }, [portal?.paymentStatus, refreshPaymentStatus, returnStatusChecked, token]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] text-white">
        <Loader2 className="animate-spin text-white/30" size={32} />
      </div>
    );
  }

  if (!portal) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 text-white">
        <div className="max-w-xl rounded-[32px] border border-white/10 bg-white/[0.04] p-8 text-center">
          <LockKeyhole className="mx-auto text-[#f4c7d7]" size={28} />
          <h1 className="mt-5 text-2xl font-bold">Portal indisponível</h1>
          <p className="mt-3 text-sm leading-7 text-white/45">{error || "Verifique se o link está correto."}</p>
        </div>
      </div>
    );
  }

  const signed = Boolean(portal.contract.signedAt);
  const isPortfolioSession = Boolean(portal.isPortfolioSession || portal.paymentNotApplicable || portal.contract.contractType === "PORTFOLIO_SESSION_CONTRACT" || portal.contract.contractType === "PORTFOLIO_SESSION");
  const paid = portal.paymentStatus === "PAID";
  const canChooseDate = portal.steps.data !== "locked" && !portal.appointmentConfirmed;
  const canStartPayment = !isPortfolioSession && portal.steps.payment === "available";
  const studioReady = Boolean(portal.manualSignature.studioDocumentId);
  const contractDownloadReady = portal.steps.contract === "available" || portal.steps.contract === "done";
  const currentContractPdf = portal.contractPdf ?? portal.contract.currentPdf ?? null;
  const contractPreviewUrl = token && currentContractPdf?.previewable ? getApiUrl(`/portal/${encodeURIComponent(token)}/contract-pdf/preview`) : "";
  const showHtmlPreview = !currentContractPdf && !studioReady;
  const canUploadClientSignedPdf = portal.steps.contract === "available" && Boolean(portal.manualSignature.canUploadClient ?? portal.manualSignature.canUpload) && !signed;
  const canUploadWitnessSignedPdf = portal.steps.contract === "available" && Boolean(portal.manualSignature.canUploadWitness ?? portal.manualSignature.canUpload) && !signed;
  const manualSignatureLabel =
    signed || portal.manualSignature.status === "SIGNED" || portal.manualSignature.status === "SIGNED_VALIDATED"
      ? "Assinatura validada"
      : portal.manualSignature.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW" || portal.manualSignature.status === "SIGNATURE_UNDER_REVIEW"
        ? "Em validação pela Mayra"
      : portal.manualSignature.status === "SIGNATURE_REJECTED"
        ? "Assinatura recusada"
        : portal.manualSignature.status === "CLIENT_SIGNED_PENDING_WITNESS"
          ? "Aguardando assinatura da testemunha"
          : portal.manualSignature.status === "WITNESS_SIGNED_PENDING_CLIENT"
            ? "Aguardando assinatura da cliente/modelo"
            : portal.manualSignature.status === "STUDIO_SIGNED" || portal.manualSignature.status === "CLIENT_SIGNATURE_PENDING"
              ? "Aguardando cliente/modelo e testemunha"
            : "Preparando contrato";
  const currentPdfStatusText = currentContractPdf?.isFinalSigned
    ? portal.manualSignature.status === "SIGNED_VALIDATED" || signed
      ? "Assinatura validada"
      : "Contrato completo aguardando validação"
    : currentContractPdf?.kind === "CONTRACT_CLIENT_SIGNED_PARTIAL_PDF"
      ? "Cliente/modelo assinou; aguardando testemunha"
      : currentContractPdf?.kind === "CONTRACT_WITNESS_SIGNED_PARTIAL_PDF"
        ? "Testemunha assinou; aguardando cliente/modelo"
        : currentContractPdf?.isStudioSigned
          ? "Aguardando cliente/modelo e testemunha"
          : "Disponível";
  const slotsByDate = availability.reduce<Record<string, AvailabilitySlot[]>>((acc, slot) => {
    acc[slot.date] = [...(acc[slot.date] ?? []), slot];
    return acc;
  }, {});
  const visibleDateKeys = dateKeysFrom(availabilityRange.start, 21);
  const groupedSlots = (visibleDateKeys.length ? visibleDateKeys : Object.keys(slotsByDate))
    .map((date) => [date, slotsByDate[date] ?? []] as const)
    .slice(0, 21);
  return (
    <div className="min-h-dvh bg-[#050505] text-white">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-5 sm:py-8 lg:space-y-7 lg:px-8">
        <header className="flex flex-col gap-5 rounded-[26px] border border-white/10 bg-white/[0.04] p-5 sm:rounded-[32px] sm:p-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]">Mayra Balboni</p>
            <h1 className="mt-3 text-2xl font-black uppercase italic tracking-tight sm:text-3xl">Portal de fechamento</h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-white/50">
              {isPortfolioSession
                ? `${portal.clientName}, complete as etapas para pré-reservar a data e assinar o contrato pelo gov.br. O pagamento contratual não se aplica a Ensaio de Portfólio.`
                : `${portal.clientName}, complete as etapas para pré-reservar a data, assinar o contrato pelo gov.br e registrar o pagamento.`}
            </p>
          </div>
          <Button onClick={load} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <RefreshCw size={15} className="mr-2" />
            Atualizar status
          </Button>
        </header>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StepBadge index="01" title="Data" done={portal.appointmentTentative || portal.appointmentConfirmed} locked={false} />
          <StepBadge index="02" title="Contrato" done={signed} locked={portal.steps.contract === "locked"} />
          {!isPortfolioSession ? <StepBadge index="03" title="Pagamento" done={paid} locked={portal.steps.payment === "locked"} /> : null}
          <StepBadge index={isPortfolioSession ? "03" : "04"} title="Confirmação" done={portal.appointmentConfirmed} locked={!portal.appointmentConfirmed} />
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_420px] xl:gap-6">
          <main className="space-y-6">
            <Section icon={<CalendarDays size={18} />} title="1. Data do ensaio" status={portal.appointmentConfirmed ? "Confirmada" : portal.appointmentTentative ? "Pré-reservada" : "Pendente"}>
              <p className="text-sm leading-7 text-white/55">
                {isPortfolioSession
                  ? "Sua data ficará pré-reservada. A confirmação definitiva acontece após validação do contrato assinado; pagamento contratual não se aplica a Ensaio de Portfólio."
                  : "Sua data ficará pré-reservada. A confirmação definitiva acontece apenas após assinatura do contrato e confirmação do pagamento."}
              </p>
              {portal.appointment ? (
                <div className="mt-5 rounded-2xl border border-amber-300/15 bg-amber-300/10 p-4 text-sm leading-7 text-amber-100/75">
                  <div>
                    Data atual: {new Date(portal.appointment.startAt).toLocaleString("pt-BR")} · {portal.appointment.status === "CONFIRMED" ? "confirmada" : "pré-reservada"}
                  </div>
                  <Button
                    onClick={downloadAppointmentPdf}
                    disabled={busy === "appointment-download"}
                    variant="outline"
                    className="mt-3 h-11 rounded-2xl border-amber-200/20 bg-black/10 text-amber-50 hover:bg-black/20"
                  >
                    {busy === "appointment-download" ? <Loader2 className="mr-2 animate-spin" size={15} /> : <Download className="mr-2" size={15} />}
                    Baixar comprovante da data
                  </Button>
                </div>
              ) : null}
              <div className="mt-5 rounded-[24px] border border-white/10 bg-white/[0.025] p-4">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/32">Horários disponíveis</p>
                  {availabilityLoading ? <Loader2 className="animate-spin text-white/30" size={16} /> : null}
                </div>
                {groupedSlots.length ? (
                  <div className="space-y-4">
                    {groupedSlots.map(([date, slots]) => (
                      <div key={date}>
                        <p className="mb-2 text-xs font-black uppercase tracking-[0.16em] text-white/45">
                          {new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" })}
                        </p>
                        {slots.length ? (
                          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                            {slots.map((slot) => {
                              const selected = dateDraft.startAt && new Date(dateDraft.startAt).toISOString() === slot.startAt;
                              return (
                                <button
                                  key={slot.startAt}
                                  type="button"
                                  disabled={!canChooseDate}
                                  onClick={() => setDateDraft((d) => ({ ...d, startAt: toLocalDateTimeValue(slot.startAt), endAt: toLocalDateTimeValue(slot.endAt) }))}
                                  className={`h-12 rounded-full border px-3 text-[10px] font-black uppercase tracking-[0.12em] transition sm:h-11 sm:px-4 sm:tracking-[0.14em] ${
                                    selected ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.035] text-white/55 hover:bg-white/10 hover:text-white"
                                  } disabled:cursor-not-allowed disabled:opacity-35`}
                                >
                                  {new Date(slot.startAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 text-xs font-semibold text-white/35">
                            Sem horários liberados para cliente neste dia.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-8 text-center text-sm text-white/35">
                    Nenhum horário disponível no momento. Fale com a Mayra para uma sugestão manual.
                  </p>
                )}
              </div>
              <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:gap-4">
                <Input placeholder="Local combinado, se houver" value={dateDraft.location} onChange={(e) => setDateDraft((d) => ({ ...d, location: e.target.value }))} disabled={!canChooseDate} className="h-12 rounded-2xl border-white/10 bg-white/5" />
                <Button onClick={chooseDate} disabled={!canChooseDate || busy === "date" || !dateDraft.startAt} className="h-12 rounded-2xl bg-white px-6 font-bold text-black hover:bg-white/90">
                  {busy === "date" ? <Loader2 className="mr-2 animate-spin" size={16} /> : <CalendarDays className="mr-2" size={16} />}
                  Pré-reservar data
                </Button>
              </div>
            </Section>

            <Section icon={<FileSignature size={18} />} title="2. Contrato" status={manualSignatureLabel}>
              {contractPreviewUrl ? (
                <div className="overflow-hidden rounded-[24px] border border-white/10 bg-white">
                  <iframe title={currentContractPdf?.isStudioSigned ? "Contrato assinado pela Mayra" : "Contrato atual"} className="h-[65dvh] min-h-[420px] w-full bg-white md:h-[620px]" src={contractPreviewUrl} />
                </div>
              ) : showHtmlPreview ? (
                <div className="overflow-hidden rounded-[24px] border border-white/10 bg-white">
                  <iframe title="Contrato aprovado" className="h-[65dvh] min-h-[420px] w-full bg-white md:h-[620px]" srcDoc={portal.contract.contentHtml} />
                </div>
              ) : (
                <div className="rounded-[24px] border border-emerald-300/20 bg-emerald-300/10 p-5 text-sm leading-7 text-emerald-100/80">
                  <p className="font-bold text-white">Contrato assinado pela Mayra disponível para download</p>
                  <p className="mt-2">Use o botão abaixo para baixar o PDF assinado pela Mayra e continuar a assinatura pelo gov.br.</p>
                </div>
              )}
              {currentContractPdf ? (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm leading-7 text-white/60">
                  <p className="font-bold text-white">{currentContractPdf.kindLabel || "PDF atual do contrato"}</p>
                  <p>{currentContractPdf.fileName}</p>
                  <p>Status: {currentPdfStatusText}</p>
                </div>
              ) : null}
              <div className="mt-5 rounded-2xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 p-4 text-sm leading-7 text-white/65">
                <p className="font-bold text-white">Assinatura pelo gov.br</p>
                {studioReady ? (
                  <p className="mt-3">
                    Importante: as assinaturas precisam estar no mesmo arquivo PDF. Depois que uma pessoa assinar e enviar o contrato, a próxima pessoa deve baixar a versão atualizada aqui no portal, já com a assinatura anterior, e assinar esse mesmo arquivo.
                  </p>
                ) : (
                  <p className="mt-3">
                    O contrato está sendo preparado para assinatura. Aguarde o envio da versão assinada pela Mayra.
                  </p>
                )}
              </div>
              {studioReady ? (
                <p className="mt-4 text-sm leading-7 text-white/55">
                  O botão de download sempre entrega a versão mais recente: Mayra, cliente/modelo parcial, testemunha parcial ou PDF final.
                </p>
              ) : null}
              {portal.manualSignature.studioDocumentId ? (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm leading-7 text-white/60">
                  <p className="font-bold text-white">PDF assinado pela Mayra disponível</p>
                  <p>{portal.manualSignature.studioFileName || "Contrato assinado pela Mayra e testemunha"}</p>
                  {portal.manualSignature.studioUploadedAt ? <p>Enviado em {new Date(portal.manualSignature.studioUploadedAt).toLocaleString("pt-BR")}</p> : null}
                </div>
              ) : null}
              {portal.manualSignature.clientDocumentId ? (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm leading-7 text-white/60">
                  <p className="font-bold text-white">PDF assinado pela cliente/modelo</p>
                  <p>{portal.manualSignature.clientFileName || "Contrato assinado pela cliente/modelo"}</p>
                  {portal.manualSignature.clientUploadedAt ? <p>Enviado em {new Date(portal.manualSignature.clientUploadedAt).toLocaleString("pt-BR")}</p> : null}
                  {!portal.manualSignature.finalDocumentId ? <p>Agora envie este link para sua testemunha. Ela deve baixar o contrato atualizado, já assinado por você.</p> : null}
                </div>
              ) : null}
              {portal.manualSignature.witnessDocumentId ? (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm leading-7 text-white/60">
                  <p className="font-bold text-white">PDF assinado pela testemunha</p>
                  <p>{portal.manualSignature.witnessFileName || "Contrato assinado pela testemunha"}</p>
                  {portal.manualSignature.witnessUploadedAt ? <p>Enviado em {new Date(portal.manualSignature.witnessUploadedAt).toLocaleString("pt-BR")}</p> : null}
                  {!portal.manualSignature.finalDocumentId ? <p>Agora a cliente/modelo deve baixar o contrato atualizado, já assinado pela testemunha.</p> : null}
                </div>
              ) : null}
              {portal.manualSignature.finalDocumentId || portal.manualSignature.documentId ? (
                <div className={`mt-4 rounded-2xl border p-4 text-sm leading-7 ${portal.manualSignature.status === "SIGNATURE_REJECTED" ? "border-amber-300/20 bg-amber-300/10 text-amber-100/80" : portal.manualSignature.status === "SIGNED" || portal.manualSignature.status === "SIGNED_VALIDATED" ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100/80" : "border-white/10 bg-white/[0.035] text-white/60"}`}>
                  <p className="font-bold">{manualSignatureLabel}</p>
                  <p>{portal.manualSignature.finalFileName || portal.manualSignature.fileName || "PDF final assinado enviado"}</p>
                  {(portal.manualSignature.finalUploadedAt || portal.manualSignature.uploadedAt) ? <p>Enviado em {new Date(portal.manualSignature.finalUploadedAt || portal.manualSignature.uploadedAt || "").toLocaleString("pt-BR")}</p> : null}
                  {portal.manualSignature.reviewNote ? <p>Observação: {portal.manualSignature.reviewNote}</p> : null}
                  {portal.manualSignature.status === "FULLY_SIGNED_PENDING_ADMIN_REVIEW" || portal.manualSignature.status === "SIGNATURE_UNDER_REVIEW" ? (
                    <p>{isPortfolioSession ? "Contrato assinado enviado. A Mayra irá validar o arquivo antes de confirmar a data." : "Contrato assinado enviado. A Mayra irá validar o arquivo antes de liberar o pagamento."}</p>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-5 grid gap-3 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
                <Button onClick={downloadContractPdf} disabled={!contractDownloadReady || busy === "contract-download"} className="h-12 rounded-2xl bg-white px-5 font-bold text-black hover:bg-white/90 disabled:opacity-45">
                  {busy === "contract-download" ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Download className="mr-2" size={16} />}
                  {studioReady ? "Baixar contrato para assinar" : "Baixar contrato em PDF"}
                </Button>
                {studioReady ? (
                  <Button asChild variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                    <a href="https://assinador.iti.br/" target="_blank" rel="noreferrer">
                      Assinar pelo gov.br
                    </a>
                  </Button>
                ) : null}
              </div>
              {studioReady ? (
                <div className="mt-5 grid gap-4 lg:grid-cols-2">
                  <SignatureUploadBlock
                    title="Sou a cliente/modelo"
                    description={portal.manualSignature.witnessDocumentId ? "Baixe a versão atualizada já assinada pela testemunha, assine no gov.br e envie o PDF final." : "Baixe a versão atual, assine no gov.br e envie o PDF assinado pela cliente/modelo."}
                    disabled={!canUploadClientSignedPdf}
                    file={clientSignedPdfFile}
                    onFileChange={setClientSignedPdfFile}
                    onUpload={() => uploadSignedPdf("client")}
                    busy={busy === "signed-upload-client"}
                    uploadLabel={portal.manualSignature.witnessDocumentId ? "Enviar PDF final" : "Enviar PDF da cliente/modelo"}
                  />
                  <SignatureUploadBlock
                    title="Sou a testemunha"
                    description={portal.manualSignature.clientDocumentId ? "Baixe a versão atualizada já assinada pela cliente/modelo, assine no gov.br e envie o PDF final." : "Baixe a versão atual, assine no gov.br e envie o PDF assinado pela testemunha."}
                    disabled={!canUploadWitnessSignedPdf}
                    file={witnessSignedPdfFile}
                    onFileChange={setWitnessSignedPdfFile}
                    onUpload={() => uploadSignedPdf("witness")}
                    busy={busy === "signed-upload-witness"}
                    uploadLabel={portal.manualSignature.clientDocumentId ? "Enviar PDF final" : "Enviar PDF da testemunha"}
                  />
                </div>
              ) : null}
            </Section>

            {isPortfolioSession ? (
              <div className="rounded-[26px] border border-emerald-300/15 bg-emerald-300/10 p-5 text-sm leading-7 text-emerald-100/75 sm:rounded-[32px] sm:p-6">
                {signed
                  ? "Contrato assinado. A data escolhida será confirmada sem etapa de pagamento contratual. Fotos extras poderão ser adquiridas na galeria de escolha, caso você selecione imagens além das inclusas."
                  : "Fotos extras poderão ser adquiridas na galeria de escolha, caso você selecione imagens além das inclusas."}
              </div>
            ) : (
            <Section icon={<CreditCard size={18} />} title="3. Pagamento" status={paid ? "Pago" : portal.paymentStatus === "PENDING" ? "Pendente" : "Aguardando assinatura"}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Metric label="Valor total" value={formatMoney(portal.contract.totalCents, portal.contract.currency)} />
                <Metric label="Pagamento inicial" value={formatMoney(reservationAmount, portal.contract.currency)} />
                <Metric label="Restante" value={formatMoney(remainingAmount, portal.contract.currency)} />
              </div>
              {portal.contract.paymentMethod ? (
                <p className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-white/35">{portal.contract.paymentMethod}</p>
              ) : null}
              <p className="mt-5 text-sm leading-7 text-white/55">
                {signed
                  ? "O pagamento é iniciado via InfinitePay somente depois da assinatura confirmada. Abrir checkout ou voltar pelo redirect não marca pagamento como pago."
                  : "O pagamento será liberado após validação do contrato assinado."}
              </p>
              {portal.paymentStatus === "PENDING" ? (
                <div className="mt-4 rounded-2xl border border-amber-300/15 bg-amber-300/10 p-4 text-sm leading-7 text-amber-100/75">
                  Aguardando confirmação segura da InfinitePay por webhook ou consulta de status.
                </div>
              ) : null}
              {portal.payment?.message ? <p className="mt-3 text-sm text-white/45">{portal.payment.message}</p> : null}
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <Button onClick={startPayment} disabled={!canStartPayment || busy === "payment"} className="h-12 w-full rounded-2xl bg-white font-bold text-black hover:bg-white/90 sm:w-auto">
                  {busy === "payment" ? <Loader2 className="mr-2 animate-spin" size={16} /> : <CreditCard className="mr-2" size={16} />}
                  {portal.payment?.checkoutUrl ? "Abrir pagamento" : "Criar pagamento"}
                </Button>
                {portal.paymentStatus === "PENDING" ? (
                  <Button onClick={refreshPaymentStatus} disabled={busy === "payment-status"} variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                    {busy === "payment-status" ? <Loader2 className="mr-2 animate-spin" size={16} /> : <RefreshCw className="mr-2" size={16} />}
                    Consultar status
                  </Button>
                ) : null}
              </div>
            </Section>
            )}
          </main>

          <aside className="space-y-5 xl:sticky xl:top-6 xl:h-fit">
            <Section icon={<CheckCircle2 size={18} />} title={isPortfolioSession ? "3. Confirmação" : "4. Confirmação"} status={portal.appointmentConfirmed ? "Data confirmada" : "Pendente"}>
              {portal.appointmentConfirmed ? (
                <p className="text-sm leading-7 text-emerald-100/75">Data confirmada. A agenda da Mayra já recebeu o bloqueio definitivo.</p>
              ) : (
                <div className="space-y-3 text-sm leading-7 text-white/55">
                  <p>Para confirmar a data, ainda precisa existir:</p>
                  <StatusLine ok={Boolean(portal.appointment)} label="Data pré-reservada" />
                  <StatusLine ok={signed} label="Contrato assinado e validado pela Mayra" />
                  {isPortfolioSession ? (
                    <StatusLine ok={true} label="Pagamento contratual não aplicável" />
                  ) : (
                    <StatusLine ok={paid} label="Pagamento confirmado como PAID" />
                  )}
                </div>
              )}
            </Section>
          </aside>
        </div>
        <footer className="border-t border-white/10 py-8">
          <LegalLinks
            className="flex flex-wrap gap-4"
            linkClassName="text-[9px] font-black uppercase tracking-[0.16em] text-white/28 transition hover:text-white/70"
          />
        </footer>
      </div>
    </div>
  );
};

const StepBadge = ({ index, title, done, locked }: { index: string; title: string; done: boolean; locked: boolean }) => (
  <div className={`rounded-2xl border p-4 ${done ? "border-emerald-400/20 bg-emerald-400/10" : locked ? "border-white/10 bg-white/[0.025]" : "border-[#f4c7d7]/20 bg-[#f4c7d7]/10"}`}>
    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">{index}</p>
    <p className="mt-1 text-sm font-black uppercase italic">{title}</p>
  </div>
);

const Section = ({ icon, title, status, children }: { icon: ReactNode; title: string; status: string; children: ReactNode }) => (
  <section className="rounded-[26px] border border-white/10 bg-white/[0.04] p-5 sm:rounded-[32px] sm:p-6">
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-[#f4c7d7]">{icon}</div>
        <h2 className="min-w-0 text-lg font-black uppercase italic sm:text-xl">{title}</h2>
      </div>
      <Badge className="w-fit rounded-full border border-white/10 bg-white/5 text-white/55">{status}</Badge>
    </div>
    {children}
  </section>
);

const SignatureUploadBlock = ({
  title,
  description,
  disabled,
  file,
  onFileChange,
  onUpload,
  busy,
  uploadLabel,
}: {
  title: string;
  description: string;
  disabled: boolean;
  file: File | null;
  onFileChange: (file: File | null) => void;
  onUpload: () => void;
  busy: boolean;
  uploadLabel: string;
}) => (
  <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
    <p className="text-sm font-black text-white">{title}</p>
    <p className="mt-2 min-h-[56px] text-sm leading-7 text-white/55">{description}</p>
    <Input
      type="file"
      accept="application/pdf,.pdf"
      disabled={disabled}
      onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
      className="mt-4 h-12 rounded-2xl border-white/10 bg-white/5 file:mr-4 file:h-10 file:rounded-xl file:border-0 file:bg-white file:px-4 file:text-sm file:font-bold file:text-black"
    />
    <Button onClick={onUpload} disabled={disabled || !file || busy} variant="outline" className="mt-3 h-12 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
      {busy ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Upload className="mr-2" size={16} />}
      {uploadLabel}
    </Button>
  </div>
);

const Metric = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/30">{label}</p>
    <p className="mt-2 text-lg font-black text-white">{value}</p>
  </div>
);

const StatusLine = ({ ok, label }: { ok: boolean; label: string }) => (
  <div className="flex items-center gap-3">
    <span className={`h-2.5 w-2.5 rounded-full ${ok ? "bg-emerald-300" : "bg-white/20"}`} />
    <span className={ok ? "text-emerald-100/75" : "text-white/45"}>{label}</span>
  </div>
);

export default ContractSign;
