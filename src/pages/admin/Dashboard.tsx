import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ArrowUpRight, Eye, EyeOff, GripVertical, ImageIcon, Loader2, Pencil, Plus, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";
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

interface Project {
  id: number;
  title: string;
  slug: string;
  category: string;
  year: string;
  coverImage: string;
  status: "published" | "draft" | "archived";
  order: number;
  coverExists?: boolean;
  images?: any[];
}

const statusLabel: Record<Project["status"], string> = {
  published: "Publicado",
  draft: "Rascunho",
  archived: "Arquivado",
};

const statusClass: Record<Project["status"], string> = {
  published: "border-emerald-500/20 bg-emerald-500/10 text-emerald-300",
  draft: "border-amber-500/20 bg-amber-500/10 text-amber-300",
  archived: "border-white/10 bg-white/5 text-white/35",
};

const getApiErrorMessage = (error: any, fallback: string) => {
  const apiMessage = error?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;
  if (error?.response?.status) return `${fallback} (HTTP ${error.response.status})`;
  return fallback;
};

const SortableProjectRow = ({
  project,
  index,
  isReorderMode,
  onStatusChange,
  onArchive,
  onRestore,
  onDelete,
}: {
  project: Project;
  index: number;
  isReorderMode: boolean;
  onStatusChange: (id: number, status: Project["status"]) => void;
  onArchive: (id: number) => void;
  onRestore: (id: number) => void;
  onDelete: (id: number) => void;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: project.id });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <motion.tr
      ref={setNodeRef}
      style={style}
      key={project.id}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.3) }}
      className={cn(
        "group/row border-white/5 transition-colors hover:bg-white/[0.02]",
        project.status === "archived" && "opacity-55",
        isDragging && "relative z-50 bg-white/[0.06]"
      )}
    >
      <TableCell className="py-5 pl-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            {...attributes}
            {...listeners}
            disabled={!isReorderMode}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-xl border border-white/5 bg-white/[0.03] text-white/20 transition",
              isReorderMode ? "cursor-grab text-white/70 hover:bg-white/10 active:cursor-grabbing" : "cursor-default opacity-35"
            )}
            aria-label="Arrastar projeto"
          >
            <GripVertical size={16} />
          </button>
          <span className="text-[10px] font-black tabular-nums text-white/22">#{String(index + 1).padStart(2, "0")}</span>
        </div>
      </TableCell>
      <TableCell className="py-5">
        <div className="relative h-16 w-16 overflow-hidden rounded-xl border border-white/5 bg-white/[0.03] shadow-2xl">
          {project.coverExists !== false ? (
            <img
              src={getDirectImageUrl(project.coverImage)}
              alt={project.title}
              className="h-full w-full object-cover transition duration-500 group-hover/row:scale-110"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-red-300/60">
              <ImageIcon size={18} />
            </div>
          )}
        </div>
      </TableCell>
      <TableCell>
        <div>
          <p className="mb-1 text-base font-bold tracking-tight text-white">{project.title}</p>
          <p className="text-[10px] uppercase tracking-widest text-white/22">{project.slug}</p>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-white/75">{project.category} · {project.year}</span>
          <span className="text-[10px] font-bold tracking-widest text-white/24">{project.images?.length ?? 0} fotos</span>
        </div>
      </TableCell>
      <TableCell>
        <Badge className={cn("rounded-xl border px-3 py-1 text-[9px] font-black uppercase tracking-widest", statusClass[project.status])}>
          {statusLabel[project.status]}
        </Badge>
        {project.coverExists === false ? (
          <p className="mt-2 text-[9px] font-black uppercase tracking-widest text-red-300/60">Capa ausente</p>
        ) : null}
      </TableCell>
      <TableCell className="pr-6 text-right">
        <div className="flex justify-end gap-2">
          {project.status === "published" ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onStatusChange(project.id, "draft")}
              className="h-9 w-9 rounded-lg text-white/40 hover:bg-white/5 hover:text-white"
              title="Despublicar"
            >
              <EyeOff size={16} />
            </Button>
          ) : project.status === "draft" ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onStatusChange(project.id, "published")}
              className="h-9 w-9 rounded-lg text-emerald-300/60 hover:bg-emerald-500/10 hover:text-emerald-200"
              title="Publicar"
            >
              <Eye size={16} />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onRestore(project.id)}
              className="h-9 w-9 rounded-lg text-white/40 hover:bg-white/5 hover:text-white"
              title="Restaurar"
            >
              <RotateCcw size={16} />
            </Button>
          )}
          {project.status === "published" ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => window.open(`/project/${project.slug}`, "_blank")}
              className="h-9 w-9 rounded-lg text-white/40 hover:bg-white/5 hover:text-white"
              title="Abrir no site"
            >
              <ArrowUpRight size={16} />
            </Button>
          ) : null}
          <Button asChild variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-white/40 hover:bg-white/5 hover:text-white">
            <Link to={`/admin/projects/${project.id}/edit`}>
              <Pencil size={16} />
            </Link>
          </Button>
          <div className="w-36">
            <AdminRecordActions
              actions={[
                ...(project.status !== "archived"
                  ? [{
                      label: "Arquivar",
                      title: "Arquivar projeto?",
                      description: "O projeto será ocultado do site e das listas públicas.",
                      onConfirm: () => onArchive(project.id),
                    }]
                  : []),
                {
                  label: "Excluir",
                  title: "Excluir projeto permanentemente?",
                  description: "O registro será removido. Arquivos físicos não serão apagados por padrão.",
                  confirmText: "EXCLUIR",
                  tone: "danger" as const,
                  onConfirm: () => onDelete(project.id),
                },
              ]}
            />
          </div>
        </div>
      </TableCell>
    </motion.tr>
  );
};

