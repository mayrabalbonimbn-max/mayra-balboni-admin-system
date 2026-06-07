import { useEffect, useMemo, useState } from "react";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

interface HeroProject {
  id: number;
  slug: string;
  title: string;
  coverImage: string;
  category: string;
  year: string;
  status: "published";
  coverExists?: boolean;
  images?: Array<{ id: number; url: string; fileExists?: boolean; order?: number }>;
}

interface HeroItem {
  id: string;
  projectId: number;
  imageUrl: string;
  photoId?: number | null;
  title: string;
  subtitle?: string;
  link?: string;
  active: boolean;
  imageExists?: boolean;
  project?: HeroProject;
}

const getApiErrorMessage = (error: any, fallback: string) => {
  const apiMessage = error?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;
  if (error?.response?.status) return `${fallback} (HTTP ${error.response.status})`;
  return fallback;
};

const createHeroItem = (project: HeroProject, imageUrl = project.coverImage, photoId?: number | null): HeroItem => ({
  id: `${project.id}-${photoId ?? "cover"}`,
  projectId: project.id,
  imageUrl,
  photoId: photoId ?? null,
  title: project.title,
  subtitle: `${project.category} · ${project.year}`,
  link: `/project/${project.slug}`,
  active: true,
  imageExists: true,
  project,
});

const itemKey = (item: Pick<HeroItem, "projectId" | "photoId" | "imageUrl">) =>
  `${item.projectId}:${item.photoId ?? "cover"}:${item.imageUrl}`;

const SortableHeroItem = ({
  item,
  index,
  total,
  onRemove,
  onToggleActive,
  onMove,
}: {
  item: HeroItem;
  index: number;
  total: number;
  onRemove: (id: string) => void;
  onToggleActive: (id: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const isBroken = item.imageExists === false;
  const project = item.project;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "relative rounded-2xl border border-white/5 bg-white/[0.035] p-4 shadow-xl transition",
        isDragging && "z-50 scale-[1.02] bg-white/[0.07]",
        !item.active && "opacity-60"
      )}
    >
      <div className="flex gap-4">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="flex h-20 w-10 shrink-0 cursor-grab items-center justify-center rounded-xl border border-white/5 bg-white/[0.035] text-white/35 active:cursor-grabbing"
          aria-label="Arrastar slide"
        >
          <GripVertical size={17} />
        </button>

        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/5 bg-black/40">
          {isBroken ? (
            <div className="flex h-full w-full items-center justify-center text-red-300/70">
              <ImageIcon size={22} />
            </div>
          ) : (
            <img src={getDirectImageUrl(item.imageUrl)} className="h-full w-full object-cover" alt="" />
          )}
          <span className="absolute left-1.5 top-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[8px] font-black text-white/70">
            {index + 1}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="rounded-xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-[#f4c7d7]">
              {item.photoId ? "Foto" : "Capa"}
            </Badge>
            <Badge className={cn(
              "rounded-xl border px-2 py-1 text-[8px] font-black uppercase tracking-widest",
              item.active ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300" : "border-white/10 bg-white/5 text-white/35"
            )}>
              {item.active ? "Ativo" : "Inativo"}
            </Badge>
            {isBroken ? (
              <Badge className="rounded-xl border border-red-500/20 bg-red-500/10 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-red-300">
                Imagem ausente
              </Badge>
            ) : null}
          </div>

          <h4 className="mt-2 truncate text-sm font-black uppercase tracking-widest text-white">{item.title}</h4>
          <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-white/25">
            {project?.category || "Projeto"} · {project?.status || "published"}
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === 0}
            onClick={() => onMove(item.id, -1)}
            className="h-8 w-8 rounded-lg text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
            title="Subir"
          >
            <ArrowUp size={14} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === total - 1}
            onClick={() => onMove(item.id, 1)}
            className="h-8 w-8 rounded-lg text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
            title="Descer"
          >
            <ArrowDown size={14} />
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
        <p className="text-[10px] font-black uppercase tracking-widest text-white/25">
          {item.subtitle || `${project?.category || ""} · ${project?.year || ""}`}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onToggleActive(item.id)}
            className="h-9 rounded-xl text-[9px] font-black uppercase tracking-widest text-white/45 hover:bg-white/5 hover:text-white"
          >
            {item.active ? <EyeOff size={14} className="mr-2" /> : <Eye size={14} className="mr-2" />}
            {item.active ? "Desativar" : "Ativar"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRemove(item.id)}
            className="h-9 rounded-xl text-[9px] font-black uppercase tracking-widest text-red-300/60 hover:bg-red-500/10 hover:text-red-200"
          >
            <Trash2 size={14} className="mr-2" />
            Remover
          </Button>
        </div>
      </div>
    </div>
  );
};

