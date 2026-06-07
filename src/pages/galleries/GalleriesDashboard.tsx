import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Archive,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Eye,
  ExternalLink,
  ImagePlus,
  Images,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { getGalleryLoginUrl, getGalleryPortalUrl } from "@/lib/galleryLinks";
import { decorateGallerySelectionRowsForDisplay, galleryFileBaseName, galleryPhotoDisplayName } from "@/lib/galleryPhotoOrdering";
import { chunkFiles, prepareUploadFiles, UPLOAD_BATCH_SIZE } from "@/lib/uploadBatches";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type GalleryFilter = "ALL" | "WAITING_SELECTION" | "SELECTION_RECEIVED" | "EXTRAS_PENDING" | "EDITING" | "FINAL_PUBLISHED" | "COMPLETED" | "ARCHIVED";

type GalleryPhoto = {
  id: number;
  url: string;
  order: number;
  sortOrder?: number | null;
  reference?: string | number | null;
  referenceNumber?: string | number | null;
  number?: string | number | null;
  favorite: boolean;
  kind: "SELECTION" | "FINAL";
  downloadable: boolean;
  originalName?: string | null;
  originalFileName?: string | null;
  filename?: string | null;
  fileName?: string | null;
  displayName?: string | null;
  createdAt?: string | null;
  previewStatus?: {
    status: string;
    message?: string | null;
    detail?: string | null;
  };
};

type Gallery = {
  id: number;
  title: string;
  accessToken: string;
  accessCode?: string | null;
  isUnlocked: boolean;
  downloadEnabled: boolean;
  phase: string;
  status: string;
  includedPhotosCount: number;
  extraPhotoPriceCents: number;
  promotionalText?: string | null;
  selectionSubmittedAt?: string | null;
  finalPublishedAt?: string | null;
  createdAt: string;
  client: { id: number; name: string; email?: string | null; phone?: string | null } | null;
  contract?: { id: number; quote?: { id: number; items?: Array<{ name: string; isSelected?: boolean }> } | null } | null;
  photos?: GalleryPhoto[];
  orders?: Array<{
    id: number;
    status: string;
    totalCents: number;
    submittedAt?: string | null;
    observations?: string | null;
    items: Array<{ id: number; photoId: number | null; name: string; unitPriceCents: number }>;
    payments: Array<{ id: number; status: string; amountCents: number }>;
  }>;
  _count?: { photos: number; orders: number };
};

type GalleryOrder = NonNullable<Gallery["orders"]>[number];
type GalleryOrderItem = GalleryOrder["items"][number];
type SelectedPhotoRow = {
  item: GalleryOrderItem;
  photo: GalleryPhoto | null;
  selectionIndex: number;
  displayName: string;
  isExtra: boolean;
  displayUnitPriceCents: number;
  selectedAt?: string | null;
};

type ClientOption = { id: number; name: string; email?: string | null };

const filterLabels: Record<GalleryFilter, string> = {
  ALL: "Todas",
  WAITING_SELECTION: "Aguardando seleção",
  SELECTION_RECEIVED: "Seleção recebida",
  EXTRAS_PENDING: "Extras pendentes",
  EDITING: "Em edição",
  FINAL_PUBLISHED: "Final publicada",
  COMPLETED: "Finalizada",
  ARCHIVED: "Arquivadas",
};

const statusLabel: Record<string, string> = {
  DRAFT: "Aguardando envio",
  SENT: "Aguardando seleção",
  VIEWED: "Aguardando seleção",
  SELECTION_STARTED: "Seleção iniciada",
  SELECTION_SUBMITTED: "Seleção recebida",
  EXTRA_PAYMENT_PENDING: "Extras pendentes",
  EXTRA_PAYMENT_PAID: "Extras pagos",
  READY_FOR_EDITING: "Aguardando edição",
  FINAL_PUBLISHED: "Final publicada",
  FINAL_VIEWED: "Final visualizada",
  FINAL_DOWNLOADED: "Download iniciado",
  COMPLETED: "Finalizada",
  ARCHIVED: "Arquivada",
};

const statusClass = (status: string) => {
  if (["FINAL_PUBLISHED", "FINAL_VIEWED", "FINAL_DOWNLOADED", "COMPLETED"].includes(status)) return "border-emerald-300/20 bg-emerald-300/10 text-emerald-100";
  if (["EXTRA_PAYMENT_PENDING"].includes(status)) return "border-amber-300/20 bg-amber-300/10 text-amber-100";
  if (["SELECTION_SUBMITTED", "EXTRA_PAYMENT_PAID", "READY_FOR_EDITING"].includes(status)) return "border-[#f3b8c8]/25 bg-[#f3b8c8]/10 text-[#f3b8c8]";
  if (status === "ARCHIVED") return "border-white/10 bg-white/5 text-white/35";
  return "border-white/10 bg-white/[0.045] text-white/58";
};

const formatMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const centsToMoneyInput = (cents: number) => ((Math.max(0, Number(cents) || 0) / 100).toFixed(2)).replace(".", ",");
const moneyInputToCents = (value: string) => {
  const normalized = String(value || "").replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
};
const normalize = (value: any) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const selectedOrder = (gallery: Gallery) => (gallery.orders ?? []).find((order) => (order.items ?? []).some((item) => item.photoId)) ?? null;
const selectedCount = (gallery: Gallery) => selectedOrder(gallery)?.items?.length ?? 0;
const extraItems = (gallery: Gallery) => selectedOrder(gallery)?.items?.filter((item) => item.unitPriceCents > 0) ?? [];
const packageName = (gallery: Gallery) => gallery.contract?.quote?.items?.find((item) => item.isSelected !== false)?.name || "Pacote a confirmar";
const selectionPhotosCount = (gallery: Gallery) => (gallery.photos ?? []).filter((photo) => String(photo.kind || "SELECTION").toUpperCase() !== "FINAL").length || gallery._count?.photos || 0;
const finalPhotosCount = (gallery: Gallery) => (gallery.photos ?? []).filter((photo) => String(photo.kind || "").toUpperCase() === "FINAL").length;
const basename = galleryFileBaseName;
const photoDisplayName = (photo?: GalleryPhoto | null, item?: GalleryOrderItem | null) => galleryPhotoDisplayName(photo, item);
const photoPreviewPath = (galleryId: number, photoId: number, width = 480) => `/galleries/${galleryId}/photos/${photoId}/preview?width=${width}`;
const previewStatusMessage = (photo?: GalleryPhoto | null) => {
  const status = photo?.previewStatus?.status;
  if (!status || status === "AVAILABLE") return "";
  return photo?.previewStatus?.message || "Preview indisponível";
};
const formatDateTime = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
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