const Dashboard = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [hasOrderChanges, setHasOrderChanges] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const fetchProjects = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/projects/admin/list");
      setProjects(response.data.projects || []);
      setHasOrderChanges(false);
    } catch (error) {
      console.error("Error fetching projects:", error);
      toast.error(getApiErrorMessage(error, "Erro ao carregar projetos"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const counts = useMemo(() => ({
    published: projects.filter((project) => project.status === "published").length,
    draft: projects.filter((project) => project.status === "draft").length,
    archived: projects.filter((project) => project.status === "archived").length,
  }), [projects]);

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setProjects((items) => {
      const oldIndex = items.findIndex((project) => project.id === active.id);
      const newIndex = items.findIndex((project) => project.id === over.id);
      setHasOrderChanges(true);
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const saveOrder = async () => {
    setIsSavingOrder(true);
    try {
      await api.patch("/projects/reorder", { projectIds: projects.map((project) => project.id) });
      toast.success("Ordem dos projetos salva.");
      setHasOrderChanges(false);
      setIsReorderMode(false);
      fetchProjects();
    } catch (error) {
      console.error("Error reordering projects:", error);
      toast.error(getApiErrorMessage(error, "Erro ao salvar ordem"));
    } finally {
      setIsSavingOrder(false);
    }
  };

  const handleStatusChange = async (id: number, status: Project["status"]) => {
    try {
      await api.patch(`/projects/${id}/status`, { status });
      toast.success(status === "published" ? "Projeto publicado." : "Projeto despublicado.");
      fetchProjects();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Erro ao mudar status"));
    }
  };

  const handleArchive = async (id: number) => {
    try {
      await api.post(`/projects/${id}/archive`);
      toast.success("Projeto arquivado.");
      fetchProjects();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Erro ao arquivar projeto"));
    }
  };

  const handleRestore = async (id: number) => {
    try {
      await api.post(`/projects/${id}/restore`);
      toast.success("Projeto restaurado e publicado.");
      fetchProjects();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Erro ao restaurar projeto"));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.delete(`/projects/${id}`, { data: { confirmation: "EXCLUIR", deleteFiles: false } });
      toast.success("Projeto excluído sem apagar arquivos físicos.");
      fetchProjects();
    } catch (error) {
      console.error("Error deleting project:", error);
      toast.error(getApiErrorMessage(error, "Erro ao excluir projeto"));
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-10 pb-20">
      <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h2 className="mb-2 text-3xl font-bold tracking-tight text-white">Projetos do Portfólio</h2>
          <p className="text-sm font-medium tracking-wide text-white/30">
            Controle publicação, ordem pública, categoria, capa e fotos dos projetos.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">{counts.published} publicados</Badge>
            <Badge className="rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-300">{counts.draft} rascunhos</Badge>
            <Badge className="rounded-xl border border-white/10 bg-white/5 text-white/40">{counts.archived} arquivados</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={isReorderMode ? "default" : "secondary"}
            onClick={() => setIsReorderMode((value) => !value)}
            className={cn(
              "h-12 rounded-xl px-5 text-[10px] font-black uppercase tracking-widest",
              isReorderMode ? "bg-white text-black hover:bg-white/90" : "border-white/5 bg-white/5 text-white/45"
            )}
          >
            <GripVertical size={16} className="mr-2" />
            {isReorderMode ? "Reordenando" : "Reordenar projetos"}
          </Button>
          <Button
            type="button"
            onClick={saveOrder}
            disabled={!hasOrderChanges || isSavingOrder}
            className="h-12 rounded-xl bg-[#f4c7d7] px-5 text-[10px] font-black uppercase tracking-widest text-black hover:bg-[#f4c7d7]/90 disabled:opacity-30"
          >
            {isSavingOrder ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Save size={16} className="mr-2" />}
            Salvar ordem
          </Button>
          <Button asChild className="h-12 rounded-xl bg-white px-6 text-[10px] font-bold uppercase tracking-widest text-black hover:bg-white/90">
            <Link to="/admin/projects/new">
              <Plus size={16} className="mr-2" />
              Novo Projeto
            </Link>
          </Button>
        </div>
      </div>

      <section className="relative overflow-hidden rounded-2xl border border-white/5 bg-[#080808]/50 backdrop-blur-xl">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-4 py-24">
            <Loader2 className="animate-spin text-white/20" size={28} />
            <p className="text-xs font-bold uppercase tracking-widest text-white/20">Carregando projetos...</p>
          </div>
        ) : projects.length === 0 ? (
          <div className="py-24 text-center">
            <ImageIcon className="mx-auto mb-4 h-12 w-12 text-white/5" />
            <p className="text-sm font-medium text-white/20">Nenhum projeto publicado ainda.</p>
            <Button variant="link" asChild className="mt-2 text-white/40 hover:text-white">
              <Link to="/admin/projects/new">Criar primeiro projeto</Link>
            </Button>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={projects.map((project) => project.id)} strategy={verticalListSortingStrategy}>
              <Table>
                <TableHeader className="bg-white/[0.02]">
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="w-[130px] pl-6 text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Ordem</TableHead>
                    <TableHead className="w-[100px] text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Capa</TableHead>
                    <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Projeto</TableHead>
                    <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Categoria</TableHead>
                    <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Status</TableHead>
                    <TableHead className="pr-6 text-right text-[9px] font-black uppercase tracking-[0.2em] text-white/30">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <AnimatePresence initial={false}>
                    {projects.map((project, index) => (
                      <SortableProjectRow
                        key={project.id}
                        project={project}
                        index={index}
                        isReorderMode={isReorderMode}
                        onStatusChange={handleStatusChange}
                        onArchive={handleArchive}
                        onRestore={handleRestore}
                        onDelete={handleDelete}
                      />
                    ))}
                  </AnimatePresence>
                </TableBody>
              </Table>
            </SortableContext>
          </DndContext>
        )}
      </section>

      {isReorderMode ? (
        <div className="rounded-2xl border border-[#f4c7d7]/15 bg-[#f4c7d7]/[0.08] p-4 text-[11px] font-bold uppercase tracking-widest text-[#f4c7d7]/80">
          Arraste os projetos pela alça. Clique em “Salvar ordem” para aplicar a ordem pública de /projetos.
        </div>
      ) : null}
    </motion.div>
  );
};

export default Dashboard;
