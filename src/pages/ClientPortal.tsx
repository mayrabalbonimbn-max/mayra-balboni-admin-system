import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Send,
  ShoppingCart,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import LegalLinks from "@/components/LegalLinks";

type PortalPhoto = {
  id: number;
  favorite: boolean;
  previewUrl: string;
  downloadUrl?: string;
  fileName?: string;
  canDownload: boolean;
  kind: "SELECTION" | "FINAL";
  isIncluded?: boolean;
  isExtra?: boolean;
  extraPaid?: boolean;
};

type PortalState = {
  mode: "gallery";
  gallery: {
    id: number;
    title: string;
    status: string;
    phase: string;
    isUnlocked: boolean;
    downloadEnabled: boolean;
    finalDownloadEnabled: boolean;
    finalDownloadZipUrl: string;
    clientName: string | null;
    includedPhotosCount: number;
    extraPhotoPriceCents: number;
    promotionalText?: string | null;
    selectionSubmittedAt: string | null;
    finalPublishedAt: string | null;
  };
  selection: {
    id: number;
    status: string;
    totalCents: number;
    currency: string;
    observations: string;
    selectedPhotoIds: number[];
    includedPhotoIds: number[];
    extraPhotoIds: number[];
    extraPaid: boolean;
    payment: { id: number; status: string; amountCents: number; externalRef: string | null } | null;
  } | null;
  photos: PortalPhoto[];
  finalPhotos: PortalPhoto[];
};

type FilterMode = "all" | "selected" | "extras";
type PortalTab = "selection" | "final";

const ACCENT = "#c9ff3a";
const formatMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const statusLabel = (status: string) => {
  const labels: Record<string, string> = {
    DRAFT: "Rascunho",
    SENT: "Liberada",
    VIEWED: "Visualizada",
    SELECTION_STARTED: "Escolha iniciada",
    SELECTION_SUBMITTED: "Selecao enviada",
    EXTRA_PAYMENT_PENDING: "Extras pendentes",
    EXTRA_PAYMENT_PAID: "Extras pagos",
    READY_FOR_EDITING: "Pronta para edicao",
    FINAL_PUBLISHED: "Entrega publicada",
    FINAL_VIEWED: "Entrega visualizada",
    FINAL_DOWNLOADED: "Download iniciado",
    COMPLETED: "Finalizada",
  };
  return labels[status] || status;
};

const withWidth = (url: string, width: number) => `${url}${url.includes("?") ? "&" : "?"}width=${width}`;

const photoLabel = (photo: PortalPhoto) => photo.fileName || `Foto ${String(photo.id).padStart(3, "0")}`;

const selectionOpenStatuses = new Set([
  "SENT",
  "VIEWED",
  "SELECTION_STARTED",
  "SELECTION_SUBMITTED",
  "EXTRA_PAYMENT_PENDING",
  "EXTRA_PAYMENT_PAID",
  "READY_FOR_EDITING",
]);

const previewUnavailable = (className = "flex min-h-[220px] w-full items-center justify-center bg-white/[0.035] px-4 text-center text-[10px] font-black uppercase tracking-[0.18em] text-white/35") => (
  <div className={className}>
    Preview indisponível
  </div>
);

const PortalPreviewImage = ({
  src,
  alt,
  className,
  placeholderClassName,
  allowRetry = false,
}: {
  src: string;
  alt: string;
  className: string;
  placeholderClassName?: string;
  allowRetry?: boolean;
}) => {
  const [retried, setRetried] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setRetried(false);
    setFailed(false);
  }, [src]);

  if (failed) return previewUnavailable(placeholderClassName);

  const nextSrc = retried ? `${src}${src.includes("?") ? "&" : "?"}retry=1` : src;

  return (
    <img
      src={nextSrc}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (allowRetry && !retried) {
          setRetried(true);
          return;
        }
        setFailed(true);
      }}
    />
  );
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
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