const selectedPhotoRows = (gallery: Gallery, order?: GalleryOrder | null): SelectedPhotoRow[] => {
  const photosById = new Map((gallery.photos ?? []).map((photo) => [photo.id, photo]));
  const rows = (order?.items ?? [])
    .filter((item) => item.photoId)
    .map((item, index) => {
      const photo = item.photoId ? photosById.get(item.photoId) ?? null : null;
      return {
        item,
        photo,
        selectionIndex: index + 1,
        displayName: photoDisplayName(photo, item),
        isExtra: item.unitPriceCents > 0,
        displayUnitPriceCents: Math.max(0, Number(item.unitPriceCents || 0)),
        selectedAt: order?.submittedAt || undefined,
      };
    });
  return decorateGallerySelectionRowsForDisplay(rows, {
    includedPhotosCount: gallery.includedPhotosCount,
    extraPhotoPriceCents: gallery.extraPhotoPriceCents,
  }) as SelectedPhotoRow[];
};

const selectionCopyText = (rows: SelectedPhotoRow[], paymentStatus?: string | null) => {
  if (!rows.length) return "Nenhuma seleção";
  return [
    "Fotos selecionadas:",
    ...rows.map((row) => {
      const parts = [`${row.selectionIndex}. ${row.displayName}`, row.isExtra ? "extra" : "inclusa"];
      if (row.isExtra) parts.push(formatMoney(row.displayUnitPriceCents));
      if (row.isExtra && paymentStatus) parts.push(`pagamento ${paymentStatus}`);
      return parts.join(" - ");
    }),
  ].join("\n");
};

const matchesFilter = (gallery: Gallery, filter: GalleryFilter) => {
  if (filter === "ALL") return gallery.status !== "ARCHIVED";
  if (filter === "ARCHIVED") return gallery.status === "ARCHIVED";
  if (filter === "WAITING_SELECTION") return ["SENT", "VIEWED", "SELECTION_STARTED"].includes(gallery.status);
  if (filter === "SELECTION_RECEIVED") return ["SELECTION_SUBMITTED"].includes(gallery.status);
  if (filter === "EXTRAS_PENDING") return gallery.status === "EXTRA_PAYMENT_PENDING" || (selectedOrder(gallery)?.payments ?? []).some((payment) => payment.status === "PENDING");
  if (filter === "EDITING") return ["EXTRA_PAYMENT_PAID", "READY_FOR_EDITING"].includes(gallery.status);
  if (filter === "FINAL_PUBLISHED") return ["FINAL_PUBLISHED", "FINAL_VIEWED", "FINAL_DOWNLOADED"].includes(gallery.status);
  if (filter === "COMPLETED") return gallery.status === "COMPLETED";
  return true;
};

