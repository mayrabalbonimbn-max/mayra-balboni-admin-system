import { useEffect, useMemo, useState } from "react";
import api, { getApiUrl } from "@/lib/api";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Loader2, Images, ExternalLink, UploadCloud, Trash2, RefreshCw, Plus, Copy, CheckCircle2, Eye, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { chunkFiles, prepareUploadFiles, UPLOAD_BATCH_SIZE } from "@/lib/uploadBatches";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
import { getGalleryLoginUrl, getGalleryPortalUrl } from "@/lib/galleryLinks";
import { decorateGallerySelectionRowsForDisplay, galleryPhotoDisplayName } from "@/lib/galleryPhotoOrdering";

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
  client: { id: number; name: string };
  orders?: Array<{
    id: number;
    status: string;
    totalCents: number;
    submittedAt?: string | null;
    items: Array<{ id: number; photoId: number | null; name: string; unitPriceCents: number }>;
    payments: Array<{ id: number; status: string; amountCents: number }>;
  }>;
  _count?: { photos: number; orders: number };
};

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
  createdAt: string;
  originalName?: string | null;
  originalFileName?: string | null;
  filename?: string | null;
  fileName?: string | null;
  displayName?: string | null;
  downloadable?: boolean;
  previewStatus?: {
    status: string;
    message?: string | null;
    detail?: string | null;
  };
};

type GalleryOrder = NonNullable<Gallery["orders"]>[number];
type GalleryOrderItem = GalleryOrder["items"][number];
type SelectedGalleryPhotoRow = {
  item: GalleryOrderItem;
  photo: GalleryPhoto | null;
  selectionIndex: number;
  displayName: string;
  isExtra: boolean;
  displayUnitPriceCents: number;
  selectedAt?: string | null;
};

type ClientOption = { id: number; name: string; email?: string | null };

const formatMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const centsToMoneyInput = (cents: number) => ((Math.max(0, Number(cents) || 0) / 100).toFixed(2)).replace(".", ",");
const moneyInputToCents = (value: string) => {
  const normalized = String(value || "").replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
};
const publicGalleryLink = (token: string) => getGalleryPortalUrl(token);
const galleryLoginUrl = () => getGalleryLoginUrl();
const errorMessage = (error: any, fallback: string) => error?.response?.data?.message || fallback;
const galleryPhotoName = (photo?: GalleryPhoto | null, item?: GalleryOrderItem | null) => galleryPhotoDisplayName(photo, item);
const adminGalleryPreviewUrl = (galleryId: number, photoId: number, width = 480) => getApiUrl(`/galleries/${galleryId}/photos/${photoId}/preview?width=${width}`);
const previewStatusMessage = (photo?: GalleryPhoto | null) => {
  const status = photo?.previewStatus?.status;
  if (!status || status === "AVAILABLE") return "";
  return photo?.previewStatus?.message || "Preview indisponível";
};
const selectedGalleryPhotoRows = (photos: GalleryPhoto[], order?: GalleryOrder | null, gallery?: Pick<Gallery, "includedPhotosCount" | "extraPhotoPriceCents"> | null): SelectedGalleryPhotoRow[] => {
  const photosById = new Map(photos.map((photo) => [photo.id, photo]));
  const rows = (order?.items ?? [])
    .filter((item) => item.photoId)
    .map((item, index) => {
      const photo = item.photoId ? photosById.get(item.photoId) ?? null : null;
      return {
        item,
        photo,
        selectionIndex: index + 1,
        displayName: galleryPhotoName(photo, item),
        isExtra: item.unitPriceCents > 0,
        displayUnitPriceCents: Math.max(0, Number(item.unitPriceCents || 0)),
        selectedAt: order?.submittedAt || undefined,
      };
    });
  return decorateGallerySelectionRowsForDisplay(rows, {
    includedPhotosCount: gallery?.includedPhotosCount ?? rows.filter((row) => !row.isExtra).length,
    extraPhotoPriceCents: gallery?.extraPhotoPriceCents ?? Math.max(0, ...rows.map((row) => Number(row.item.unitPriceCents || 0))),
  }) as SelectedGalleryPhotoRow[];
};