const ClientPortal = () => {
  const { token } = useParams();
  const [portal, setPortal] = useState<PortalState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPayingExtras, setIsPayingExtras] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<number[]>([]);
  const [observations, setObservations] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [tab, setTab] = useState<PortalTab>("selection");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);

  useEffect(() => {
    document.title = "Galeria Privada | Mayra Balboni";
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex,nofollow,noarchive";
  }, []);

  const selectedSet = useMemo(() => new Set(selectedOrder), [selectedOrder]);
  const includedLimit = portal?.gallery.includedPhotosCount ?? 0;
  const includedSelected = selectedOrder.slice(0, includedLimit);
  const extraSelected = selectedOrder.slice(includedLimit);
  const extraPriceCents = portal?.gallery.extraPhotoPriceCents ?? 4000;
  const extrasTotal = extraSelected.length * extraPriceCents;
  const selectionLocked = Boolean(portal?.selection?.extraPaid || portal?.selection?.status === "PAID");
  const selectionReleased = portal ? selectionOpenStatuses.has(String(portal.gallery.status || "").toUpperCase()) : false;
  const selectionDisabled = selectionLocked || !selectionReleased;
  const selectionBlockedMessage = !selectionReleased ? "A galeria ainda não foi liberada para seleção." : null;
  const hasPendingExtras = Boolean(portal?.selection?.payment?.status === "PENDING" || portal?.selection?.status === "PENDING_PAYMENT");

  const selectionPhotos = useMemo(() => portal?.photos ?? [], [portal?.photos]);
  const filteredPhotos = useMemo(() => {
    if (filter === "selected") return selectionPhotos.filter((photo) => selectedSet.has(photo.id));
    if (filter === "extras") return selectionPhotos.filter((photo) => extraSelected.includes(photo.id));
    return selectionPhotos;
  }, [extraSelected, filter, selectedSet, selectionPhotos]);

  const activePhoto = lightboxIndex === null ? null : filteredPhotos[lightboxIndex] ?? null;

  const load = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/portal/${token}`);
      const next = res.data.portal ?? null;
      if (next?.mode && next.mode !== "gallery") {
        setPortal(null);
        toast.error("Este link pertence a outro tipo de portal.");
        return;
      }
      setPortal(next);
      setSelectedOrder(next?.selection?.selectedPhotoIds ?? []);
      setObservations(next?.selection?.observations ?? "");
      if ((next?.finalPhotos ?? []).length && ["FINAL_PUBLISHED", "FINAL_VIEWED", "FINAL_DOWNLOADED", "COMPLETED"].includes(next?.gallery?.status)) {
        setTab("final");
      }
    } catch (error: any) {
      console.error("Error loading portal:", error);
      toast.error(error?.response?.data?.message || "Nao foi possivel carregar a galeria.");
      setPortal(null);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const selectionKind = (photoId: number) => {
    const index = selectedOrder.indexOf(photoId);
    if (index < 0) return null;
    return index < includedLimit ? "included" : "extra";
  };

  const toggleSelected = (photoId: number) => {
    if (!selectionReleased) return toast.error("A galeria ainda não foi liberada para seleção.");
    if (selectionLocked) return toast.error("A selecao ja foi recebida. Fale com a Mayra para alterar.");
    setSelectedOrder((prev) => (prev.includes(photoId) ? prev.filter((id) => id !== photoId) : [...prev, photoId]));
  };

  const moveLightbox = (direction: -1 | 1) => {
    setLightboxIndex((current) => {
      if (current === null || !filteredPhotos.length) return current;
      return (current + direction + filteredPhotos.length) % filteredPhotos.length;
    });
  };

  const submitSelection = async () => {
    if (!token || !portal) return;
    if (!selectionReleased) return toast.error("A galeria ainda não foi liberada para seleção.");
    if (!selectedOrder.length) return toast.error("Selecione ao menos uma foto.");
    if (includedLimit > 0 && includedSelected.length < includedLimit) {
      toast.error(`Seu pacote inclui ${includedLimit} fotos. Selecione as inclusas antes de enviar.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post(`/portal/${token}/selection`, { photoIds: selectedOrder, observations });
      setPortal(res.data.portal ?? portal);
      const checkout = res.data.checkout;
      setCheckoutMessage(
        checkout?.message ||
          (extrasTotal > 0
            ? "Selecao enviada. O pagamento dos extras ficou pendente ate confirmacao segura."
            : "Selecao enviada para a Mayra.")
      );
      setCheckoutOpen(true);
      toast.success("Selecao enviada.");
    } catch (error: any) {
      console.error("Error submitting selection:", error);
      toast.error(error?.response?.data?.message || "Erro ao enviar selecao.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const downloadFinalZip = async () => {
    if (!portal?.gallery.finalDownloadZipUrl) return;
    setIsDownloadingZip(true);
    try {
      const res = await api.get(portal.gallery.finalDownloadZipUrl.replace(/^\/api/, ""), { responseType: "blob" });
      const fileName =
        fileNameFromDisposition(res.headers["content-disposition"]) ||
        `mayra-balboni-galeria-final-${portal.gallery.id}.zip`;
      downloadBlob(new Blob([res.data], { type: "application/zip" }), fileName);
      toast.success("Download do ZIP iniciado.");
      await load();
    } catch (error: any) {
      console.error("Error downloading final ZIP:", error);
      toast.error(error?.response?.data?.message || "Nao foi possivel baixar o ZIP.");
    } finally {
      setIsDownloadingZip(false);
    }
  };

  const startExtrasPayment = async () => {
    if (!token) return;
    setIsPayingExtras(true);
    try {
      const res = await api.post(`/galleries/${token}/extras/payment/start`);
      const checkoutUrl = res.data.checkout?.checkoutUrl;
      setCheckoutMessage(res.data.checkout?.message || "Pagamento criado. Aguardando confirmação segura da InfinitePay.");
      if (checkoutUrl) {
        window.location.href = checkoutUrl;
        return;
      }
      toast.message(res.data.checkout?.message || "Pagamento online ainda não configurado. A Mayra concluirá manualmente.");
      await load();
    } catch (error: any) {
      console.error("Error starting extras payment:", error);
      toast.error(error?.response?.data?.message || "Erro ao iniciar pagamento dos extras.");
    } finally {
      setIsPayingExtras(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] text-white">
        <Loader2 className="animate-spin text-white/30" size={34} />
      </div>
    );
  }

  if (!portal) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#070706] px-6 py-[calc(1rem+var(--safe-area-top))] text-white mobile-safe-bottom">
        <div className="max-w-xl text-center">
          <p className="text-[10px] font-black uppercase tracking-[0.32em] text-white/30">Galeria Mayra Balboni</p>
          <h1 className="mt-4 text-4xl font-black uppercase italic">Galeria indisponivel</h1>
          <p className="mt-4 text-sm leading-7 text-white/45">
            O link pode estar incorreto, expirado ou ainda nao liberado. Confira o acesso enviado pela Mayra.
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-[#050505] text-white">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/8 bg-[#050505]/92 pt-[var(--safe-area-top)] backdrop-blur-2xl">
        <div className="mx-auto grid min-h-20 max-w-[1600px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 md:grid-cols-[1fr_auto_1fr] md:px-10">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-black uppercase tracking-[0.24em] text-white sm:text-[11px] sm:tracking-[0.34em]">Mayra Balboni</p>
            <p className="mt-1 hidden text-[9px] font-black uppercase tracking-[0.24em] text-white/32 sm:block">{portal.gallery.title}</p>
          </div>

          <nav className="hidden items-center gap-10 md:flex">
            <button
              type="button"
              onClick={() => {
                setTab("selection");
                setFilter("all");
              }}
              className={`text-[10px] font-black uppercase tracking-[0.28em] transition ${
                tab === "selection" && filter === "all" ? "text-white" : "text-white/45 hover:text-white"
              }`}
            >
              Visao geral
            </button>
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="text-[10px] font-black uppercase tracking-[0.28em] text-white/45 transition hover:text-white"
            >
              Instrucoes
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("selection");
                setFilter("selected");
              }}
              className={`text-[10px] font-black uppercase tracking-[0.28em] transition ${
                filter === "selected" ? "text-white" : "text-white/45 hover:text-white"
              }`}
            >
              Favoritos
            </button>
            <button
              type="button"
              onClick={() => setTab("final")}
              className={`text-[10px] font-black uppercase tracking-[0.28em] transition ${
                tab === "final" ? "text-white" : "text-white/45 hover:text-white"
              }`}
            >
              Entrega
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            className="ml-auto flex items-center gap-4 rounded-full px-1 py-1 text-left transition"
          >
            <span className="hidden text-[11px] font-black uppercase tracking-[0.16em] text-white sm:block">
              {selectedOrder.length}/{includedLimit}
            </span>
            {extraSelected.length ? (
              <span className="hidden text-[9px] font-black uppercase tracking-[0.14em] sm:block" style={{ color: ACCENT }}>
                +{extraSelected.length} extras
              </span>
            ) : null}
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 sm:h-12 sm:w-12">
              <ShoppingCart size={18} />
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 pb-[calc(9rem+var(--safe-area-bottom))] pt-[calc(5rem+var(--safe-area-top))] sm:px-5 md:px-10">
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative flex min-h-[430px] flex-col items-center justify-center overflow-hidden border-b border-white/8 py-16 text-center md:min-h-[650px] md:py-20"
        >
          <div className="absolute inset-y-0 left-1/2 hidden w-px bg-white/12 md:block" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(255,255,255,0.055),transparent_34%)]" />
          <div className="relative z-10">
            <p className="text-[10px] font-black uppercase tracking-[0.32em] text-white/28 sm:tracking-[0.55em]">Selecao de fotos</p>
            <h1 className="mt-8 text-5xl font-black uppercase leading-[0.86] tracking-tight text-white sm:text-6xl md:mt-10 md:text-8xl lg:text-[9.6rem]">
              Editorial
            </h1>
            <p
              className="mt-1 max-w-[92vw] break-words text-4xl font-black uppercase leading-[0.88] tracking-tight text-transparent sm:text-6xl md:text-8xl lg:text-[9.2rem]"
              style={{ WebkitTextStroke: "1px rgba(255,255,255,0.36)" }}
            >
              {portal.gallery.title}
            </p>
            <div className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-2">
              <Badge className="rounded-full border border-white/10 bg-white/[0.035] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/55">
                {statusLabel(portal.gallery.status)}
              </Badge>
              <Badge className="rounded-full border border-white/10 bg-white/[0.035] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/55">
                {portal.gallery.clientName || "Cliente"}
              </Badge>
              <Badge className="rounded-full border border-white/10 bg-white/[0.035] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/55">
                {portal.gallery.includedPhotosCount} inclusas
              </Badge>
              <Badge className="rounded-full border border-white/10 bg-white/[0.035] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/55">
                Extra {formatMoney(portal.gallery.extraPhotoPriceCents)}
              </Badge>
            </div>
            {portal.gallery.promotionalText ? (
              <p className="mx-auto mt-4 max-w-2xl text-sm font-semibold leading-6 text-[#c9ff3a]/85">
                {portal.gallery.promotionalText}
              </p>
            ) : null}
          </div>
        </motion.section>

        <section className="sticky top-[calc(5rem+var(--safe-area-top))] z-30 mb-8 flex flex-col gap-4 border-b border-white/8 bg-[#050505]/88 py-4 backdrop-blur-xl md:mb-10 md:flex-row md:items-center md:justify-between">
          <div className="flex gap-2 overflow-x-auto md:hidden">
            <button
              type="button"
              onClick={() => setTab("selection")}
              className={`h-11 whitespace-nowrap rounded-full border px-4 text-[10px] font-black uppercase tracking-[0.16em] transition ${
                tab === "selection" ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.025] text-white/48"
              }`}
            >
              Escolha
            </button>
            <button
              type="button"
              onClick={() => setTab("final")}
              className={`h-11 whitespace-nowrap rounded-full border px-4 text-[10px] font-black uppercase tracking-[0.16em] transition ${
                tab === "final" ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.025] text-white/48"
              }`}
            >
              Entrega
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto">
            {[
              ["all", "Todas", selectionPhotos.length],
              ["selected", "Selecionadas", selectedOrder.length],
              ["extras", "Extras", extraSelected.length],
            ].map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key as FilterMode)}
                className={`h-11 whitespace-nowrap rounded-full border px-4 text-[10px] font-black uppercase tracking-[0.16em] transition ${
                  filter === key ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.025] text-white/48 hover:text-white"
                }`}
              >
                {label} <span className="ml-2 opacity-60">{count}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 md:min-w-[360px]">
            <MiniMetric label="Inclusas" value={`${includedSelected.length}/${includedLimit}`} />
            <MiniMetric label="Extras" value={String(extraSelected.length)} accent={extraSelected.length > 0} />
            <MiniMetric label="Total" value={formatMoney(extrasTotal)} accent={extrasTotal > 0} />
          </div>
        </section>

        {tab === "selection" ? (
          <SelectionGallery
            photos={filteredPhotos}
            selectedSet={selectedSet}
            selectionKind={selectionKind}
            onToggle={toggleSelected}
            onOpen={(index) => setLightboxIndex(index)}
            locked={selectionDisabled}
          />
        ) : (
          <FinalGallery gallery={portal.gallery} photos={portal.finalPhotos} onRefresh={load} onDownloadZip={downloadFinalZip} isDownloadingZip={isDownloadingZip} />
        )}

        <section className="mt-10 grid gap-4 lg:mt-14 lg:grid-cols-[1fr_420px]">
          <div className="rounded-[28px] border border-white/8 bg-white/[0.03] p-5 md:p-6">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Observacoes para a edicao</p>
            <Textarea
              value={observations}
              onChange={(event) => setObservations(event.target.value)}
              disabled={selectionDisabled}
              placeholder="Preferencias, observacoes ou algo importante para a Mayra..."
              className="mt-4 min-h-32 rounded-2xl border-white/10 bg-black/25 text-white placeholder:text-white/25"
            />
          </div>

          <CheckoutPanel
            selectedCount={selectedOrder.length}
            includedCount={includedSelected.length}
            includedLimit={includedLimit}
            extrasCount={extraSelected.length}
            extraPriceCents={extraPriceCents}
            extrasTotal={extrasTotal}
            selection={portal.selection}
            onSubmit={submitSelection}
            onPayExtras={startExtrasPayment}
            isSubmitting={isSubmitting}
            isPaying={isPayingExtras}
            locked={selectionDisabled}
            disabled={!selectionPhotos.length}
            message={selectionBlockedMessage || checkoutMessage}
            promotionalText={portal.gallery.promotionalText}
            pending={hasPendingExtras}
          />
        </section>

        <footer className="mt-20 flex flex-col gap-5 border-t border-white/8 py-10 text-[10px] font-black uppercase tracking-[0.24em] text-white/25 md:flex-row md:items-center md:justify-between">
          <span>Mayra Balboni</span>
          <LegalLinks
            className="flex flex-wrap gap-4"
            linkClassName="text-[9px] font-black uppercase tracking-[0.16em] text-white/25 transition hover:text-white/70"
          />
        </footer>
      </main>

      <SelectionBar
        visible={selectedOrder.length > 0 && tab === "selection"}
        selectedCount={selectedOrder.length}
        includedLimit={includedLimit}
        extrasCount={extraSelected.length}
        extrasTotal={extrasTotal}
        onCheckout={() => setCheckoutOpen(true)}
      />

      {checkoutOpen ? (
        <CheckoutDrawer
          onClose={() => setCheckoutOpen(false)}
          selectedCount={selectedOrder.length}
          includedCount={includedSelected.length}
          includedLimit={includedLimit}
          extrasCount={extraSelected.length}
          extraPriceCents={extraPriceCents}
          extrasTotal={extrasTotal}
          selection={portal.selection}
          message={selectionBlockedMessage || checkoutMessage}
          promotionalText={portal.gallery.promotionalText}
          pending={hasPendingExtras}
          onSubmit={submitSelection}
          onPayExtras={startExtrasPayment}
          isSubmitting={isSubmitting}
          isPaying={isPayingExtras}
          locked={selectionDisabled}
          disabled={!selectionPhotos.length}
        />
      ) : null}

      {activePhoto ? (
        <Lightbox
          photo={activePhoto}
          selected={selectedSet.has(activePhoto.id)}
          kind={selectionKind(activePhoto.id)}
          locked={selectionDisabled}
          onToggle={() => toggleSelected(activePhoto.id)}
          onClose={() => setLightboxIndex(null)}
          onPrevious={() => moveLightbox(-1)}
          onNext={() => moveLightbox(1)}
        />
      ) : null}
    </div>
  );
};