const GalleriesDashboard = ({ view = "dashboard" }: { view?: "dashboard" | "final" | "extras" | "downloads" }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<GalleryFilter>("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [newGallery, setNewGallery] = useState({ title: "", clientId: "", includedPhotosCount: "15", extraPhotoPriceCents: "40,00", promotionalText: "" });
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    document.title = "Dashboard de Galerias | Mayra Balboni";
  }, []);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/galleries", { params: { includeArchived: "true" } });
        setGalleries(res.data.galleries ?? []);
      } catch (error) {
        console.error("Error loading gallery dashboard:", error);
        toast.error("Erro ao carregar galerias");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [refreshKey]);

  useEffect(() => {
    const loadClients = async () => {
      try {
        const res = await api.get("/clients");
        setClients(res.data.clients ?? []);
      } catch {
        setClients([]);
      }
    };
    loadClients();
  }, []);

  const selectedGallery = useMemo(() => {
    const numericId = Number(id);
    if (!Number.isFinite(numericId)) return null;
    return galleries.find((gallery) => gallery.id === numericId) ?? null;
  }, [galleries, id]);

  const filteredGalleries = useMemo(() => {
    const needle = normalize(q.trim());
    return galleries.filter((gallery) => {
      const haystack = normalize([
        gallery.title,
        gallery.client?.name,
        gallery.client?.email,
        gallery.client?.phone,
        gallery.accessCode,
        gallery.accessToken,
        packageName(gallery),
      ].join(" "));
      const viewFilter =
        view === "final"
          ? ["FINAL_PUBLISHED", "FINAL_VIEWED", "FINAL_DOWNLOADED", "COMPLETED"].includes(gallery.status)
          : view === "extras"
            ? matchesFilter(gallery, "EXTRAS_PENDING")
            : true;
      return viewFilter && matchesFilter(gallery, filter) && (!needle || haystack.includes(needle));
    });
  }, [filter, galleries, q, view]);

  const stats = useMemo(
    () => [
      { label: "Galerias aguardando envio", value: galleries.filter((gallery) => gallery.status === "DRAFT").length, icon: ImagePlus },
      { label: "Aguardando seleção da cliente", value: galleries.filter((gallery) => matchesFilter(gallery, "WAITING_SELECTION")).length, icon: Send },
      { label: "Seleções recebidas", value: galleries.filter((gallery) => matchesFilter(gallery, "SELECTION_RECEIVED")).length, icon: CheckCircle2 },
      { label: "Extras pendentes", value: galleries.filter((gallery) => matchesFilter(gallery, "EXTRAS_PENDING")).length, icon: CreditCard },
      { label: "Aguardando edição", value: galleries.filter((gallery) => matchesFilter(gallery, "EDITING")).length, icon: Sparkles },
      { label: "Galerias finais publicadas", value: galleries.filter((gallery) => matchesFilter(gallery, "FINAL_PUBLISHED")).length, icon: Download },
      { label: "Finalizadas", value: galleries.filter((gallery) => gallery.status === "COMPLETED").length, icon: Archive },
    ],
    [galleries]
  );

  const createGallery = async () => {
    const clientId = Number(newGallery.clientId);
    if (!newGallery.title.trim()) return toast.error("Informe o título da galeria.");
    if (!Number.isFinite(clientId)) return toast.error("Selecione uma cliente.");
    setIsCreating(true);
    try {
      const res = await api.post("/galleries", {
        title: newGallery.title.trim(),
        clientId,
        includedPhotosCount: Number(newGallery.includedPhotosCount) || 0,
        extraPhotoPriceCents: moneyInputToCents(newGallery.extraPhotoPriceCents) || 4000,
        promotionalText: newGallery.promotionalText.trim(),
      });
      setNewGallery({ title: "", clientId: "", includedPhotosCount: "15", extraPhotoPriceCents: "40,00", promotionalText: "" });
      setRefreshKey((key) => key + 1);
      toast.success("Galeria criada");
      if (res.data.gallery?.id) navigate(`/admin/galleries/${res.data.gallery.id}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao criar galeria");
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 pb-16">
      <section className="relative overflow-hidden rounded-[26px] border border-white/[0.07] bg-[#0b0909]/86 p-5 shadow-[0_26px_90px_rgba(0,0,0,.45)] sm:p-7">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f3b8c8]/45 to-transparent" />
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="admin-kicker">Central de galerias</p>
            <h1 className="mt-3 text-4xl font-black uppercase italic leading-none tracking-tight text-white md:text-5xl">Dashboard de Galerias</h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-white/48">
              Escolha, extras, edição, publicação final e downloads em uma área separada do admin geral.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => setRefreshKey((key) => key + 1)} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              {isLoading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <RefreshCw size={15} className="mr-2" />}
              Atualizar
            </Button>
            <Button asChild className="h-11 rounded-2xl bg-[#f3b8c8] text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffdce6]">
              <a href={getGalleryLoginUrl()} target="_blank" rel="noreferrer">
                <ExternalLink size={15} className="mr-2" />
                Portal cliente
              </a>
            </Button>
          </div>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-[22px] border border-white/[0.07] bg-white/[0.032] p-4 shadow-[0_18px_60px_rgba(0,0,0,.22)]">
              <div className="flex items-center justify-between gap-3">
                <Icon className="text-[#f3b8c8]" size={18} />
                <span className="text-3xl font-black tabular-nums text-white">{stat.value}</span>
              </div>
              <p className="mt-4 min-h-10 text-[10px] font-black uppercase leading-5 tracking-[0.16em] text-white/42">{stat.label}</p>
            </div>
          );
        })}
      </section>

      <section className="admin-panel rounded-[26px] p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr_160px_160px_auto]">
          <Input value={newGallery.title} onChange={(event) => setNewGallery((prev) => ({ ...prev, title: event.target.value }))} placeholder="Título da nova galeria" className="h-12 rounded-2xl border-white/10 bg-black/20 text-white" />
          <select value={newGallery.clientId} onChange={(event) => setNewGallery((prev) => ({ ...prev, clientId: event.target.value }))} className="h-12 rounded-2xl border border-white/10 bg-[#111] px-4 text-sm font-bold text-white">
            <option value="">Selecionar cliente</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select>
          <Input type="number" min="0" value={newGallery.includedPhotosCount} onChange={(event) => setNewGallery((prev) => ({ ...prev, includedPhotosCount: event.target.value }))} placeholder="Inclusas" className="h-12 rounded-2xl border-white/10 bg-black/20 text-white" />
          <Input inputMode="decimal" value={newGallery.extraPhotoPriceCents} onChange={(event) => setNewGallery((prev) => ({ ...prev, extraPhotoPriceCents: event.target.value }))} placeholder="Valor extra (R$)" className="h-12 rounded-2xl border-white/10 bg-black/20 text-white" />
          <Button onClick={createGallery} disabled={isCreating} className="h-12 rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
            {isCreating ? <Loader2 className="mr-2 animate-spin" size={15} /> : <ImagePlus size={15} className="mr-2" />}
            Criar
          </Button>
        </div>
        <Input value={newGallery.promotionalText} onChange={(event) => setNewGallery((prev) => ({ ...prev, promotionalText: event.target.value }))} placeholder="Texto promocional opcional. Ex.: Promoção: foto extra por R$ 20,00" className="mt-3 h-12 rounded-2xl border-white/10 bg-black/20 text-white" />
      </section>

      <section className="admin-panel rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="admin-kicker">Lista principal</p>
            <h2 className="mt-2 text-2xl font-black uppercase italic text-white">Galerias privadas</h2>
          </div>
          <div className="grid gap-3 xl:grid-cols-[360px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" size={16} />
              <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Buscar cliente, e-mail, telefone, código, ensaio ou pacote" className="h-11 rounded-2xl border-white/10 bg-black/20 pl-12 text-white placeholder:text-white/24" />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {(Object.keys(filterLabels) as GalleryFilter[]).map((key) => (
                <button key={key} type="button" onClick={() => setFilter(key)} className={cn("h-11 shrink-0 rounded-2xl border px-3 text-[10px] font-black uppercase tracking-[0.13em] transition", filter === key ? "border-[#f3b8c8]/35 bg-[#f3b8c8]/12 text-[#f3b8c8]" : "border-white/[0.07] bg-white/[0.025] text-white/45 hover:bg-white/[0.055] hover:text-white")}>
                  {filterLabels[key]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 overflow-hidden rounded-[22px] border border-white/[0.06]">
          <div className="hidden grid-cols-[1.15fr_1fr_120px_120px_120px_130px_180px] gap-4 border-b border-white/[0.06] bg-white/[0.025] px-4 py-3 text-[9px] font-black uppercase tracking-[0.16em] text-white/30 xl:grid">
            <span>Cliente/Galeria</span>
            <span>Pacote</span>
            <span>Fotos</span>
            <span>Seleção</span>
            <span>Extras</span>
            <span>Status</span>
            <span className="text-right">Ações</span>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-14"><Loader2 className="animate-spin text-white/30" size={28} /></div>
          ) : filteredGalleries.length === 0 ? (
            <div className="admin-empty m-4">Nenhuma galeria encontrada.</div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filteredGalleries.map((gallery) => (
                <GalleryRow key={gallery.id} gallery={gallery} active={selectedGallery?.id === gallery.id} onRefresh={() => setRefreshKey((key) => key + 1)} />
              ))}
            </div>
          )}
        </div>
      </section>

      {selectedGallery ? <GalleryDetail gallery={selectedGallery} onRefresh={() => setRefreshKey((key) => key + 1)} /> : id ? <div className="admin-empty">Galeria não encontrada ou ainda carregando.</div> : null}
    </motion.div>
  );
};

const GalleryRow = ({ gallery, active, onRefresh }: { gallery: Gallery; active: boolean; onRefresh: () => void }) => {
  const order = selectedOrder(gallery);
  const extras = extraItems(gallery);
  const payment = order?.payments?.[0] ?? null;

  return (
    <div className={cn("grid gap-4 p-4 transition xl:grid-cols-[1.15fr_1fr_120px_120px_120px_130px_180px] xl:items-center", active ? "bg-[#f3b8c8]/[0.055]" : "bg-black/10 hover:bg-white/[0.025]")}>
      <div className="min-w-0">
        <Link to={`/admin/galleries/${gallery.id}`} className="text-base font-black text-white transition hover:text-[#f3b8c8]">{gallery.client?.name || "Cliente"}</Link>
        <p className="mt-1 truncate text-xs font-semibold text-white/42">{gallery.title} · {gallery.accessCode || `#${gallery.id}`}</p>
      </div>
      <p className="min-w-0 truncate text-sm font-semibold text-white/66">{packageName(gallery)}</p>
      <p className="text-xs font-bold text-white/55">{gallery.includedPhotosCount} inclusas · {selectionPhotosCount(gallery)} envio</p>
      <p className="text-xs font-bold text-white/55">{selectedCount(gallery)} selecionadas</p>
      <p className="text-xs font-bold text-white/55">{extras.length} extras · {formatMoney(order?.totalCents || 0)}</p>
      <Badge className={cn("w-fit rounded-full border text-[9px] uppercase tracking-[0.12em]", statusClass(gallery.status))}>{statusLabel[gallery.status] || gallery.status}</Badge>
      <div className="flex flex-wrap justify-start gap-2 xl:justify-end">
        <Button asChild variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white" title="Abrir detalhe">
          <Link to={`/admin/galleries/${gallery.id}`}><Images size={15} /></Link>
        </Button>
        <Button onClick={() => { navigator.clipboard.writeText(getGalleryPortalUrl(gallery.accessToken)); toast.success("Link copiado"); }} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white" title="Copiar link">
          <Copy size={15} />
        </Button>
        <Button asChild variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-white/55 hover:bg-white/5 hover:text-white" title="Ver portal">
          <a href={getGalleryPortalUrl(gallery.accessToken)} target="_blank" rel="noreferrer"><ExternalLink size={15} /></a>
        </Button>
        {payment ? <Badge className="rounded-full border border-amber-300/20 bg-amber-300/10 text-[9px] uppercase tracking-[0.12em] text-amber-100">{payment.status}</Badge> : null}
        <QuickStatus gallery={gallery} onRefresh={onRefresh} />
      </div>
    </div>
  );
};

const QuickStatus = ({ gallery, onRefresh }: { gallery: Gallery; onRefresh: () => void }) => {
  const [busy, setBusy] = useState(false);
  const publishSelection = async () => {
    setBusy(true);
    try {
      await api.patch(`/galleries/${gallery.id}`, { status: "SENT", isUnlocked: true });
      toast.success("Galeria liberada");
      onRefresh();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao liberar galeria");
    } finally {
      setBusy(false);
    }
  };
  if (gallery.status !== "DRAFT") return null;
  return (
    <Button onClick={publishSelection} disabled={busy} variant="ghost" size="icon" className="h-9 w-9 rounded-xl text-[#f3b8c8] hover:bg-[#f3b8c8]/10" title="Liberar seleção para cliente">
      {busy ? <Loader2 className="animate-spin" size={15} /> : <Send size={15} />}
    </Button>
  );
};

const GalleryDetail = ({ gallery, onRefresh }: { gallery: Gallery; onRefresh: () => void }) => {
  const [details, setDetails] = useState<Gallery>(gallery);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [isExportingSelectionPdf, setIsExportingSelectionPdf] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(gallery.isUnlocked);
  const [downloadEnabled, setDownloadEnabled] = useState(gallery.downloadEnabled);
  const [includedPhotosCount, setIncludedPhotosCount] = useState(String(gallery.includedPhotosCount ?? 0));
  const [extraPhotoPriceCents, setExtraPhotoPriceCents] = useState(centsToMoneyInput(gallery.extraPhotoPriceCents ?? 4000));
  const [promotionalText, setPromotionalText] = useState(gallery.promotionalText ?? "");
  const [previewRow, setPreviewRow] = useState<SelectedPhotoRow | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get(`/galleries/${gallery.id}`);
      const next = res.data.gallery ?? gallery;
      setDetails(next);
      setIsUnlocked(next.isUnlocked);
      setDownloadEnabled(next.downloadEnabled);
      setIncludedPhotosCount(String(next.includedPhotosCount ?? 0));
      setExtraPhotoPriceCents(centsToMoneyInput(next.extraPhotoPriceCents ?? 4000));
      setPromotionalText(next.promotionalText ?? "");
    } catch (error) {
      console.error("Error loading gallery detail:", error);
      toast.error("Erro ao carregar detalhe da galeria");
    } finally {
      setIsLoading(false);
    }
  }, [gallery]);

  useEffect(() => {
    load();
  }, [load]);

  const order = selectedOrder(details);
  const extras = extraItems(details);
  const payment = order?.payments?.[0] ?? null;
  const selectionPhotos = (details.photos ?? []).filter((photo) => String(photo.kind || "SELECTION").toUpperCase() !== "FINAL");
  const finalPhotos = (details.photos ?? []).filter((photo) => String(photo.kind || "").toUpperCase() === "FINAL");
  const selectedRows = selectedPhotoRows(details, order);

  const saveGallerySettings = async () => {
    const nextIncluded = Math.max(0, Math.round(Number(includedPhotosCount) || 0));
    const nextExtra = moneyInputToCents(extraPhotoPriceCents);
    const changesSelectionMath =
      nextIncluded !== Number(details.includedPhotosCount ?? 0) ||
      nextExtra !== Number(details.extraPhotoPriceCents ?? 0);
    const hasSelection = Boolean(details.selectionSubmittedAt) || selectedCount(details) > 0;
    if (changesSelectionMath && hasSelection) {
      const ok = window.confirm("Esta galeria já tem seleção enviada. Alterar o valor da foto extra pode alterar o cálculo de extras.");
      if (!ok) return;
    }

    setIsSaving(true);
    try {
      await api.patch(`/galleries/${details.id}/settings`, {
        includedPhotosCount: nextIncluded,
        extraPhotoPriceCents: nextExtra,
        promotionalText,
        confirmSelectionChange: changesSelectionMath && hasSelection,
      });
      toast.success("Configurações da galeria atualizadas");
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao salvar configurações da galeria");
    } finally {
      setIsSaving(false);
    }
  };

  const saveAccessControls = async () => {
    setIsSaving(true);
    try {
      await api.patch(`/galleries/${details.id}`, {
        isUnlocked,
        downloadEnabled,
      });
      toast.success("Controles da galeria atualizados");
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao salvar controles da galeria");
    } finally {
      setIsSaving(false);
    }
  };

  const upload = async (files: FileList | null, kind: "SELECTION" | "FINAL") => {
    if (!files?.length) return;
    setIsUploading(true);
    let uploadedCount = 0;
    try {
      const preparedFiles = kind === "FINAL" ? Array.from(files) : await prepareUploadFiles(files, { maxDimension: 2600, quality: 0.84 });
      for (const batch of chunkFiles(preparedFiles)) {
        const form = new FormData();
        batch.forEach((file) => form.append("photos", file));
        const res = await api.post(`/galleries/${details.id}/photos/upload?kind=${kind}`, form, { headers: { "Content-Type": "multipart/form-data" } });
        uploadedCount += (res.data.photos ?? []).length;
      }
      toast.success(`${uploadedCount} foto(s) enviada(s)`);
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao enviar fotos");
    } finally {
      setIsUploading(false);
    }
  };

  const publishSelection = async () => {
    setIsSaving(true);
    try {
      await api.patch(`/galleries/${details.id}`, { status: "SENT", isUnlocked: true });
      toast.success("Galeria liberada para seleção");
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao liberar galeria");
    } finally {
      setIsSaving(false);
    }
  };

  const publishFinal = async () => {
    setIsSaving(true);
    try {
      await api.post(`/galleries/${details.id}/final/publish`);
      toast.success("Galeria final publicada");
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao publicar final");
    } finally {
      setIsSaving(false);
    }
  };

  const complete = async () => {
    setIsSaving(true);
    try {
      await api.post(`/galleries/${details.id}/complete`);
      toast.success("Galeria finalizada");
      onRefresh();
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao finalizar");
    } finally {
      setIsSaving(false);
    }
  };

  const archive = async () => {
    await api.post(`/galleries/${details.id}/archive`);
    toast.success("Galeria arquivada");
    onRefresh();
    await load();
  };

  const downloadFinalZip = async () => {
    setIsDownloadingZip(true);
    try {
      const res = await api.get(`/galleries/${details.id}/final/download.zip`, { responseType: "blob" });
      const fileName = fileNameFromDisposition(res.headers["content-disposition"]) || `mayra-balboni-galeria-final-${details.id}.zip`;
      downloadBlob(new Blob([res.data], { type: "application/zip" }), fileName);
      toast.success("Download do ZIP iniciado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao baixar ZIP final");
    } finally {
      setIsDownloadingZip(false);
    }
  };

  const exportSelectionPdf = async () => {
    if (!order) {
      toast.info("A seleção ainda não foi enviada pela cliente.");
      return;
    }
    setIsExportingSelectionPdf(true);
    try {
      const res = await api.get(`/galleries/${details.id}/selection/pdf`, { responseType: "blob" });
      const fileName = fileNameFromDisposition(res.headers["content-disposition"]) || `selecao-galeria-${details.id}.pdf`;
      downloadBlob(new Blob([res.data], { type: "application/pdf" }), fileName);
      toast.success("PDF da seleção gerado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao gerar PDF da seleção");
    } finally {
      setIsExportingSelectionPdf(false);
    }
  };

  return (
    <section className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_390px]">
      <div className="space-y-5">
        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="admin-kicker">Detalhe da galeria</p>
              <h2 className="mt-2 text-3xl font-black uppercase italic leading-tight text-white">{details.title}</h2>
              <p className="mt-3 text-sm font-semibold text-white/45">{details.client?.name || "Cliente"} · Código {details.accessCode || "sem código"}</p>
            </div>
            <Badge className={cn("w-fit rounded-full border", statusClass(details.status))}>{statusLabel[details.status] || details.status}</Badge>
          </div>
          <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <InfoBox label="Cliente" value={details.client?.name || "Cliente"} sub={[details.client?.email, details.client?.phone].filter(Boolean).join(" · ") || "Contato não informado"} />
            <InfoBox label="Pacote" value={packageName(details)} sub={details.contract?.id ? `Contrato #${details.contract.id}` : "Sem contrato vinculado"} />
            <InfoBox label="Seleção" value={`${selectedCount(details)} fotos`} sub={`${details.includedPhotosCount} inclusas · ${extras.length} extras`} />
            <InfoBox label="Extras" value={formatMoney(order?.totalCents || 0)} sub={payment ? `Pagamento ${payment.status}` : "Sem pagamento extra"} />
          </div>
        </div>

        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="admin-kicker">Uploads</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Escolha e entrega final</h3>
            </div>
            {isUploading ? <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">Enviando {UPLOAD_BATCH_SIZE} por vez</Badge> : null}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <UploadButton label="Upload escolha" tone="selection" disabled={isUploading} onFiles={(files) => upload(files, "SELECTION")} />
            <UploadButton label="Upload finais" tone="final" disabled={isUploading} onFiles={(files) => upload(files, "FINAL")} />
            <Button onClick={load} variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              <RefreshCw size={16} className="mr-2" />
              Recarregar
            </Button>
          </div>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.18em] text-white/30">Fotos privadas servidas por preview protegido no admin.</p>
        </div>

        <PhotoGrid title="Fotos para escolha" photos={selectionPhotos} galleryId={details.id} isLoading={isLoading} />
        <PhotoGrid title="Fotos finais" photos={finalPhotos} galleryId={details.id} isLoading={isLoading} />

        <div className="admin-panel rounded-[26px] p-5 sm:p-6">
          <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="admin-kicker">Seleção</p>
              <h3 className="mt-1 text-lg font-black uppercase italic text-white">Fotos selecionadas e extras</h3>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="outline"
                onClick={exportSelectionPdf}
                disabled={!order || isExportingSelectionPdf}
                title={!order ? "A cliente ainda não enviou a seleção." : "Baixar PDF da seleção"}
                className="h-10 rounded-2xl border-[#f3b8c8]/20 bg-[#f3b8c8]/10 text-[#f3b8c8] hover:bg-[#f3b8c8]/15 disabled:opacity-45"
              >
                {isExportingSelectionPdf ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Download size={14} className="mr-2" />}
                {isExportingSelectionPdf ? "Gerando PDF..." : "Exportar seleção em PDF"}
              </Button>
              <Button variant="outline" onClick={() => { navigator.clipboard.writeText(selectionCopyText(selectedRows, payment?.status)); toast.success("Seleção copiada com nomes das fotos"); }} className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                <Copy size={14} className="mr-2" />
                Copiar lista
              </Button>
            </div>
          </div>
          {order ? (
            <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="text-sm font-black text-white">Seleção #{order.id}</p>
                  <p className="mt-1 text-xs text-white/45">{order.items.length} fotos · {extras.length} extras · {formatMoney(order.totalCents)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">{order.status}</Badge>
                  {payment ? <Badge className="rounded-full border border-amber-300/20 bg-amber-300/10 text-amber-100">Pagamento {payment.status}</Badge> : null}
                </div>
              </div>
              {order.observations ? <p className="mt-4 text-sm leading-7 text-white/55">Observações: {order.observations}</p> : null}
              <div className="mt-4 max-h-[520px] space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                {selectedRows.map((row) => (
                  <div
                    key={row.item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setPreviewRow(row)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") setPreviewRow(row);
                    }}
                    className="grid w-full grid-cols-[74px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/20 p-2 text-left transition hover:border-[#f3b8c8]/25 hover:bg-white/[0.045]"
                  >
                    <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.035]">
                      {row.photo ? (
                        <AuthenticatedPreviewImage src={photoPreviewPath(details.id, row.photo.id, 220)} alt={row.displayName} className="aspect-square w-full object-cover" />
                      ) : (
                        <div className="flex aspect-square items-center justify-center text-[10px] font-black uppercase tracking-[0.14em] text-white/24">Sem foto</div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-white">{row.displayName}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge className={cn("rounded-full border text-[9px] uppercase tracking-[0.12em]", row.isExtra ? "border-amber-300/20 bg-amber-300/10 text-amber-100" : "border-emerald-300/20 bg-emerald-300/10 text-emerald-100")}>
                          {row.isExtra ? "Extra" : "Inclusa"}
                        </Badge>
                        <span className="text-[10px] font-black uppercase tracking-[0.14em] text-white/35">Seleção #{row.selectionIndex}</span>
                        {row.isExtra ? <span className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-100/80">{formatMoney(row.displayUnitPriceCents)}</span> : null}
                        {row.isExtra && payment?.status ? <span className="text-[10px] font-black uppercase tracking-[0.14em] text-white/35">Pagamento {payment.status}</span> : null}
                        {previewStatusMessage(row.photo) ? <span className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-100/80">{previewStatusMessage(row.photo)}</span> : null}
                      </div>
                      {row.selectedAt ? <p className="mt-2 text-[10px] font-semibold text-white/32">Selecionada em {formatDateTime(row.selectedAt)}</p> : null}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={(event) => {
                          event.stopPropagation();
                          navigator.clipboard.writeText(row.displayName);
                          toast.success("Nome da foto copiado");
                        }}
                        className="h-9 w-9 rounded-xl text-white/45 hover:bg-white/5 hover:text-white"
                        title="Copiar nome"
                      >
                        <Copy size={14} />
                      </Button>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl text-white/45">
                        <Eye size={15} />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="admin-empty">Nenhuma seleção recebida ainda.</div>
          )}
        </div>
      </div>

      <aside className="admin-panel h-fit rounded-[26px] p-5 2xl:sticky 2xl:top-24">
        <p className="admin-kicker">Controle da galeria</p>
        <div className="mt-4 space-y-3">
          <div className="rounded-[22px] border border-[#f3b8c8]/15 bg-[#f3b8c8]/[0.06] p-4">
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#f3b8c8]/80">Código da cliente</p>
            <p className="mt-2 text-xl font-black uppercase tracking-[0.2em] text-white">{details.accessCode || "sem código"}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button onClick={() => { navigator.clipboard.writeText(details.accessCode || ""); toast.success("Código copiado"); }} disabled={!details.accessCode} variant="outline" className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">Código</Button>
              <Button onClick={() => { navigator.clipboard.writeText(`${getGalleryLoginUrl()}\nCódigo: ${details.accessCode || ""}`); toast.success("Acesso copiado"); }} disabled={!details.accessCode} variant="outline" className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">Acesso</Button>
            </div>
          </div>

          <Button asChild variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <a href={getGalleryPortalUrl(details.accessToken)} target="_blank" rel="noreferrer">
              <ExternalLink size={14} className="mr-2" />
              Ver galeria da cliente
            </a>
          </Button>
          <Button onClick={() => { navigator.clipboard.writeText(getGalleryPortalUrl(details.accessToken)); toast.success("Link de escolha copiado"); }} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <Copy size={14} className="mr-2" />
            Copiar link de escolha
          </Button>
          <Button onClick={() => { navigator.clipboard.writeText(getGalleryPortalUrl(details.accessToken, "final")); toast.success("Link final copiado"); }} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <Copy size={14} className="mr-2" />
            Copiar link final
          </Button>

          <div className="rounded-[22px] border border-[#f3b8c8]/15 bg-[#f3b8c8]/[0.055] p-4">
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#f3b8c8]/80">Configurações da galeria</p>
            <p className="mt-2 text-xs leading-6 text-white/45">Fotos inclusas, preço por foto extra e observação valem somente para esta galeria.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div>
                <p className="mb-1 text-[9px] font-black uppercase tracking-[0.14em] text-white/35">Fotos inclusas</p>
                <Input type="number" min="0" value={includedPhotosCount} onChange={(event) => setIncludedPhotosCount(event.target.value)} className="h-11 rounded-2xl border-white/10 bg-white/[0.04] text-sm" placeholder="5" />
              </div>
              <div>
                <p className="mb-1 text-[9px] font-black uppercase tracking-[0.14em] text-white/35">Valor da foto extra</p>
                <Input inputMode="decimal" value={extraPhotoPriceCents} onChange={(event) => setExtraPhotoPriceCents(event.target.value)} className="h-11 rounded-2xl border-white/10 bg-white/[0.04] text-sm" placeholder="30,00" />
              </div>
            </div>
            <Textarea value={promotionalText} onChange={(event) => setPromotionalText(event.target.value)} className="mt-3 min-h-20 rounded-2xl border-white/10 bg-white/[0.04] text-sm" placeholder="Observação/promoção opcional. Ex.: Foto extra promocional por R$ 20,00 até domingo." />
            <Button onClick={saveGallerySettings} disabled={isSaving} className="mt-3 h-11 w-full rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
              {isSaving ? <Loader2 className="mr-2 animate-spin" size={14} /> : null}
              Salvar configurações
            </Button>
          </div>
          <ToggleLine label="Liberar portal" checked={isUnlocked} onChange={setIsUnlocked} />
          <ToggleLine label="Liberar download final" checked={downloadEnabled} onChange={setDownloadEnabled} />
          <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.025] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-white/70">Fotos finais</span>
              <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">{finalPhotos.length}</Badge>
            </div>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/32">
              Download {downloadEnabled ? "habilitado" : "bloqueado"}
            </p>
          </div>
          <Button onClick={downloadFinalZip} disabled={isDownloadingZip || finalPhotos.length === 0} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            {isDownloadingZip ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Download size={14} className="mr-2" />}
            Testar ZIP final
          </Button>
          <Button onClick={saveAccessControls} disabled={isSaving} className="h-11 w-full rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
            {isSaving ? <Loader2 className="mr-2 animate-spin" size={14} /> : null}
            Salvar controles
          </Button>
          <Button onClick={publishSelection} disabled={isSaving} variant="outline" className="h-11 w-full rounded-2xl border-[#f3b8c8]/20 bg-[#f3b8c8]/10 text-[#f3b8c8] hover:bg-[#f3b8c8]/15">
            <Send size={14} className="mr-2" />
            Liberar seleção para cliente
          </Button>
          <Button onClick={publishFinal} disabled={isSaving} className="h-11 w-full rounded-2xl bg-emerald-200 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-950 hover:bg-emerald-100">
            <Sparkles size={14} className="mr-2" />
            Publicar galeria final
          </Button>
          <Button onClick={complete} disabled={isSaving} variant="outline" className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <CheckCircle2 size={14} className="mr-2" />
            Marcar finalizada
          </Button>
          {payment ? (
            <div className="rounded-[22px] border border-white/[0.06] bg-white/[0.025] p-4">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">Pagamento de extras</p>
              <p className="mt-2 text-sm font-black text-white">{payment.status} · {formatMoney(payment.amountCents)}</p>
              <p className="mt-2 text-xs leading-6 text-white/42">A confirmação real segue os webhooks/status do provedor já existentes.</p>
            </div>
          ) : null}
          <AdminRecordActions actions={[{ label: "Arquivar", title: "Arquivar galeria?", description: "A galeria será bloqueada sem apagar fotos privadas.", onConfirm: archive }]} />
        </div>
      </aside>
      {previewRow ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl overflow-hidden rounded-[26px] border border-white/[0.08] bg-[#0b0909] shadow-[0_32px_120px_rgba(0,0,0,.65)]">
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] p-4">
              <div className="min-w-0">
                <p className="admin-kicker">Preview da seleção</p>
                <h3 className="mt-1 truncate text-xl font-black text-white">{previewRow.displayName}</h3>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setPreviewRow(null)} className="h-10 w-10 rounded-2xl text-white/55 hover:bg-white/5 hover:text-white" title="Fechar">
                <X size={18} />
              </Button>
            </div>
            <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-black">
                {previewRow.photo ? (
                  <AuthenticatedPreviewImage src={photoPreviewPath(details.id, previewRow.photo.id, 1200)} alt={previewRow.displayName} className="max-h-[72vh] w-full object-contain" placeholderClassName="flex h-[420px] items-center justify-center text-sm font-bold text-white/35" />
                ) : (
                  <div className="flex h-[420px] items-center justify-center text-sm font-bold text-white/35">Foto não encontrada no cadastro</div>
                )}
              </div>
              <div className="space-y-3">
                <InfoBox label="Arquivo" value={previewRow.displayName} sub={previewStatusMessage(previewRow.photo) || previewRow.photo?.originalName || basename(previewRow.photo?.url) || "Nome original indisponível"} />
                <InfoBox label="Status" value={previewRow.isExtra ? "Extra" : "Inclusa"} sub={previewRow.isExtra ? `${formatMoney(previewRow.displayUnitPriceCents)} · Pagamento ${payment?.status || "pendente"}` : `Seleção #${previewRow.selectionIndex}`} />
                <Button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(previewRow.displayName);
                    toast.success("Nome da foto copiado");
                  }}
                  className="h-11 w-full rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90"
                >
                  <Copy size={14} className="mr-2" />
                  Copiar nome
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};

