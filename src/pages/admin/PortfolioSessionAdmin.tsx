import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, Download, Edit3, ExternalLink, FileText, Images, Link2, Loader2, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import api from "@/lib/api";
import { getGalleryPortalUrl } from "@/lib/galleryLinks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type ClientGallerySummary = {
  id: number;
  title?: string | null;
  accessToken?: string | null;
  phase?: string | null;
  status?: string | null;
  includedPhotosCount?: number;
  extraPhotoPriceCents?: number;
  promotionalText?: string | null;
  contractId?: number | null;
  createdAt?: string | null;
};

type PortfolioSessionContract = {
  id: number;
  status: string;
  contractType?: string;
  createdAt?: string;
  signedAt?: string | null;
  portalStatus?: {
    appointmentStatus?: "MISSING" | "TENTATIVE" | "CONFIRMED";
    paymentStatus?: "MISSING" | "PENDING" | "PAID" | "NOT_APPLICABLE";
    paymentNotApplicable?: boolean;
    finalStatus?: "IN_PROGRESS" | "READY_FOR_WORKFLOW" | "CONFIRMED";
  };
  quote?: {
    id: number;
    lead?: { name?: string | null; email?: string | null; data?: any; source?: string | null } | null;
    client?: { name?: string | null; email?: string | null } | null;
    selectedPackageSnapshot?: any;
  } | null;
  gallery?: ClientGallerySummary | null;
  existingClientGalleries?: ClientGallerySummary[];
};

type GalleryDraft = {
  includedPhotosCount: string;
  extraPhotoPriceCents: string;
  promotionalText: string;
  title: string;
};