const MiniMetric = ({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) => (
  <div className="rounded-2xl border border-white/8 bg-white/[0.035] px-3 py-3 text-center">
    <p className="text-[8px] font-black uppercase tracking-[0.16em] text-white/28">{label}</p>
    <p className="mt-1 truncate text-sm font-black" style={{ color: accent ? ACCENT : "#fff" }}>
      {value}
    </p>
  </div>
);

const SelectionGallery = ({
  photos,
  selectedSet,
  selectionKind,
  onToggle,
  onOpen,
  locked,
}: {
  photos: PortalPhoto[];
  selectedSet: Set<number>;
  selectionKind: (photoId: number) => "included" | "extra" | null;
  onToggle: (photoId: number) => void;
  onOpen: (index: number) => void;
  locked: boolean;
}) => {
  if (!photos.length) {
    return (
      <div className="rounded-[32px] border border-white/8 bg-white/[0.03] py-24 text-center text-white/35">
        <ImageIcon className="mx-auto mb-4 text-white/18" size={34} />
        Nenhuma foto para mostrar neste filtro.
      </div>
    );
  }

  return (
    <div className="columns-1 gap-5 space-y-5 sm:columns-2 lg:columns-3 2xl:columns-4">
      {photos.map((photo, index) => {
        const selected = selectedSet.has(photo.id);
        const kind = selectionKind(photo.id);
        return (
          <article
            key={photo.id}
            className={`group relative mb-5 break-inside-avoid overflow-hidden rounded-[28px] border bg-white/[0.035] transition duration-500 ${
              selected ? "border-[rgba(201,255,58,0.75)] shadow-[0_0_0_1px_rgba(201,255,58,0.35),0_26px_80px_rgba(0,0,0,0.45)]" : "border-white/8 hover:border-white/22"
            }`}
          >
            <button type="button" onClick={() => onOpen(index)} className="block w-full cursor-zoom-in overflow-hidden text-left">
              <PortalPreviewImage
                src={withWidth(photo.previewUrl, 380)}
                alt={photoLabel(photo)}
                className="h-auto w-full object-cover transition duration-700 group-hover:scale-[1.035]"
              />
            </button>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/75">{photoLabel(photo)}</p>
                  {kind ? (
                    <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em]" style={{ color: kind === "extra" ? ACCENT : "rgba(255,255,255,.55)" }}>
                      {kind === "extra" ? "Foto extra" : "Inclusa no pacote"}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={locked}
              onClick={() => onToggle(photo.id)}
              className={`absolute right-4 top-4 flex h-12 w-12 items-center justify-center rounded-full border text-black shadow-2xl transition ${
                selected
                  ? "border-transparent bg-[var(--accent)] opacity-100"
                  : "border-white/15 bg-black/30 text-white opacity-100 backdrop-blur-md hover:bg-white hover:text-black md:opacity-0 md:group-hover:opacity-100"
              } disabled:cursor-not-allowed disabled:opacity-45`}
              style={{ ["--accent" as string]: ACCENT }}
              aria-label={selected ? "Remover foto da selecao" : "Selecionar foto"}
            >
              {selected ? <Check size={18} /> : <Sparkles size={17} />}
            </button>
          </article>
        );
      })}
    </div>
  );
};

const FinalGallery = ({
  gallery,
  photos,
  onRefresh,
  onDownloadZip,
  isDownloadingZip,
}: {
  gallery: PortalState["gallery"];
  photos: PortalPhoto[];
  onRefresh: () => void;
  onDownloadZip: () => void;
  isDownloadingZip: boolean;
}) => (
  <section className="rounded-[32px] border border-white/8 bg-white/[0.03] p-5 md:p-6">
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div>
        <h2 className="text-2xl font-black uppercase italic">Galeria final</h2>
        <p className="mt-2 text-sm text-white/42">
          {gallery.finalDownloadEnabled
            ? "Suas fotos finais estao disponiveis para download em alta resolucao."
            : "O download sera liberado pela Mayra quando a galeria final estiver pronta."}
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {gallery.finalDownloadEnabled && photos.some((photo) => photo.canDownload) ? (
          <Button onClick={onDownloadZip} disabled={isDownloadingZip} className="h-11 rounded-full bg-white px-5 text-black hover:bg-[#eaff9a]">
            {isDownloadingZip ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Download size={16} className="mr-2" />}
            {isDownloadingZip ? "Preparando ZIP..." : "Baixar todas em ZIP"}
          </Button>
        ) : null}
        <Button variant="outline" onClick={onRefresh} className="h-11 rounded-full border-white/10 bg-white/[0.035] text-white hover:bg-white/10">
          <RefreshCw size={16} className="mr-2" />
          Atualizar
        </Button>
      </div>
    </div>

    {photos.length ? (
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {photos.map((photo) => (
          <div key={photo.id} className="overflow-hidden rounded-[28px] border border-white/8 bg-black/25">
            <PortalPreviewImage src={withWidth(photo.previewUrl, 520)} alt={photoLabel(photo)} className="aspect-[4/5] w-full object-cover" placeholderClassName="flex aspect-[4/5] w-full items-center justify-center bg-white/[0.035] px-4 text-center text-[10px] font-black uppercase tracking-[0.18em] text-white/35" />
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate text-[10px] font-black uppercase tracking-[0.18em] text-white/70" title={photoLabel(photo)}>
                  {photoLabel(photo)}
                </p>
                <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Alta resolucao</p>
              </div>
              {photo.canDownload && photo.downloadUrl ? (
                <Button asChild className="h-11 shrink-0 rounded-full bg-white px-5 text-black hover:bg-[#eaff9a]">
                  <a href={photo.downloadUrl} download={photo.fileName || undefined}>
                    <Download size={16} className="mr-2" />
                    Baixar
                  </a>
                </Button>
              ) : (
                <Badge className="rounded-full border border-amber-300/15 bg-amber-300/10 text-amber-100">Bloqueado</Badge>
              )}
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div className="rounded-[28px] border border-white/8 bg-black/20 py-20 text-center text-white/35">
        A entrega final ainda nao foi publicada.
      </div>
    )}
  </section>
);

const CheckoutPanel = ({
  selectedCount,
  includedCount,
  includedLimit,
  extrasCount,
  extraPriceCents,
  extrasTotal,
  selection,
  message,
  promotionalText,
  pending,
  onSubmit,
  onPayExtras,
  isSubmitting,
  isPaying,
  locked,
  disabled,
}: CheckoutProps) => (
  <div className="rounded-[28px] border border-white/8 bg-[#111]/80 p-5 shadow-[0_26px_80px_rgba(0,0,0,0.35)]">
    <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/32">Resumo</p>
    <div className="mt-5 space-y-4">
      <SummaryRow label="Selecionadas" value={`${selectedCount} fotos`} />
      <SummaryRow label="Inclusas" value={`${includedCount}/${includedLimit}`} />
      <SummaryRow label={`Extras (${extrasCount} x ${formatMoney(extraPriceCents)})`} value={formatMoney(extrasTotal)} accent={extrasTotal > 0} />
    </div>
    {selection ? (
      <div className="mt-5 rounded-2xl border border-white/8 bg-black/25 p-4 text-xs leading-6 text-white/50">
        Selecao recebida. {selection.payment ? `Pagamento dos extras: ${selection.payment.status}.` : "Sem pagamento extra necessario."}
      </div>
    ) : null}
    {pending || message ? (
      <div className="mt-4 rounded-2xl border border-[rgba(201,255,58,0.2)] bg-[rgba(201,255,58,0.06)] p-4 text-xs leading-6 text-white/58">
        {message || "Pagamento pendente. Os extras so entram como pagos apos confirmacao segura."}
      </div>
    ) : null}
    {promotionalText ? (
      <div className="mt-4 rounded-2xl border border-[#c9ff3a]/20 bg-[#c9ff3a]/10 p-4 text-xs font-semibold leading-6 text-[#eaff9a]">
        {promotionalText}
      </div>
    ) : null}
    {pending ? (
      <Button
        onClick={onPayExtras}
        disabled={isPaying || disabled}
        className="mt-5 h-14 w-full rounded-2xl bg-[var(--accent)] text-[11px] font-black uppercase tracking-[0.18em] text-black hover:bg-[#eaff9a]"
        style={{ ["--accent" as string]: ACCENT }}
      >
        {isPaying ? <Loader2 className="mr-2 animate-spin" size={18} /> : <ShoppingCart className="mr-2" size={18} />}
        Pagar extras
      </Button>
    ) : null}
    <Button
      onClick={onSubmit}
      disabled={isSubmitting || locked || disabled}
      className={`${pending ? "mt-3" : "mt-5"} h-14 w-full rounded-2xl bg-white text-[11px] font-black uppercase tracking-[0.18em] text-black hover:bg-[#eaff9a]`}
    >
      {isSubmitting ? <Loader2 className="mr-2 animate-spin" size={18} /> : extrasTotal > 0 ? <ShoppingCart className="mr-2" size={18} /> : <Send className="mr-2" size={18} />}
      {locked ? "Selecao recebida" : extrasTotal > 0 ? "Atualizar selecao" : "Enviar selecao"}
    </Button>
  </div>
);

type CheckoutProps = {
  selectedCount: number;
  includedCount: number;
  includedLimit: number;
  extrasCount: number;
  extraPriceCents: number;
  extrasTotal: number;
  selection: PortalState["selection"];
  message: string | null;
  promotionalText?: string | null;
  pending: boolean;
  onSubmit: () => void;
  onPayExtras: () => void;
  isSubmitting: boolean;
  isPaying: boolean;
  locked: boolean;
  disabled: boolean;
};

const CheckoutDrawer = ({ onClose, ...props }: CheckoutProps & { onClose: () => void }) => (
  <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xl">
    <button type="button" className="absolute inset-0 cursor-default" onClick={onClose} aria-label="Fechar resumo" />
    <motion.aside
      initial={{ x: 420 }}
      animate={{ x: 0 }}
      exit={{ x: 420 }}
      className="absolute bottom-0 right-0 top-0 w-full max-w-md overflow-y-auto border-l border-white/10 bg-[#0b0b0b] p-5 text-white shadow-2xl custom-scrollbar mobile-safe-bottom sm:p-6"
    >
      <div className="mb-8 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">Instrucoes</p>
          <h2 className="mt-2 text-3xl font-black uppercase italic">Selecao</h2>
        </div>
        <button type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/5 text-white/60 hover:bg-white/10 hover:text-white">
          <X size={20} />
        </button>
      </div>
      <InstructionsPanel includedLimit={props.includedLimit} extraPriceCents={props.extraPriceCents} />
      <CheckoutPanel {...props} />
      <p className="mt-5 text-xs leading-6 text-white/35">
        Se houver fotos extras, a selecao fica registrada e o pagamento aparece como pendente ate a confirmacao segura. Depois disso, a Mayra segue com a edicao.
      </p>
    </motion.aside>
  </div>
);

const InstructionsPanel = ({ includedLimit, extraPriceCents }: { includedLimit: number; extraPriceCents: number }) => (
  <section className="mb-5 rounded-[28px] border border-white/8 bg-white/[0.035] p-5">
    <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/32">Como escolher</p>
    <div className="mt-5 space-y-4">
      <InstructionStep number="01" text="Clique em uma foto para ver maior. Use o botao de selecao para marcar ou remover." />
      <InstructionStep number="02" text={`Seu pacote inclui ${includedLimit} fotos. Enquanto estiver dentro desse limite, nada extra sera cobrado.`} />
      <InstructionStep number="03" text={`Passando do limite, cada foto adicional entra como extra no valor de ${formatMoney(extraPriceCents)}.`} />
      <InstructionStep number="04" text="Escreva preferencias de edicao no campo de observacoes antes de enviar." />
      <InstructionStep number="05" text="Ao enviar, a selecao vai para a Mayra. A entrega final aparece neste mesmo link quando for publicada." />
    </div>
  </section>
);

const InstructionStep = ({ number, text }: { number: string; text: string }) => (
  <div className="grid grid-cols-[2.25rem_1fr] gap-3">
    <span className="pt-0.5 text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: ACCENT }}>
      {number}
    </span>
    <p className="text-xs leading-6 text-white/58">{text}</p>
  </div>
);

const SummaryRow = ({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) => (
  <div className="flex items-end justify-between gap-4 border-b border-white/8 pb-3">
    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-white/35">{label}</span>
    <span className="text-lg font-black" style={{ color: accent ? ACCENT : "#fff" }}>
      {value}
    </span>
  </div>
);

const SelectionBar = ({
  visible,
  selectedCount,
  includedLimit,
  extrasCount,
  extrasTotal,
  onCheckout,
}: {
  visible: boolean;
  selectedCount: number;
  includedLimit: number;
  extrasCount: number;
  extrasTotal: number;
  onCheckout: () => void;
}) => (
  <div
    className={`fixed bottom-4 left-1/2 z-50 w-[calc(100%-1rem)] max-w-3xl -translate-x-1/2 rounded-[26px] border border-white/10 bg-white px-3 py-3 text-black shadow-[0_24px_90px_rgba(0,0,0,0.45)] transition duration-500 mobile-safe-bottom sm:bottom-5 sm:w-[calc(100%-2rem)] sm:rounded-full md:px-6 ${
      visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-16 opacity-0"
    }`}
  >
    <div className="flex items-center justify-between gap-3 sm:gap-4">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black text-white">
          <Check size={17} />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-black/45">Selecionadas</p>
          <p className="truncate text-xs font-black sm:text-sm">
            {selectedCount}/{includedLimit} fotos · {extrasCount} extras · {formatMoney(extrasTotal)}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onCheckout}
        className="flex h-11 shrink-0 items-center rounded-full bg-black px-4 text-[10px] font-black uppercase tracking-[0.14em] text-white transition hover:scale-[1.02] sm:px-5 sm:tracking-[0.16em]"
      >
        Concluir
        <ChevronRight size={15} className="ml-2" />
      </button>
    </div>
  </div>
);

const Lightbox = ({
  photo,
  selected,
  kind,
  locked,
  onToggle,
  onClose,
  onPrevious,
  onNext,
}: {
  photo: PortalPhoto;
  selected: boolean;
  kind: "included" | "extra" | null;
  locked: boolean;
  onToggle: () => void;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
}) => (
  <div className="fixed inset-0 z-[80] bg-[#050505] text-white">
    <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-5 pb-5 pt-[calc(1.25rem+var(--safe-area-top))]">
      <button type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/8 text-white/70 backdrop-blur hover:bg-white/14 hover:text-white">
        <X size={22} />
      </button>
      <div className="rounded-full border border-white/10 bg-black/35 px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/55 backdrop-blur">
        {photoLabel(photo)}
      </div>
    </div>

    <button type="button" onClick={onPrevious} className="absolute left-4 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/8 text-white/70 hover:bg-white/14 md:flex">
      <ChevronLeft size={24} />
    </button>
    <button type="button" onClick={onNext} className="absolute right-4 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/8 text-white/70 hover:bg-white/14 md:flex">
      <ChevronRight size={24} />
    </button>

    <div className="grid h-dvh grid-rows-[1fr_auto] md:grid-cols-[1fr_360px] md:grid-rows-1">
      <div className="flex min-h-0 items-center justify-center p-3 pt-[calc(5rem+var(--safe-area-top))] md:p-12">
        <PortalPreviewImage src={withWidth(photo.previewUrl, 1600)} alt={photoLabel(photo)} className="max-h-full max-w-full object-contain shadow-2xl" placeholderClassName="flex min-h-[320px] w-full max-w-2xl items-center justify-center bg-white/[0.035] px-4 text-center text-[10px] font-black uppercase tracking-[0.18em] text-white/35" allowRetry />
      </div>
      <aside className="max-h-[46dvh] overflow-y-auto border-t border-white/10 bg-white/[0.035] p-5 backdrop-blur-xl mobile-safe-bottom md:max-h-none md:border-l md:border-t-0 md:p-8">
        <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">Referencia</p>
        <h2 className="mt-3 text-3xl font-black uppercase italic">{photoLabel(photo)}</h2>
        <div className="mt-8 space-y-4">
          <SummaryRow label="Status" value={selected ? (kind === "extra" ? "Extra" : "Inclusa") : "Nao selecionada"} accent={kind === "extra"} />
          <p className="text-sm leading-7 text-white/42">
            Ao selecionar, esta imagem entra na lista enviada para a edicao final. Provas nao liberam download em alta resolucao.
          </p>
        </div>
        <Button
          onClick={onToggle}
          disabled={locked}
          className={`mt-8 h-14 w-full rounded-2xl text-[10px] font-black uppercase tracking-[0.18em] ${
            selected ? "border border-red-400/20 bg-red-500/10 text-red-200 hover:bg-red-500/15" : "bg-white text-black hover:bg-[#eaff9a]"
          }`}
        >
          {selected ? <X size={17} className="mr-2" /> : <Check size={17} className="mr-2" />}
          {selected ? "Remover da selecao" : "Selecionar foto"}
        </Button>
        <div className="mt-4 grid grid-cols-2 gap-3 md:hidden">
          <Button variant="outline" onClick={onPrevious} className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <ArrowLeft size={16} className="mr-2" />
            Anterior
          </Button>
          <Button variant="outline" onClick={onNext} className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            Proxima
            <ArrowRight size={16} className="ml-2" />
          </Button>
        </div>
      </aside>
    </div>
  </div>
);

export default ClientPortal;