const HeroConfigurator = () => {
  const [availableProjects, setAvailableProjects] = useState<HeroProject[]>([]);
  const [heroItems, setHeroItems] = useState<HeroItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedProjectId, setExpandedProjectId] = useState<number | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const activeHeroItems = heroItems.filter((item) => item.active && item.imageExists !== false);
  const heroKeys = useMemo(() => new Set(heroItems.map(itemKey)), [heroItems]);

  const loadHero = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/admin/hero");
      setAvailableProjects(response.data.projects || []);
      setHeroItems(response.data.slides || []);
      setExpandedProjectId((current) => current ?? response.data.projects?.[0]?.id ?? null);
    } catch (error) {
      console.error("Error fetching hero config:", error);
      toast.error(getApiErrorMessage(error, "Erro ao carregar Hero"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHero();
  }, []);

  const addHeroItem = (project: HeroProject, imageUrl = project.coverImage, photoId?: number | null) => {
    const next = createHeroItem(project, imageUrl, photoId);
    if (heroKeys.has(itemKey(next))) {
      toast.error("Este item já está no Hero.");
      return;
    }
    if (heroItems.length >= 8) {
      toast.error("O Hero aceita até 8 slides.");
      return;
    }
    setHeroItems((items) => [...items, next]);
    setExpandedProjectId(project.id);
    toast.success(`${project.title} adicionado ao Hero.`);
  };

  const removeHeroItem = (id: string) => {
    setHeroItems((items) => items.filter((item) => item.id !== id));
  };

  const toggleActive = (id: string) => {
    setHeroItems((items) => items.map((item) => item.id === id ? { ...item, active: !item.active } : item));
  };

  const moveHeroItem = (id: string, direction: -1 | 1) => {
    setHeroItems((items) => {
      const index = items.findIndex((item) => item.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= items.length) return items;
      return arrayMove(items, index, target);
    });
  };

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setHeroItems((items) => {
      const oldIndex = items.findIndex((item) => item.id === active.id);
      const newIndex = items.findIndex((item) => item.id === over.id);
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const slides = heroItems.map((item, index) => ({
        id: item.id,
        projectId: item.projectId,
        imageUrl: item.imageUrl,
        photoId: item.photoId ?? null,
        title: item.title,
        subtitle: item.subtitle || "",
        link: item.link || (item.project?.slug ? `/project/${item.project.slug}` : ""),
        active: item.active,
        order: index,
      }));

      await api.put("/admin/hero", { slides });
      toast.success("Hero salvo com sucesso.");
      await loadHero();
    } catch (error) {
      console.error("Error saving hero config:", error);
      toast.error(getApiErrorMessage(error, "Erro ao salvar Hero"));
    } finally {
      setIsSaving(false);
    }
  };

  const filteredProjects = availableProjects.filter((project) =>
    [project.title, project.category, project.slug].some((value) => value.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="animate-spin text-white/20" size={32} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-10 pb-32">
      <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h2 className="mb-2 text-3xl font-bold tracking-tight text-white">Hero</h2>
          <p className="text-sm font-medium tracking-wide text-white/30">
            Escolha projetos publicados para os destaques iniciais da home.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">{activeHeroItems.length} ativos</Badge>
            <Badge className="rounded-xl border border-white/10 bg-white/5 text-white/40">{heroItems.length} no Hero</Badge>
          </div>
        </div>
        <Button
          onClick={handleSave}
          disabled={isSaving}
          className="h-14 rounded-2xl bg-white px-8 text-xs font-black uppercase tracking-widest text-black shadow-xl hover:bg-white/90"
        >
          {isSaving ? <Loader2 className="mr-3 animate-spin" size={18} /> : <Save size={18} className="mr-3" />}
          Salvar Hero
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
        <section className="space-y-5">
          <div className="rounded-3xl border border-white/5 bg-[#080808]/50 p-5">
            <div className="mb-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-xs font-black uppercase tracking-[0.22em] text-white/50">Slides ativos</h3>
                <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-white/20">Arraste ou use subir/descer</p>
              </div>
              <GripVertical size={18} className="text-white/20" />
            </div>

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={heroItems.map((item) => item.id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-3">
                  {heroItems.map((item, index) => (
                    <SortableHeroItem
                      key={item.id}
                      item={item}
                      index={index}
                      total={heroItems.length}
                      onRemove={removeHeroItem}
                      onToggleActive={toggleActive}
                      onMove={moveHeroItem}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>

            {heroItems.length === 0 ? (
              <div className="flex min-h-56 flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-white/5 text-center text-white/15">
                <Search size={38} strokeWidth={1} />
                <p className="max-w-xs text-[10px] font-black uppercase tracking-widest">
                  Nenhum item no Hero. Escolha projetos publicados na lista ao lado.
                </p>
              </div>
            ) : null}
          </div>

          {heroItems.some((item) => item.imageExists === false) ? (
            <div className="flex gap-3 rounded-2xl border border-amber-500/15 bg-amber-500/10 p-4 text-amber-200/80">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <p className="text-xs leading-6">
                Itens com imagem ausente ficam visíveis no admin para correção, mas não entram no Hero público.
              </p>
            </div>
          ) : null}
        </section>

        <section className="space-y-5">
          <div>
            <h3 className="mb-3 text-xs font-black uppercase tracking-[0.22em] text-white/50">Projetos disponíveis</h3>
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={18} />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Buscar projeto publicado..."
                className="h-14 rounded-2xl border-white/5 bg-white/5 pl-12 text-sm font-bold"
              />
            </div>
          </div>

          <div className="grid max-h-[620px] grid-cols-1 gap-3 overflow-y-auto rounded-3xl border border-white/5 bg-[#080808]/50 p-4 custom-scrollbar">
            {filteredProjects.map((project) => {
              const coverKey = itemKey({ projectId: project.id, photoId: null, imageUrl: project.coverImage });
              const isCoverInHero = heroKeys.has(coverKey);
              const isExpanded = expandedProjectId === project.id;

              return (
                <div key={project.id} className="rounded-2xl border border-white/5 bg-white/[0.025] p-3">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setExpandedProjectId(isExpanded ? null : project.id)}
                      className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-black/40"
                      aria-label={`Ver imagens de ${project.title}`}
                    >
                      <img src={getDirectImageUrl(project.coverImage)} className="h-full w-full object-cover" alt="" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedProjectId(isExpanded ? null : project.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h5 className="truncate text-[13px] font-bold text-white">{project.title}</h5>
                      <p className="mt-1 text-[9px] font-black uppercase tracking-widest text-white/25">
                        {project.category} · publicado
                      </p>
                    </button>
                    {isCoverInHero ? (
                      <Badge className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-emerald-300">
                        No Hero
                      </Badge>
                    ) : null}
                    <Button
                      type="button"
                      onClick={() => addHeroItem(project)}
                      disabled={isCoverInHero}
                      className="h-10 rounded-xl bg-white px-4 text-[10px] font-black uppercase tracking-widest text-black hover:bg-white/90 disabled:opacity-30"
                    >
                      {isCoverInHero ? <Check size={14} className="mr-2" /> : <Plus size={14} className="mr-2" />}
                      {isCoverInHero ? "Adicionado" : "Adicionar"}
                    </Button>
                  </div>

                  {isExpanded ? (
                    <div className="mt-3 grid grid-cols-4 gap-2 border-t border-white/5 pt-3">
                      <button
                        type="button"
                        onClick={() => addHeroItem(project)}
                        disabled={isCoverInHero}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-white/5 bg-white/[0.03] disabled:opacity-35"
                        title="Adicionar capa"
                      >
                        <img src={getDirectImageUrl(project.coverImage)} className="h-full w-full object-cover transition group-hover:scale-105" alt="" />
                        <span className="absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-white/70">Capa</span>
                      </button>
                      {(project.images || []).slice(0, 7).map((image) => {
                        const key = itemKey({ projectId: project.id, photoId: image.id, imageUrl: image.url });
                        const isInHero = heroKeys.has(key);
                        return (
                          <button
                            key={image.id}
                            type="button"
                            onClick={() => addHeroItem(project, image.url, image.id)}
                            disabled={isInHero || image.fileExists === false}
                            className="group relative aspect-square overflow-hidden rounded-xl border border-white/5 bg-white/[0.03] disabled:opacity-35"
                            title={`Adicionar foto ${image.id}`}
                          >
                            {image.fileExists !== false ? (
                              <img src={getDirectImageUrl(image.url)} className="h-full w-full object-cover transition group-hover:scale-105" alt="" />
                            ) : null}
                            <span className="absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-white/70">
                              {isInHero ? "No Hero" : `#${image.id}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {filteredProjects.length === 0 ? (
              <div className="py-16 text-center text-[10px] font-black uppercase tracking-widest text-white/20">
                Nenhum projeto publicado disponível.
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
};

export default HeroConfigurator;