const formatMoney = (cents: number) =>
  (Math.max(0, Number(cents) || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const galleryStatusLabel = (value?: string | null) => {
  const status = String(value || "DRAFT").toUpperCase();
  const labels: Record<string, string> = {
    DRAFT: "Rascunho",
    SENT: "Enviada",
    VIEWED: "Visualizada",
    SELECTION_SUBMITTED: "Seleção recebida",
    EXTRA_PAYMENT_PENDING: "Extras pendentes",
    EXTRA_PAYMENT_PAID: "Extras pagos",
    READY_FOR_EDITING: "Pronta para edição",
    FINAL_PUBLISHED: "Final publicada",
    FINAL_VIEWED: "Final visualizada",
    FINAL_DOWNLOADED: "Download iniciado",
    COMPLETED: "Entregue",
  };
  return labels[status] || status;
};

const fileNameFromDisposition = (header?: string) => {
  const match = header?.match(/filename="?([^"]+)"?/i);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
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

const PortfolioSessionAdmin = () => {
  const [contracts, setContracts] = useState<PortfolioSessionContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, GalleryDraft>>({});
  const [showCreateForm, setShowCreateForm] = useState<Record<number, boolean>>({});
  const [editingGalleryId, setEditingGalleryId] = useState<number | null>(null);
  const [galleryEdits, setGalleryEdits] = useState<Record<number, { includedPhotosCount: string; extraPhotoPriceCents: string }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/contracts/portfolio-session/list");
      const nextContracts = res.data.contracts ?? [];
      setContracts(nextContracts);
      setDrafts((current) => {
        const next = { ...current };
        nextContracts.forEach((contract: PortfolioSessionContract) => {
          const response = contract.quote?.lead?.data?.portfolioSessionFormResponse ?? {};
          const snapshot = contract.quote?.selectedPackageSnapshot ?? {};
          if (!next[contract.id]) {
            const name = contract.quote?.client?.name || contract.quote?.lead?.name || `Contrato ${contract.id}`;
            next[contract.id] = {
              includedPhotosCount: String(snapshot.photosIncluded ?? response.includedPhotosCount ?? 5),
              extraPhotoPriceCents: String(snapshot.extraPhotoPriceCents ?? response.extraPhotoPriceCents ?? 3000),
              promotionalText: String(snapshot.promotionNote ?? response.serviceData?.promotionNote ?? ""),
              title: `Ensaio de Portfólio - ${name}`,
            };
          }
        });
        return next;
      });
      setGalleryEdits((current) => {
        const next = { ...current };
        nextContracts.forEach((contract: PortfolioSessionContract) => {
          const galleries = [contract.gallery, ...(contract.existingClientGalleries ?? [])].filter(Boolean) as ClientGallerySummary[];
          galleries.forEach((gallery) => {
            if (!next[gallery.id]) {
              next[gallery.id] = {
                includedPhotosCount: String(gallery.includedPhotosCount ?? 0),
                extraPhotoPriceCents: String(gallery.extraPhotoPriceCents ?? 0),
              };
            }
          });
        });
        return next;
      });
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao carregar ensaios de portfólio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const withGallery = contracts.filter((contract) => contract.gallery).length;
    return {
      total: contracts.length,
      drafts: contracts.filter((contract) => contract.status === "DRAFT").length,
      withGallery,
    };
  }, [contracts]);

  const updateDraft = (contractId: number, patch: Partial<GalleryDraft>) => {
    setDrafts((current) => ({
      ...current,
      [contractId]: { ...current[contractId], ...patch },
    }));
  };

  const createGallery = async (contract: PortfolioSessionContract) => {
    const draft = drafts[contract.id];
    if (!draft) return;
    if (contract.gallery) {
      toast.error("Já existe uma galeria para este ensaio. Use a galeria existente ou vincule outra manualmente.");
      return;
    }
    setBusy(`gallery-${contract.id}`);
    try {
      await api.post(`/contracts/${contract.id}/portfolio-session/gallery`, {
        title: draft.title,
        includedPhotosCount: Number(draft.includedPhotosCount) || 5,
        extraPhotoPriceCents: Number(draft.extraPhotoPriceCents) || 3000,
        promotionalText: draft.promotionalText.trim(),
      });
      toast.success("Galeria vinculada ao Ensaio de Portfólio criada");
      setShowCreateForm((current) => ({ ...current, [contract.id]: false }));
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao criar galeria");
    } finally {
      setBusy(null);
    }
  };

  const linkGallery = async (contract: PortfolioSessionContract, galleryId: number) => {
    setBusy(`link-${contract.id}-${galleryId}`);
    try {
      await api.post(`/contracts/${contract.id}/portfolio-session/gallery`, { galleryId });
      toast.success("Galeria existente vinculada ao Ensaio de Portfólio");
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao vincular galeria");
    } finally {
      setBusy(null);
    }
  };

  const updateGalleryEdit = (galleryId: number, patch: Partial<{ includedPhotosCount: string; extraPhotoPriceCents: string }>) => {
    setGalleryEdits((current) => ({
      ...current,
      [galleryId]: { includedPhotosCount: "0", extraPhotoPriceCents: "0", ...current[galleryId], ...patch },
    }));
  };

  const saveGallerySettings = async (gallery: ClientGallerySummary) => {
    const edit = galleryEdits[gallery.id];
    if (!edit) return;
    setBusy(`save-gallery-${gallery.id}`);
    try {
      await api.patch(`/galleries/${gallery.id}`, {
        includedPhotosCount: Number(edit.includedPhotosCount) || 0,
        extraPhotoPriceCents: Number(edit.extraPhotoPriceCents) || 0,
      });
      toast.success("Fotos inclusas e valor da foto extra atualizados");
      setEditingGalleryId(null);
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao atualizar galeria");
    } finally {
      setBusy(null);
    }
  };

  const downloadContractPdf = async (contractId: number) => {
    setBusy(`pdf-${contractId}`);
    try {
      await api.post(`/contracts/${contractId}/pdf`);
      const res = await api.get(`/contracts/${contractId}/approved-pdf/download`, { responseType: "blob" });
      const fileName = fileNameFromDisposition(res.headers["content-disposition"]) || `contrato-ensaio-portfolio-${contractId}.pdf`;
      downloadBlob(new Blob([res.data], { type: "application/pdf" }), fileName);
      toast.success("PDF do contrato baixado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao gerar PDF");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#f4c7d7]/70">Operação separada</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white md:text-5xl">Ensaios de Portfólio</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-white/45">
            Solicitações, contratos e galerias de ensaios colaborativos de portfólio, separados do contrato normal de prestação de serviço.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            <a href="https://portfolio.mayrabalboni.com.br/formulario" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="mr-2 h-4 w-4" />
              Formulário público
            </a>
          </Button>
          <Button onClick={load} disabled={loading} className="rounded-2xl bg-[#f4c7d7] text-[#170d11] hover:bg-[#f2b7cc]">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Atualizar
          </Button>
        </div>
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Solicitações</p>
          <p className="mt-2 text-3xl font-black text-white">{stats.total}</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Contratos DRAFT</p>
          <p className="mt-2 text-3xl font-black text-white">{stats.drafts}</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Com galeria</p>
          <p className="mt-2 text-3xl font-black text-white">{stats.withGallery}</p>
        </div>
      </section>

      {loading ? (
        <div className="flex min-h-64 items-center justify-center rounded-lg border border-white/10 bg-white/[0.025] text-white/45">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Carregando ensaios...
        </div>
      ) : contracts.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-white/[0.025] p-8 text-center text-white/45">
          Nenhuma solicitação de Ensaio de Portfólio encontrada.
        </div>
      ) : (
        <div className="space-y-4">
          {contracts.map((contract) => {
            const response = contract.quote?.lead?.data?.portfolioSessionFormResponse ?? {};
            const service = response.serviceData ?? {};
            const draft = drafts[contract.id] ?? { includedPhotosCount: "5", extraPhotoPriceCents: "3000", promotionalText: "", title: "" };
            const clientName = contract.quote?.client?.name || contract.quote?.lead?.name || "Modelo sem nome";
            const extraValue = Number(draft.extraPhotoPriceCents) || 0;
            const existingGalleries = (contract.existingClientGalleries ?? []).filter((gallery) => gallery.id !== contract.gallery?.id);
            const hasExistingGalleries = existingGalleries.length > 0;
            const shouldShowCreate = !contract.gallery && (!hasExistingGalleries || showCreateForm[contract.id]);
            const createButtonLabel = hasExistingGalleries ? "Criar nova galeria" : "Criar galeria vinculada";
            const renderCreateForm = () => (
              <div className="space-y-3">
                <Input value={draft.title} onChange={(e) => updateDraft(contract.id, { title: e.target.value })} placeholder="Título da galeria" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    type="number"
                    min={1}
                    value={draft.includedPhotosCount}
                    onChange={(e) => updateDraft(contract.id, { includedPhotosCount: e.target.value })}
                    placeholder="Fotos inclusas"
                  />
                  <Input
                    type="number"
                    min={0}
                    value={draft.extraPhotoPriceCents}
                    onChange={(e) => updateDraft(contract.id, { extraPhotoPriceCents: e.target.value })}
                    placeholder="Valor do extra em centavos"
                  />
                </div>
                <Textarea readOnly value={`Valor por foto extra: ${formatMoney(extraValue)}. Promoções futuras podem ser ajustadas na própria galeria.`} />
                <Textarea value={draft.promotionalText} onChange={(e) => updateDraft(contract.id, { promotionalText: e.target.value })} placeholder="Texto promocional opcional. Ex.: Promoção: foto extra por R$ 20,00" />
                <Button
                  onClick={() => createGallery(contract)}
                  disabled={busy === `gallery-${contract.id}`}
                  variant={hasExistingGalleries ? "outline" : "default"}
                  className={hasExistingGalleries ? "rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10" : "rounded-2xl bg-[#f4c7d7] text-[#170d11] hover:bg-[#f2b7cc]"}
                >
                  {busy === `gallery-${contract.id}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Images className="mr-2 h-4 w-4" />}
                  {createButtonLabel}
                </Button>
              </div>
            );
            return (
              <article key={contract.id} className="rounded-lg border border-white/10 bg-white/[0.035] p-5">
                <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-black text-white">{clientName}</h2>
                      <Badge className="rounded-xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7]">
                        {contract.status}
                      </Badge>
                      <Badge className="rounded-xl border border-white/10 bg-white/5 text-white/55">
                        Contrato #{contract.id}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-white/45">
                      {service.serviceType || "Tipo de ensaio não informado"} · {service.location || "Local a definir"} · {service.desiredDate || service.availability || "Data a definir"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                      <Link to={`/admin/contracts/${contract.id}`}>
                        <FileText className="mr-2 h-4 w-4" />
                        Revisar contrato
                      </Link>
                    </Button>
                    <Button
                      onClick={() => downloadContractPdf(contract.id)}
                      disabled={busy === `pdf-${contract.id}`}
                      variant="outline"
                      className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10"
                    >
                      {busy === `pdf-${contract.id}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                      Baixar PDF
                    </Button>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1fr]">
                  <div className="rounded-lg border border-white/10 bg-black/15 p-4">
                    <p className="flex items-center gap-2 text-sm font-black text-white">
                      <ShieldCheck className="h-4 w-4 text-[#f4c7d7]" />
                      Registro
                    </p>
                    <div className="mt-3 space-y-2 text-sm text-white/50">
                      <p>E-mail: {contract.quote?.client?.email || contract.quote?.lead?.email || "Não informado"}</p>
                      <p>Fotos inclusas: {response.includedPhotosCount ?? contract.quote?.selectedPackageSnapshot?.photosIncluded ?? 5}</p>
                      <p>Valor padrão do extra: {formatMoney(response.extraPhotoPriceCents ?? contract.quote?.selectedPackageSnapshot?.extraPhotoPriceCents ?? 3000)}</p>
                      <p>Pagamento contratual: não aplicável.</p>
                      <p>Extras: cobrados futuramente apenas pela galeria, se a modelo selecionar fotos além das inclusas.</p>
                      <p>Fluxo: Formulário recebido → Contrato aprovado → Assinatura gov.br → Data confirmada → Galeria enviada → Seleção recebida → Extras, se houver → Entrega final.</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-black/15 p-4">
                    <p className="flex items-center gap-2 text-sm font-black text-white">
                      <Images className="h-4 w-4 text-[#f4c7d7]" />
                      {contract.gallery ? "Galeria vinculada" : hasExistingGalleries ? "Galerias existentes da cliente" : "Galeria vinculada ao Ensaio de Portfólio"}
                    </p>
                    {contract.gallery ? (
                      <div className="mt-3 space-y-4">
                        <div className="rounded-lg border border-[#f4c7d7]/15 bg-[#f4c7d7]/5 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#f4c7d7]/70">
                                Galeria vinculada ao Ensaio de Portfólio
                              </p>
                              <h3 className="mt-2 text-base font-black text-white">{contract.gallery.title || `Galeria #${contract.gallery.id}`}</h3>
                              <p className="mt-1 text-xs font-bold text-white/40">
                                #{contract.gallery.id} · {galleryStatusLabel(contract.gallery.status)}
                              </p>
                            </div>
                            <Badge className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-200">
                              <CheckCircle2 className="mr-1 h-3 w-3" />
                              vinculada
                            </Badge>
                          </div>
                          <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/30">Fotos inclusas</p>
                              <p className="mt-1 text-lg font-black text-white">{contract.gallery.includedPhotosCount ?? 0}</p>
                            </div>
                            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/30">Foto extra</p>
                              <p className="mt-1 text-lg font-black text-white">{formatMoney(contract.gallery.extraPhotoPriceCents ?? 0)}</p>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button asChild variant="outline" className="rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[#f4c7d7] hover:bg-[#f4c7d7]/15">
                            {contract.gallery.accessToken ? (
                              <a href={getGalleryPortalUrl(contract.gallery.accessToken)} target="_blank" rel="noreferrer">
                                <ExternalLink className="mr-2 h-4 w-4" />
                                Abrir galeria
                              </a>
                            ) : (
                              <Link to="/admin/galleries">
                                <ExternalLink className="mr-2 h-4 w-4" />
                                Abrir galeria
                              </Link>
                            )}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setEditingGalleryId((current) => current === contract.gallery?.id ? null : contract.gallery?.id ?? null)}
                            className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10"
                          >
                            <Edit3 className="mr-2 h-4 w-4" />
                            Editar fotos inclusas e valor da foto extra
                          </Button>
                        </div>
                        {editingGalleryId === contract.gallery.id ? (
                          <div className="grid gap-3 rounded-lg border border-white/10 bg-black/20 p-4 sm:grid-cols-[1fr_1fr_auto]">
                            <Input
                              type="number"
                              min={0}
                              value={galleryEdits[contract.gallery.id]?.includedPhotosCount ?? String(contract.gallery.includedPhotosCount ?? 0)}
                              onChange={(e) => updateGalleryEdit(contract.gallery!.id, { includedPhotosCount: e.target.value })}
                              placeholder="Fotos inclusas"
                            />
                            <Input
                              type="number"
                              min={0}
                              value={galleryEdits[contract.gallery.id]?.extraPhotoPriceCents ?? String(contract.gallery.extraPhotoPriceCents ?? 0)}
                              onChange={(e) => updateGalleryEdit(contract.gallery!.id, { extraPhotoPriceCents: e.target.value })}
                              placeholder="Valor do extra em centavos"
                            />
                            <Button
                              onClick={() => saveGallerySettings(contract.gallery!)}
                              disabled={busy === `save-gallery-${contract.gallery.id}`}
                              className="rounded-2xl bg-white text-black hover:bg-white/90"
                            >
                              {busy === `save-gallery-${contract.gallery.id}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                              Salvar
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ) : hasExistingGalleries ? (
                      <div className="mt-3 space-y-4">
                        <p className="text-sm leading-6 text-white/50">
                          Há galerias desta cliente sem vínculo com este Ensaio de Portfólio. Use uma delas quando for a mesma seleção/entrega.
                        </p>
                        <div className="space-y-3">
                          {existingGalleries.map((gallery) => {
                            const linkedElsewhere = Boolean(gallery.contractId && gallery.contractId !== contract.id);
                            return (
                              <div key={gallery.id} className="rounded-lg border border-white/10 bg-black/20 p-4">
                                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                                  <div>
                                    <p className="text-sm font-black text-white">{gallery.title || `Galeria #${gallery.id}`}</p>
                                    <p className="mt-1 text-xs text-white/40">
                                      #{gallery.id} · {galleryStatusLabel(gallery.status)} · {gallery.includedPhotosCount ?? 0} inclusas · {formatMoney(gallery.extraPhotoPriceCents ?? 0)} extra
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {gallery.accessToken ? (
                                      <Button asChild variant="outline" className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                                        <a href={getGalleryPortalUrl(gallery.accessToken)} target="_blank" rel="noreferrer">
                                          <ExternalLink className="mr-2 h-4 w-4" />
                                          Abrir galeria
                                        </a>
                                      </Button>
                                    ) : null}
                                    <Button
                                      onClick={() => linkGallery(contract, gallery.id)}
                                      disabled={linkedElsewhere || busy === `link-${contract.id}-${gallery.id}`}
                                      className="rounded-2xl bg-[#f4c7d7] text-[#170d11] hover:bg-[#f2b7cc]"
                                    >
                                      {busy === `link-${contract.id}-${gallery.id}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />}
                                      {linkedElsewhere ? `Vinculada ao contrato #${gallery.contractId}` : "Vincular esta galeria"}
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {shouldShowCreate ? renderCreateForm() : (
                          <Button
                            variant="outline"
                            onClick={() => setShowCreateForm((current) => ({ ...current, [contract.id]: true }))}
                            className="rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10"
                          >
                            <Plus className="mr-2 h-4 w-4" />
                            Criar nova galeria
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 space-y-3">
                        <p className="text-sm leading-6 text-white/50">
                          Nenhuma galeria foi encontrada para esta cliente. Crie uma galeria vinculada somente para este Ensaio de Portfólio.
                        </p>
                        {renderCreateForm()}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PortfolioSessionAdmin;