const AuthenticatedPreviewImage = ({
  src,
  alt,
  className,
  placeholderClassName = "flex aspect-square w-full items-center justify-center px-3 text-center text-[10px] font-black uppercase tracking-[0.14em] text-white/25",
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
      .get(src.replace(/^\/api/, ""), { responseType: "blob" })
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

  if (failed) return <div className={placeholderClassName}>Preview indisponível</div>;
  if (!objectUrl) {
    return (
      <div className={placeholderClassName}>
        <Loader2 className="animate-spin text-white/25" size={16} />
      </div>
    );
  }
  return <img src={objectUrl} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
};
const selectedGalleryCopyText = (rows: SelectedGalleryPhotoRow[], paymentStatus?: string | null) => {
  if (!rows.length) return "Nenhuma selecao";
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
const statusLabel: Record<string, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviada",
  VIEWED: "Visualizada",
  SELECTION_SUBMITTED: "Selecao recebida",
  EXTRA_PAYMENT_PENDING: "Extras pendentes",
  EXTRA_PAYMENT_PAID: "Extras pagos",
  READY_FOR_EDITING: "Pronta para edicao",
  FINAL_PUBLISHED: "Final publicada",
  FINAL_VIEWED: "Final visualizada",
  FINAL_DOWNLOADED: "Download iniciado",
  COMPLETED: "Entregue",
};

const ClientGalleriesManager = () => {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [q, setQ] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [newGallery, setNewGallery] = useState({ title: "", clientId: "", includedPhotosCount: "15", extraPhotoPriceCents: "40,00", promotionalText: "" });
  const [isCreating, setIsCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const queryParams = useMemo(() => {
    const params: any = {};
    if (q.trim()) params.q = q.trim();
    if (showArchived) params.archived = "true";
    return params;
  }, [q, showArchived]);

  useEffect(() => {
    const fetchGalleries = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/galleries", { params: queryParams });
        setGalleries(res.data.galleries ?? []);
      } catch (error) {
        console.error("Error fetching galleries:", error);
        toast.error("Erro ao carregar galerias");
      } finally {
        setIsLoading(false);
      }
    };
    fetchGalleries();
  }, [queryParams, refreshKey]);

  useEffect(() => {
    const fetchClients = async () => {
      try {
        const res = await api.get("/clients");
        setClients(res.data.clients ?? []);
      } catch (error) {
        console.error("Error fetching clients:", error);
      }
    };
    fetchClients();
  }, []);

  const createGallery = async () => {
    const clientId = Number(newGallery.clientId);
    if (!newGallery.title.trim()) return toast.error("Informe o titulo da galeria.");
    if (!Number.isFinite(clientId)) return toast.error("Selecione uma cliente.");
    setIsCreating(true);
    try {
      await api.post("/galleries", {
        title: newGallery.title.trim(),
        clientId,
        includedPhotosCount: Number(newGallery.includedPhotosCount) || 0,
        extraPhotoPriceCents: moneyInputToCents(newGallery.extraPhotoPriceCents) || 4000,
        promotionalText: newGallery.promotionalText.trim(),
      });
      toast.success("Galeria de escolha criada");
      setNewGallery({ title: "", clientId: "", includedPhotosCount: "15", extraPhotoPriceCents: "40,00", promotionalText: "" });
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      console.error("Error creating gallery:", error);
      toast.error(errorMessage(error, "Erro ao criar galeria"));
    } finally {
      setIsCreating(false);
    }
  };

  const archiveGallery = async (galleryId: number) => {
    try {
      await api.post(`/galleries/${galleryId}/archive`);
      toast.success("Galeria arquivada");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao arquivar galeria"));
    }
  };

  const restoreGallery = async (galleryId: number) => {
    try {
      await api.post(`/galleries/${galleryId}/restore`);
      toast.success("Galeria restaurada");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao restaurar galeria"));
    }
  };

  const deleteGallery = async (galleryId: number) => {
    try {
      await api.delete(`/galleries/${galleryId}`, { data: { confirmation: "EXCLUIR" } });
      toast.success("Galeria excluída");
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast.error(errorMessage(error, "Não foi possível excluir galeria"));
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12 pb-32">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">CRM · Galleries</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">
            Escolha, extras, InfinitePay e entrega final
          </p>
        </div>

        <div className="flex flex-col md:flex-row gap-4 md:items-center">
          <div className="relative w-full md:w-80">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por cliente/título..."
              className="bg-white/5 border-white/5 h-12 rounded-2xl focus:border-white/20"
            />
          </div>

          <Button
            variant="outline"
            onClick={() => setRefreshKey((k) => k + 1)}
            className="bg-white/5 border-white/5 hover:bg-white/10 text-white h-12 rounded-2xl font-bold"
          >
            Atualizar
          </Button>
          <Button
            variant="outline"
            onClick={() => setShowArchived((value) => !value)}
            className="bg-white/5 border-white/5 hover:bg-white/10 text-white h-12 rounded-2xl font-bold"
          >
            {showArchived ? "Ver ativas" : "Ver arquivadas"}
          </Button>
        </div>
      </div>

      <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-5">
        <div className="mb-4">
          <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Nova galeria de escolha</p>
          <p className="text-sm text-white/35 mt-1">Cria um token privado unico para escolha, extras e entrega final no mesmo link.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-[1.3fr_1fr_0.5fr_0.5fr_auto] gap-3">
          <Input
            value={newGallery.title}
            onChange={(e) => setNewGallery((prev) => ({ ...prev, title: e.target.value }))}
            placeholder="Titulo da galeria"
            className="bg-white/5 border-white/5 h-12 rounded-2xl"
          />
          <select
            value={newGallery.clientId}
            onChange={(e) => setNewGallery((prev) => ({ ...prev, clientId: e.target.value }))}
            className="h-12 rounded-2xl bg-[#111] border border-white/5 px-4 text-sm font-bold text-white"
          >
            <option value="">Selecionar cliente</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.name}</option>
            ))}
          </select>
          <Input
            type="number"
            min="0"
            value={newGallery.includedPhotosCount}
            onChange={(e) => setNewGallery((prev) => ({ ...prev, includedPhotosCount: e.target.value }))}
            placeholder="Inclusas"
            className="bg-white/5 border-white/5 h-12 rounded-2xl"
          />
          <Input
            type="number"
            min="0"
            value={newGallery.extraPhotoPriceCents}
            onChange={(e) => setNewGallery((prev) => ({ ...prev, extraPhotoPriceCents: e.target.value }))}
            placeholder="Valor extra (R$)"
            className="bg-white/5 border-white/5 h-12 rounded-2xl"
          />
          <Button onClick={createGallery} disabled={isCreating} className="h-12 rounded-2xl bg-white text-black hover:bg-white/90 font-black">
            {isCreating ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} className="mr-2" />}
            Criar
          </Button>
        </div>
        <Input
          value={newGallery.promotionalText}
          onChange={(e) => setNewGallery((prev) => ({ ...prev, promotionalText: e.target.value }))}
          placeholder="Texto promocional opcional. Ex.: Promoção: foto extra por R$ 20,00"
          className="mt-3 h-12 rounded-2xl border-white/5 bg-white/5"
        />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="animate-spin text-white/20" size={32} />
        </div>
      ) : (
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-white/5">
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Galeria</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Cliente</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black">Status</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black text-right">Itens</TableHead>
                <TableHead className="text-white/30 text-[10px] uppercase tracking-[0.2em] font-black text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {galleries.map((g) => (
                <TableRow key={g.id} className="border-white/5">
                  <TableCell className="py-5">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/5 flex items-center justify-center text-white/30">
                        <Images size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{g.title}</p>
                        <p className="text-[10px] text-white/30 uppercase tracking-widest font-black">
                          #{g.id} · {new Date(g.createdAt).toLocaleDateString("pt-BR")}
                        </p>
                        <p className="mt-1 text-[10px] text-[#f4c7d7] uppercase tracking-widest font-black">
                          Login: {g.accessCode || "gerando..."}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-white/80 text-xs font-bold">{g.client?.name || "—"}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Badge className="rounded-xl border bg-white/5 text-white/70 border-white/10">
                        {statusLabel[g.status] || g.status}
                      </Badge>
                      <Badge className={`rounded-xl border ${g.isUnlocked ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20" : "bg-amber-500/10 text-amber-300 border-amber-500/20"}`}>
                        {g.isUnlocked ? "Link aberto" : "Link travado"}
                      </Badge>
                      <Badge className={`rounded-xl border ${g.downloadEnabled ? "bg-blue-500/10 text-blue-300 border-blue-500/20" : "bg-white/5 text-white/40 border-white/10"}`}>
                        {g.downloadEnabled ? "Download ON" : "Download OFF"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-white/60 text-xs font-bold">
                    {(g._count?.photos ?? 0).toString()} fotos · {(g._count?.orders ?? 0).toString()} selecoes
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        asChild
                        variant="outline"
                        className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold"
                      >
                        <a href={publicGalleryLink(g.accessToken)} target="_blank" rel="noreferrer">
                          <ExternalLink size={14} className="mr-2" />
                          Portal
                        </a>
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          navigator.clipboard.writeText(publicGalleryLink(g.accessToken));
                          toast.success("Link copiado");
                        }}
                        className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold"
                      >
                        <Copy size={14} className="mr-2" />
                        Copiar
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          navigator.clipboard.writeText(g.accessCode || "");
                          toast.success("Login da galeria copiado");
                        }}
                        disabled={!g.accessCode}
                        className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold"
                      >
                        <Copy size={14} className="mr-2" />
                        Login
                      </Button>

                      <Dialog>
                        <DialogTrigger asChild>
                          <Button variant="outline" className="h-9 rounded-xl bg-white/5 border-white/5 hover:bg-white/10 text-white text-xs font-bold">
                            Gerenciar
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[min(1120px,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-3xl border border-white/10 bg-[#0c0c0c] text-white custom-scrollbar">
                          <DialogHeader>
                            <DialogTitle>Galeria · {g.title}</DialogTitle>
                          </DialogHeader>
                          <GalleryEditor gallery={g} onChanged={() => setRefreshKey((k) => k + 1)} />
                        </DialogContent>
                      </Dialog>
                      <div className="w-44">
                        <AdminRecordActions
                          actions={[
                            g.status === "ARCHIVED"
                              ? {
                                  label: "Restaurar",
                                  title: "Restaurar galeria?",
                                  description: "A galeria voltará como rascunho.",
                                  onConfirm: () => restoreGallery(g.id),
                                }
                              : {
                                  label: "Arquivar",
                                  title: "Arquivar galeria?",
                                  description: "A galeria será ocultada/desbloqueada com segurança, sem apagar fotos finais.",
                                  onConfirm: () => archiveGallery(g.id),
                                },
                            {
                              label: "Excluir",
                              title: "Excluir galeria permanentemente?",
                              description: "Somente rascunhos sem pedidos e sem fotos finais podem ser excluídos.",
                              confirmText: "EXCLUIR",
                              tone: "danger",
                              disabled: g.status !== "DRAFT" || (g._count?.orders ?? 0) > 0,
                              disabledReason: "Galerias publicadas/finais ou com seleção/pedido devem ser arquivadas.",
                              onConfirm: () => deleteGallery(g.id),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {galleries.length === 0 ? (
                <TableRow className="border-white/5">
                  <TableCell colSpan={5} className="py-16 text-center text-white/30 text-sm italic">
                    Nenhuma galeria encontrada.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      )}
    </motion.div>
  );
};

const GalleryEditor = ({ gallery, onChanged }: { gallery: Gallery; onChanged: () => void }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [orders, setOrders] = useState<Gallery["orders"]>([]);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(gallery.isUnlocked);
  const [downloadEnabled, setDownloadEnabled] = useState<boolean>(gallery.downloadEnabled);
  const [includedPhotosCount, setIncludedPhotosCount] = useState(String(gallery.includedPhotosCount ?? 0));
  const [extraPhotoPriceCents, setExtraPhotoPriceCents] = useState(centsToMoneyInput(gallery.extraPhotoPriceCents ?? 4000));
  const [promotionalText, setPromotionalText] = useState(gallery.promotionalText ?? "");
  const [savedIncludedPhotosCount, setSavedIncludedPhotosCount] = useState(Number(gallery.includedPhotosCount ?? 0));
  const [savedExtraPhotoPriceCents, setSavedExtraPhotoPriceCents] = useState(Number(gallery.extraPhotoPriceCents ?? 4000));
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [previewRow, setPreviewRow] = useState<SelectedGalleryPhotoRow | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<GalleryPhoto | null>(null);

  const selectionPhotosCount = photos.filter((photo) => String(photo.kind || "SELECTION").toUpperCase() !== "FINAL").length;
  const finalPhotosCount = photos.filter((photo) => String(photo.kind || "").toUpperCase() === "FINAL").length;
  const isFinalPublished = ["FINAL_PUBLISHED", "FINAL_VIEWED", "FINAL_DOWNLOADED", "COMPLETED"].includes(String(gallery.status || "").toUpperCase());
  const selectedPhotoMeta = useMemo(() => {
    const map = new Map<number, { isExtra: boolean; orderId: number; selectionIndex: number }>();
    for (const order of orders ?? []) {
      selectedGalleryPhotoRows(photos, order, gallery).forEach((row) => {
        if (row.item.photoId) map.set(row.item.photoId, { isExtra: row.isExtra, orderId: order.id, selectionIndex: row.selectionIndex });
      });
    }
    return map;
  }, [gallery, orders, photos]);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await api.get(`/galleries/${gallery.id}`);
        setPhotos(res.data.gallery?.photos ?? []);
        setOrders(res.data.gallery?.orders ?? []);
        const next = res.data.gallery;
        setIncludedPhotosCount(String(next?.includedPhotosCount ?? 0));
        setExtraPhotoPriceCents(centsToMoneyInput(next?.extraPhotoPriceCents ?? 4000));
        setPromotionalText(next?.promotionalText ?? "");
        setSavedIncludedPhotosCount(Number(next?.includedPhotosCount ?? 0));
        setSavedExtraPhotoPriceCents(Number(next?.extraPhotoPriceCents ?? 4000));
      } catch (error) {
        console.error("Error loading gallery:", error);
        toast.error("Erro ao carregar galeria");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [gallery.id]);

  const saveGallerySettings = async () => {
    const nextIncluded = Math.max(0, Math.round(Number(includedPhotosCount) || 0));
    const nextExtra = moneyInputToCents(extraPhotoPriceCents);
    const changesSelectionMath = nextIncluded !== savedIncludedPhotosCount || nextExtra !== savedExtraPhotoPriceCents;
    const hasSelection = selectedPhotoMeta.size > 0 || (orders ?? []).some((order) => (order.items ?? []).some((item) => item.photoId));
    if (changesSelectionMath && hasSelection) {
      const ok = window.confirm("Esta galeria já tem seleção enviada. Alterar o valor da foto extra pode alterar o cálculo de extras.");
      if (!ok) return;
    }

    setIsSaving(true);
    try {
      const res = await api.patch(`/galleries/${gallery.id}/settings`, {
        includedPhotosCount: nextIncluded,
        extraPhotoPriceCents: nextExtra,
        promotionalText,
        confirmSelectionChange: changesSelectionMath && hasSelection,
      });
      const next = res.data.gallery;
      setSavedIncludedPhotosCount(Number(next?.includedPhotosCount ?? nextIncluded));
      setSavedExtraPhotoPriceCents(Number(next?.extraPhotoPriceCents ?? nextExtra));
      toast.success("Configurações da galeria atualizadas");
      onChanged();
      await reload();
    } catch (error: any) {
      console.error("Error saving gallery settings:", error);
      toast.error(errorMessage(error, "Erro ao salvar configurações da galeria"));
    } finally {
      setIsSaving(false);
    }
  };

  const saveAccessControls = async () => {
    setIsSaving(true);
    try {
      await api.patch(`/galleries/${gallery.id}`, {
        isUnlocked,
        downloadEnabled,
      });
      toast.success("Controles da galeria atualizados");
      onChanged();
    } catch (error) {
      console.error("Error saving gallery:", error);
      toast.error("Erro ao salvar galeria");
    } finally {
      setIsSaving(false);
    }
  };

  const upload = async (files: FileList | null, kind: "SELECTION" | "FINAL") => {
    if (!files || files.length === 0) return;
    let uploadedCount = 0;

    setIsUploading(true);
    try {
      const preparedFiles = kind === "FINAL" ? Array.from(files) : await prepareUploadFiles(files, { maxDimension: 2600, quality: 0.84 });
      const batches = chunkFiles(preparedFiles);

      for (const batch of batches) {
        const form = new FormData();
        batch.forEach((f) => form.append("photos", f));
        const res = await api.post(`/galleries/${gallery.id}/photos/upload?kind=${kind}`, form, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const uploadedPhotos = res.data.photos ?? [];
        uploadedCount += uploadedPhotos.length;
        setPhotos((prev) => [...prev, ...uploadedPhotos].sort((a, b) => a.order - b.order));
      }

      const label = kind === "FINAL" ? "finais" : "de escolha";
      toast.success(`${uploadedCount} foto(s) ${label} enviada(s)`);
      onChanged();
    } catch (error: any) {
      console.error("Error uploading photos:", error);
      const fallback = uploadedCount > 0
        ? `Erro ao enviar fotos. Foram enviadas ${uploadedCount} antes da falha.`
        : "Erro ao enviar fotos";
      toast.error(errorMessage(error, fallback));
    } finally {
      setIsUploading(false);
    }
  };

  const publishSelection = async () => {
    setIsSaving(true);
    try {
      await api.patch(`/galleries/${gallery.id}`, { status: "SENT", isUnlocked: true });
      setIsUnlocked(true);
      toast.success("Galeria liberada para a cliente");
      onChanged();
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao liberar galeria"));
    } finally {
      setIsSaving(false);
    }
  };

  const publishFinal = async () => {
    setIsSaving(true);
    try {
      await api.post(`/galleries/${gallery.id}/final/publish`);
      setDownloadEnabled(true);
      setIsUnlocked(true);
      toast.success("Entrega final publicada");
      onChanged();
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao publicar entrega final"));
    } finally {
      setIsSaving(false);
    }
  };

  const complete = async () => {
    setIsSaving(true);
    try {
      await api.post(`/galleries/${gallery.id}/complete`);
      toast.success("Galeria finalizada");
      onChanged();
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao finalizar galeria"));
    } finally {
      setIsSaving(false);
    }
  };

  const markPaymentPaid = async (paymentId: number) => {
    const reason = window.prompt("Informe o motivo/justificativa para confirmar este pagamento extra:");
    if (!reason?.trim()) {
      toast.error("Informe um motivo para confirmar o pagamento.");
      return;
    }
    setIsSaving(true);
    try {
      await api.post(`/payments/${paymentId}/mark-paid`, { reason: reason.trim() });
      toast.success("Pagamento extra confirmado");
      await reload();
      onChanged();
    } catch (error: any) {
      toast.error(errorMessage(error, "Erro ao confirmar pagamento"));
    } finally {
      setIsSaving(false);
    }
  };

  const removePhoto = async (photoId: number) => {
    const target = photos.find((photo) => photo.id === photoId);
    if (!target) return;
    const selectedMeta = selectedPhotoMeta.get(photoId);
    const isFinal = String(target?.kind || "").toUpperCase() === "FINAL";
    const confirmSelected = selectedMeta
      ? window.confirm("Esta foto já foi selecionada pela cliente. Remover pode alterar a seleção. Deseja continuar?")
      : true;
    if (!confirmSelected) {
      toast.info("Remoção cancelada");
      return;
    }
    const confirmFinal = isFinal || isFinalPublished
      ? window.prompt("Foto final ou galeria publicada: digite REMOVER FOTO FINAL para confirmar.") === "REMOVER FOTO FINAL"
      : true;
    if (!confirmFinal) {
      toast.info("Remoção cancelada");
      return;
    }
    if (!window.confirm("Remover esta foto da galeria? O arquivo físico será preservado.")) {
      toast.info("Exclusão cancelada");
      return;
    }
    setIsSaving(true);
    try {
      await api.delete(`/galleries/${gallery.id}/photos/${photoId}`, {
        data: {
          confirmSelected: Boolean(selectedMeta),
          confirmFinal: Boolean(isFinal || isFinalPublished),
        },
      });
      toast.success("Foto removida da galeria.");
      await reload();
      onChanged();
    } catch (error: any) {
      console.error("Error deleting photo:", error);
      toast.error(errorMessage(error, "Erro ao remover foto"));
    } finally {
      setIsSaving(false);
    }
  };

  const removeAllPhotos = async () => {
    if (!photos.length) return;
    if (isFinalPublished) {
      toast.error("Galeria final publicada/finalizada não permite remoção total. Arquive ou cancele a galeria antes.");
      return;
    }
    const hasSelection = selectedPhotoMeta.size > 0 || (orders ?? []).some((order) => (order.items ?? []).some((item) => item.photoId));
    if (hasSelection && !window.confirm("Esta galeria já tem seleção da cliente. Remover todas as fotos irá invalidar a seleção. Deseja continuar?")) {
      toast.info("Remoção cancelada");
      return;
    }
    const confirmationText = window.prompt(
      "Você tem certeza que deseja remover todas as fotos desta galeria? Essa ação removerá as fotos da visualização da cliente, da seleção e dos downloads.\n\nDigite REMOVER TODAS para confirmar."
    );
    if (confirmationText !== "REMOVER TODAS") {
      toast.info("Remoção cancelada");
      return;
    }

    setIsSaving(true);
    try {
      const res = await api.post(`/galleries/${gallery.id}/photos/remove-all`, {
        confirmationText,
        confirmSelectionInvalidation: hasSelection,
      });
      setPhotos(res.data.gallery?.photos ?? []);
      setOrders(res.data.gallery?.orders ?? []);
      toast.success("Todas as fotos foram removidas da galeria.");
      onChanged();
    } catch (error: any) {
      console.error("Error removing all photos:", error);
      toast.error(errorMessage(error, "Erro ao remover todas as fotos"));
      await reload();
    }
    finally {
      setIsSaving(false);
    }
  };

  const reload = async () => {
    setIsLoading(true);
    try {
      const res = await api.get(`/galleries/${gallery.id}`);
      setPhotos(res.data.gallery?.photos ?? []);
      setOrders(res.data.gallery?.orders ?? []);
      const next = res.data.gallery;
      setIncludedPhotosCount(String(next?.includedPhotosCount ?? 0));
      setExtraPhotoPriceCents(centsToMoneyInput(next?.extraPhotoPriceCents ?? 4000));
      setPromotionalText(next?.promotionalText ?? "");
      setSavedIncludedPhotosCount(Number(next?.includedPhotosCount ?? 0));
      setSavedExtraPhotoPriceCents(Number(next?.extraPhotoPriceCents ?? 4000));
    } catch (error) {
      console.error("Error reloading gallery:", error);
      toast.error("Erro ao recarregar galeria");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-3xl bg-white/5 border border-white/5 space-y-3">
          <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Controle</p>
          <div className="rounded-2xl border border-white/8 bg-black/20 p-4">
            <p className="text-[10px] uppercase tracking-[0.18em] font-black text-white/30">Status</p>
            <p className="mt-2 text-sm font-black text-white">{statusLabel[gallery.status] || gallery.status}</p>
            <p className="mt-1 text-xs text-white/35">
              {selectionPhotosCount} escolha · {finalPhotosCount} finais · extra {formatMoney(moneyInputToCents(extraPhotoPriceCents))}
            </p>
          </div>
          <div className="rounded-2xl border border-[#f4c7d7]/15 bg-[#f4c7d7]/5 p-4">
            <p className="text-[10px] uppercase tracking-[0.18em] font-black text-[#f4c7d7]/70">Login da cliente</p>
            <p className="mt-2 text-lg font-black uppercase tracking-widest text-white">{gallery.accessCode || "sem codigo"}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(gallery.accessCode || "");
                  toast.success("Login copiado");
                }}
                disabled={!gallery.accessCode}
                className="h-9 rounded-xl bg-white/5 border-white/10 text-white hover:bg-white/10 text-[10px] font-black uppercase tracking-widest"
              >
                Login
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(`${galleryLoginUrl()}\nLogin: ${gallery.accessCode || ""}`);
                  toast.success("Acesso copiado");
                }}
                disabled={!gallery.accessCode}
                className="h-9 rounded-xl bg-white/5 border-white/10 text-white hover:bg-white/10 text-[10px] font-black uppercase tracking-widest"
              >
                Acesso
              </Button>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/35">Configurações da galeria</p>
            <p className="mt-1 text-xs leading-5 text-white/35">Esses valores valem só para esta galeria e aparecem no portal da cliente.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div>
                <p className="mb-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/30">Fotos inclusas</p>
                <Input
                  type="number"
                  min="0"
                  value={includedPhotosCount}
                  onChange={(e) => setIncludedPhotosCount(e.target.value)}
                  className="bg-white/5 border-white/5 h-11 rounded-2xl text-xs"
                  placeholder="5"
                />
              </div>
              <div>
                <p className="mb-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/30">Valor da foto extra</p>
                <Input
                  inputMode="decimal"
                  value={extraPhotoPriceCents}
                  onChange={(e) => setExtraPhotoPriceCents(e.target.value)}
                  className="bg-white/5 border-white/5 h-11 rounded-2xl text-xs"
                  placeholder="30,00"
                />
              </div>
            </div>
            <Textarea
              value={promotionalText}
              onChange={(e) => setPromotionalText(e.target.value)}
              className="mt-3 min-h-20 rounded-2xl border-white/5 bg-white/5 text-xs"
              placeholder="Observação/promoção opcional. Ex.: Foto extra promocional por R$ 20,00 até domingo."
            />
            <Button onClick={saveGallerySettings} disabled={isSaving} className="mt-3 w-full bg-white text-black hover:bg-white/90 h-12 rounded-2xl font-bold">
              {isSaving ? <Loader2 className="mr-2 animate-spin" size={18} /> : null}
              Salvar configurações
            </Button>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white/70">Liberar</span>
            <Switch checked={isUnlocked} onCheckedChange={setIsUnlocked} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white/70">Download</span>
            <Switch checked={downloadEnabled} onCheckedChange={setDownloadEnabled} />
          </div>
          <Button onClick={saveAccessControls} disabled={isSaving} className="w-full bg-white/5 border border-white/10 text-white hover:bg-white/10 h-12 rounded-2xl font-bold">
            {isSaving ? <Loader2 className="mr-2 animate-spin" size={18} /> : null}
            Salvar controles
          </Button>
          <Button onClick={publishSelection} disabled={isSaving} variant="outline" className="w-full bg-white/5 border-white/10 hover:bg-white/10 text-white h-12 rounded-2xl font-bold">
            Liberar seleção para cliente
          </Button>
        </div>

        <div className="p-5 rounded-3xl bg-white/5 border border-white/5 space-y-3 md:col-span-2">
          <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Upload</p>
          <div className="flex flex-col md:flex-row gap-3 md:items-center">
            <label className="flex-1">
              <input
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  void upload(e.target.files, "SELECTION");
                  e.currentTarget.value = "";
                }}
                className="hidden"
              />
              <div className="h-12 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-all flex items-center justify-center cursor-pointer font-bold text-xs uppercase tracking-widest text-white/80">
                <UploadCloud size={16} className="mr-2" />
                Fotos de escolha
              </div>
            </label>
            <label className="flex-1">
              <input
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  void upload(e.target.files, "FINAL");
                  e.currentTarget.value = "";
                }}
                className="hidden"
              />
              <div className="h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/15 transition-all flex items-center justify-center cursor-pointer font-bold text-xs uppercase tracking-widest text-emerald-200">
                <UploadCloud size={16} className="mr-2" />
                Fotos finais
              </div>
            </label>
            <Button
              variant="outline"
              onClick={reload}
              className="h-12 rounded-2xl bg-white/5 border-white/10 hover:bg-white/10 text-white font-bold"
            >
              <RefreshCw size={16} className="mr-2" />
              Recarregar
            </Button>
            {isUploading ? (
              <div className="h-12 px-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3 text-white/60 font-bold text-xs">
                <Loader2 className="animate-spin" size={16} />
                Otimizando e enviando {UPLOAD_BATCH_SIZE} por vez...
              </div>
            ) : null}
          </div>
          <div className="text-[10px] text-white/30 uppercase tracking-widest font-black">
            As fotos desta galeria ficam privadas e são servidas via preview no portal.
          </div>
          <div className="flex flex-col md:flex-row gap-3">
            <Button onClick={publishFinal} disabled={isSaving} className="bg-emerald-200 text-emerald-950 hover:bg-emerald-100 h-11 rounded-2xl font-black">
              <CheckCircle2 size={16} className="mr-2" />
              Publicar entrega final
            </Button>
            <Button onClick={complete} disabled={isSaving} variant="outline" className="bg-white/5 border-white/10 hover:bg-white/10 text-white h-11 rounded-2xl font-bold">
              Marcar finalizada
            </Button>
          </div>
        </div>
      </div>

      <div className="p-5 rounded-3xl bg-white/5 border border-white/5">
        <div className="flex items-center justify-between mb-4">
          <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Selecao recebida e extras</p>
          <Button
            variant="outline"
            onClick={() => {
              const latest = orders?.[0];
              const text = selectedGalleryCopyText(selectedGalleryPhotoRows(photos, latest, gallery), latest?.payments?.[0]?.status);
              navigator.clipboard.writeText(text);
              toast.success("Lista copiada");
            }}
            className="h-9 rounded-xl bg-white/5 border-white/10 text-white hover:bg-white/10 text-xs font-bold"
          >
            <Copy size={14} className="mr-2" />
            Copiar lista
          </Button>
        </div>
        {orders?.length ? (
          <div className="space-y-3">
            {orders.slice(0, 3).map((order) => {
              const extras = order.items.filter((item) => item.unitPriceCents > 0);
              const included = order.items.filter((item) => item.unitPriceCents === 0);
              const payment = order.payments?.[0];
              const rows = selectedGalleryPhotoRows(photos, order, gallery);
              return (
                <div key={order.id} className="rounded-2xl border border-white/8 bg-black/20 p-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-black text-white">Selecao #{order.id}</p>
                      <p className="text-xs text-white/45">
                        {included.length} inclusas · {extras.length} extras · {formatMoney(order.totalCents)}
                      </p>
                      {order.submittedAt ? (
                        <p className="mt-1 text-[10px] uppercase tracking-widest text-white/25">
                          Recebida em {new Date(order.submittedAt).toLocaleString("pt-BR")}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Badge className="rounded-xl border bg-white/5 text-white/60 border-white/10">{order.status}</Badge>
                      {payment ? <Badge className="rounded-xl border bg-amber-500/10 text-amber-200 border-amber-500/20">Pagamento {payment.status}</Badge> : null}
                      {payment?.status === "PENDING" ? (
                        <Button
                          onClick={() => markPaymentPaid(payment.id)}
                          disabled={isSaving}
                          className="h-8 rounded-xl bg-emerald-200 px-3 text-[10px] font-black uppercase tracking-widest text-emerald-950 hover:bg-emerald-100"
                        >
                          Confirmar pago
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                    {rows.map((row) => (
                      <div
                        key={row.item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setPreviewRow(row)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") setPreviewRow(row);
                        }}
                        className="grid w-full grid-cols-[68px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.035] p-2 text-left transition hover:border-[#f4c7d7]/25 hover:bg-white/[0.06]"
                      >
                        <div className="overflow-hidden rounded-xl border border-white/8 bg-black/20">
                          {row.photo ? (
                            <AuthenticatedPreviewImage src={adminGalleryPreviewUrl(gallery.id, row.photo.id, 220)} alt={row.displayName} className="aspect-square w-full object-cover" />
                          ) : (
                            <div className="flex aspect-square items-center justify-center text-[10px] font-black uppercase tracking-widest text-white/25">Sem foto</div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-white">{row.displayName}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Badge className={`rounded-full border text-[9px] uppercase tracking-widest ${row.isExtra ? "border-amber-500/20 bg-amber-500/10 text-amber-100" : "border-emerald-500/20 bg-emerald-500/10 text-emerald-100"}`}>
                              {row.isExtra ? "Extra" : "Inclusa"}
                            </Badge>
                            <span className="text-[10px] font-black uppercase tracking-widest text-white/35">Selecao #{row.selectionIndex}</span>
                            {row.isExtra ? <span className="text-[10px] font-black uppercase tracking-widest text-amber-100/80">{formatMoney(row.displayUnitPriceCents)}</span> : null}
                            {previewStatusMessage(row.photo) ? <span className="text-[10px] font-black uppercase tracking-widest text-amber-200/80">{previewStatusMessage(row.photo)}</span> : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigator.clipboard.writeText(row.displayName);
                              toast.success("Nome copiado");
                            }}
                            className="h-8 w-8 rounded-xl text-white/45 hover:bg-white/5 hover:text-white"
                            title="Copiar nome"
                          >
                            <Copy size={13} />
                          </Button>
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl text-white/45">
                            <Eye size={14} />
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-8 text-center text-white/30 text-sm italic">Nenhuma selecao recebida ainda.</div>
        )}
      </div>

      <div className="p-5 rounded-3xl bg-white/5 border border-white/5">
        <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Fotos</p>
            <p className="mt-1 text-[10px] uppercase tracking-widest font-black text-white/30">
              {photos.length} itens · {selectionPhotosCount} escolha · {finalPhotosCount} finais
            </p>
            {selectedPhotoMeta.size ? (
              <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-amber-100/80">
                Esta galeria tem fotos selecionadas pela cliente.
              </p>
            ) : null}
            {isFinalPublished ? (
              <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-red-200/80">
                Galeria final publicada/finalizada: remoção total bloqueada.
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={removeAllPhotos}
            disabled={isSaving || isUploading || !photos.length || isFinalPublished}
            className="h-10 rounded-xl border-red-400/20 bg-red-500/10 px-4 text-[10px] font-black uppercase tracking-widest text-red-100 hover:bg-red-500/15"
          >
            <Trash2 size={14} className="mr-2" />
            Remover todas as fotos
          </Button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="animate-spin text-white/20" size={24} />
          </div>
        ) : photos.length ? (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {photos
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((p) => {
                const selectedMeta = selectedPhotoMeta.get(p.id);
                const isFinal = String(p.kind || "").toUpperCase() === "FINAL";
                return (
                  <div key={p.id} className="group overflow-hidden rounded-2xl border border-white/5 bg-white/5">
                    <button type="button" onClick={() => setPreviewPhoto(p)} className="relative block w-full overflow-hidden bg-black/20 text-left">
                      <AuthenticatedPreviewImage
                        src={adminGalleryPreviewUrl(gallery.id, p.id, 600)}
                        alt={galleryPhotoName(p)}
                        className="w-full aspect-square object-cover transition group-hover:scale-[1.03]"
                      />
                      {previewStatusMessage(p) ? (
                        <div className="absolute inset-x-2 top-2 rounded-xl border border-amber-300/15 bg-black/75 px-2 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100">
                          {previewStatusMessage(p)}
                        </div>
                      ) : null}
                      <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                        <Badge className={`rounded-full border text-[8px] uppercase tracking-widest ${isFinal ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-white/10 bg-black/60 text-white/70"}`}>
                          {isFinal ? "Final" : "Escolha"}
                        </Badge>
                        {selectedMeta ? (
                          <Badge className={`rounded-full border text-[8px] uppercase tracking-widest ${selectedMeta.isExtra ? "border-amber-300/20 bg-amber-300/10 text-amber-100" : "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#f4c7d7]"}`}>
                            {selectedMeta.isExtra ? "Extra" : "Selecionada"}
                          </Badge>
                        ) : null}
                      </div>
                    </button>
                    <div className="space-y-3 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-[10px] font-black uppercase tracking-[0.14em] text-white/80" title={galleryPhotoName(p)}>
                          {galleryPhotoName(p)}
                        </p>
                        <p className="mt-1 text-[9px] font-black uppercase tracking-widest text-white/35">#{p.id}</p>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <Button type="button" variant="ghost" onClick={() => setPreviewPhoto(p)} className="h-8 rounded-xl bg-white/5 px-2 text-[9px] font-black uppercase tracking-widest text-white/70 hover:bg-white/10 hover:text-white" title="Visualizar">
                          <Eye size={13} />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            navigator.clipboard.writeText(galleryPhotoName(p));
                            toast.success("Nome copiado");
                          }}
                          className="h-8 rounded-xl bg-white/5 px-2 text-[9px] font-black uppercase tracking-widest text-white/70 hover:bg-white/10 hover:text-white"
                          title="Copiar nome"
                        >
                          <Copy size={13} />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={isSaving}
                          className="h-8 rounded-xl bg-red-500/10 px-2 text-[9px] font-black uppercase tracking-widest text-red-200 hover:bg-red-500/15 hover:text-red-100"
                          onClick={() => removePhoto(p.id)}
                          title="Remover"
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        ) : (
          <div className="py-10 text-center text-white/30 text-sm italic">Nenhuma foto ainda.</div>
        )}
      </div>

      {previewRow ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#0c0c0c] shadow-[0_32px_120px_rgba(0,0,0,.65)]">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 p-4">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Preview da seleção</p>
                <h3 className="mt-1 truncate text-xl font-black text-white">{previewRow.displayName}</h3>
              </div>
              <Button type="button" variant="ghost" onClick={() => setPreviewRow(null)} className="h-10 w-10 rounded-2xl text-white/55 hover:bg-white/5 hover:text-white" title="Fechar">
                <X size={18} />
              </Button>
            </div>
            <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="overflow-hidden rounded-2xl border border-white/8 bg-black">
                {previewRow.photo ? (
                  <AuthenticatedPreviewImage src={adminGalleryPreviewUrl(gallery.id, previewRow.photo.id, 1200)} alt={previewRow.displayName} className="max-h-[72vh] w-full object-contain" placeholderClassName="flex h-[420px] items-center justify-center text-sm font-bold text-white/35" />
                ) : (
                  <div className="flex h-[420px] items-center justify-center text-sm font-bold text-white/35">Foto não encontrada no cadastro</div>
                )}
              </div>
              <div className="space-y-3">
                <div className="rounded-2xl border border-white/8 bg-white/[0.035] p-4">
                  <p className="text-[10px] uppercase tracking-widest font-black text-white/30">Arquivo</p>
                  <p className="mt-2 break-words text-sm font-black text-white">{previewRow.displayName}</p>
                  {previewStatusMessage(previewRow.photo) ? <p className="mt-2 text-xs font-bold text-amber-100/80">{previewStatusMessage(previewRow.photo)}</p> : null}
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.035] p-4">
                  <p className="text-[10px] uppercase tracking-widest font-black text-white/30">Status</p>
                  <p className="mt-2 text-sm font-black text-white">
                    {previewRow.isExtra ? `Extra · ${formatMoney(previewRow.displayUnitPriceCents)}` : `Inclusa · Selecao #${previewRow.selectionIndex}`}
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(previewRow.displayName);
                    toast.success("Nome copiado");
                  }}
                  className="h-11 w-full rounded-2xl bg-white text-[10px] font-black uppercase tracking-widest text-black hover:bg-white/90"
                >
                  <Copy size={14} className="mr-2" />
                  Copiar nome
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {previewPhoto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#0c0c0c] shadow-[0_32px_120px_rgba(0,0,0,.65)]">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 p-4">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30">Preview da foto</p>
                <h3 className="mt-1 truncate text-xl font-black text-white">{galleryPhotoName(previewPhoto)}</h3>
              </div>
              <Button type="button" variant="ghost" onClick={() => setPreviewPhoto(null)} className="h-10 w-10 rounded-2xl text-white/55 hover:bg-white/5 hover:text-white" title="Fechar">
                <X size={18} />
              </Button>
            </div>
            <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="overflow-hidden rounded-2xl border border-white/8 bg-black">
                <AuthenticatedPreviewImage src={adminGalleryPreviewUrl(gallery.id, previewPhoto.id, 1200)} alt={galleryPhotoName(previewPhoto)} className="max-h-[72vh] w-full object-contain" placeholderClassName="flex h-[420px] items-center justify-center text-sm font-bold text-white/35" />
              </div>
              <div className="space-y-3">
                <div className="rounded-2xl border border-white/8 bg-white/[0.035] p-4">
                  <p className="text-[10px] uppercase tracking-widest font-black text-white/30">Arquivo</p>
                  <p className="mt-2 break-words text-sm font-black text-white">{galleryPhotoName(previewPhoto)}</p>
                  {previewStatusMessage(previewPhoto) ? <p className="mt-2 text-xs font-bold text-amber-100/80">{previewStatusMessage(previewPhoto)}</p> : null}
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.035] p-4">
                  <p className="text-[10px] uppercase tracking-widest font-black text-white/30">Status</p>
                  <p className="mt-2 text-sm font-black text-white">
                    {String(previewPhoto.kind || "").toUpperCase() === "FINAL" ? "Final" : "Escolha"}
                    {selectedPhotoMeta.get(previewPhoto.id)?.isExtra ? " · Extra" : selectedPhotoMeta.has(previewPhoto.id) ? " · Selecionada" : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(galleryPhotoName(previewPhoto));
                    toast.success("Nome copiado");
                  }}
                  className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-[10px] font-black uppercase tracking-widest text-white hover:bg-white/10"
                >
                  <Copy size={14} className="mr-2" />
                  Copiar nome
                </Button>
                <Button
                  type="button"
                  onClick={() => removePhoto(previewPhoto.id).then(() => setPreviewPhoto(null))}
                  disabled={isSaving}
                  className="h-11 w-full rounded-2xl bg-red-500/10 text-[10px] font-black uppercase tracking-widest text-red-100 hover:bg-red-500/15"
                >
                  <Trash2 size={14} className="mr-2" />
                  Remover
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ClientGalleriesManager;