const UploadButton = ({ label, tone, disabled, onFiles }: { label: string; tone: "selection" | "final"; disabled: boolean; onFiles: (files: FileList | null) => void }) => (
  <label className={cn("flex h-12 cursor-pointer items-center justify-center rounded-2xl border text-xs font-black uppercase tracking-[0.12em] transition", tone === "final" ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/15" : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10", disabled && "pointer-events-none opacity-50")}>
    <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={(event) => { onFiles(event.target.files); event.currentTarget.value = ""; }} className="hidden" />
    <UploadCloud size={16} className="mr-2" />
    {label}
  </label>
);

const AuthenticatedPreviewImage = ({
  src,
  alt,
  className,
  placeholderClassName = "flex aspect-square w-full items-center justify-center text-[10px] font-black uppercase tracking-[0.14em] text-white/24",
}: {
  src: string;
  alt: string;
  className?: string;
  placeholderClassName?: string;
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let nextUrl: string | null = null;
    setObjectUrl(null);
    setFailed(false);

    api
      .get(src, { responseType: "blob" })
      .then((res) => {
        if (!alive) return;
        const contentType = String(res.headers?.["content-type"] || "image/jpeg");
        const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: contentType });
        nextUrl = URL.createObjectURL(blob);
        setObjectUrl(nextUrl);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });

    return () => {
      alive = false;
      if (nextUrl) URL.revokeObjectURL(nextUrl);
    };
  }, [src]);

  if (failed) {
    return <div className={placeholderClassName}>Preview indisponível</div>;
  }
  if (!objectUrl) {
    return (
      <div className={placeholderClassName}>
        <Loader2 className="animate-spin text-white/25" size={16} />
      </div>
    );
  }
  return <img src={objectUrl} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
};

const PhotoGrid = ({ title, photos, galleryId, isLoading }: { title: string; photos: GalleryPhoto[]; galleryId: number; isLoading: boolean }) => (
  <div className="admin-panel rounded-[26px] p-5 sm:p-6">
    <div className="mb-4 flex items-center justify-between gap-4">
      <div>
        <p className="admin-kicker">{title}</p>
        <h3 className="mt-1 text-lg font-black uppercase italic text-white">{photos.length} arquivos</h3>
      </div>
    </div>
    {isLoading ? (
      <div className="flex justify-center py-10"><Loader2 className="animate-spin text-white/30" size={24} /></div>
    ) : photos.length ? (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {photos.map((photo) => (
          <div key={photo.id} className="group relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.035]">
            <AuthenticatedPreviewImage src={photoPreviewPath(galleryId, photo.id, 600)} alt={photoDisplayName(photo)} className="aspect-square w-full object-cover" />
            {previewStatusMessage(photo) ? (
              <div className="absolute inset-x-2 top-2 rounded-xl border border-amber-300/15 bg-black/75 px-2 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100">
                {previewStatusMessage(photo)}
              </div>
            ) : (
              <div className="absolute left-2 top-2 rounded-full border border-white/10 bg-black/60 px-2 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-white/65">{String(photo.kind || "SELECTION").toUpperCase() === "FINAL" ? "Final" : "Escolha"}</div>
            )}
            <div className="absolute inset-x-2 bottom-2 space-y-1">
              <div className="truncate rounded-full bg-black/70 px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-white/80">{photoDisplayName(photo)}</div>
              <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(photoDisplayName(photo));
                    toast.success("Nome da foto copiado");
                  }}
                  className="rounded-full border border-white/10 bg-black/70 px-2 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-white/70 hover:text-white"
                >
                  Copiar nome
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div className="admin-empty">Nenhuma foto neste grupo.</div>
    )}
  </div>
);

const ToggleLine = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) => (
  <div className="flex items-center justify-between rounded-[18px] border border-white/[0.06] bg-white/[0.025] px-4 py-3">
    <span className="text-xs font-bold text-white/70">{label}</span>
    <Switch checked={checked} onCheckedChange={onChange} />
  </div>
);

const InfoBox = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="rounded-[20px] border border-white/[0.06] bg-white/[0.025] p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.16em] text-white/28">{label}</p>
    <p className="mt-2 line-clamp-2 text-sm font-black text-white">{value}</p>
    <p className="mt-2 line-clamp-2 text-xs font-semibold leading-5 text-white/42">{sub}</p>
  </div>
);

export default GalleriesDashboard;
