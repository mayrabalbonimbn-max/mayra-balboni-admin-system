import { useEffect, useState, useCallback } from "react";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, Upload, Trash2, GripVertical, Image as ImageIcon, Film, X } from "lucide-react";
import { useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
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
  rectSortingStrategy,
  useSortable
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";

interface BackstageContent {
  id: number;
  url: string;
  type: 'image' | 'video';
  order: number;
  archivedAt?: string | null;
}

const SortableBackstageItem = ({ content, onArchive, onRestore, onDelete }: { content: BackstageContent, onArchive: (id: number) => void, onRestore: (id: number) => void, onDelete: (id: number) => void }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: content.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative group aspect-square bg-[#0c0c0c] border border-white/5 rounded-2xl overflow-hidden transition-all shadow-xl ${
        isDragging ? 'scale-105 shadow-2xl ring-2 ring-white/20' : ''
      }`}
    >
      {content.type === 'video' ? (
        <video 
          src={getDirectImageUrl(content.url)}
          className="w-full h-full object-cover pointer-events-none" 
          muted 
          loop 
          autoPlay 
        />
      ) : (
        <img 
          src={getDirectImageUrl(content.url)}
          className="w-full h-full object-cover pointer-events-none" 
        />
      )}
      
      {/* Drag Handle */}
      <div 
        {...attributes} 
        {...listeners}
        className="absolute top-3 left-3 p-2 bg-black/60 backdrop-blur-md rounded-xl opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing text-white/60 hover:text-white z-10"
      >
        <GripVertical size={16} />
      </div>

      <div className="absolute top-3 right-3 z-10">
        <div className={`p-1.5 rounded-lg backdrop-blur-md border ${
          content.type === 'video' ? 'bg-indigo-500/20 border-indigo-500/30 text-indigo-500' : 'bg-white/10 border-white/10 text-white/60'
        }`}>
          {content.type === 'video' ? <Film size={12} /> : <ImageIcon size={12} />}
        </div>
      </div>

      <div className="absolute inset-x-3 bottom-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <AdminRecordActions
          actions={[
            content.archivedAt
              ? {
                  label: "Restaurar",
                  title: "Restaurar bastidor?",
                  description: "A mídia voltará para a página pública de bastidores.",
                  onConfirm: () => onRestore(content.id),
                }
              : {
                  label: "Arquivar",
                  title: "Arquivar bastidor?",
                  description: "A mídia será ocultada sem apagar o arquivo físico.",
                  onConfirm: () => onArchive(content.id),
                },
            {
              label: "Excluir",
              title: "Excluir arquivo de bastidor permanentemente?",
              description: "Esta ação apaga o registro e o arquivo físico do servidor.",
              confirmText: "EXCLUIR",
              tone: "danger",
              icon: <Trash2 size={14} />,
              onConfirm: () => onDelete(content.id),
            },
          ]}
        />
      </div>
    </div>
  );
};

const BackstageManager = () => {
  const [contents, setContents] = useState<BackstageContent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const fetchBackstage = useCallback(async () => {
    try {
      const response = await api.get("/backstage", { params: showArchived ? { archived: "true" } : undefined });
      setContents(response.data.sort((a: any, b: any) => a.order - b.order));
    } catch (error) {
      console.error("Error fetching backstage:", error);
    } finally {
      setIsLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    fetchBackstage();
  }, [fetchBackstage]);

  const handleDragEnd = useCallback(async (event: any) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      setContents((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over.id);
        const newItems = arrayMove(items, oldIndex, newIndex);
        
        api.patch(`/backstage/reorder`, { ids: newItems.map(c => c.id) })
           .catch(() => toast.error("Falha ao salvar ordem"));
           
        return newItems;
      });
    }
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    const formData = new FormData();
    Array.from(files).forEach(file => {
      formData.append('files', file);
    });

    try {
      const response = await api.post('/backstage', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setContents(prev => [...prev, ...response.data]);
      toast.success("Conteúdo adicionado aos bastidores!");
    } catch (error) {
      console.error("Error uploading backstage:", error);
      toast.error("Erro ao subir arquivos");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.delete(`/backstage/${id}`, { data: { confirmation: "EXCLUIR" } });
      setContents(prev => prev.filter(c => c.id !== id));
      toast.success("Conteúdo removido");
    } catch (error) {
      console.error("Error deleting backstage content:", error);
      toast.error("Erro ao excluir");
    }
  };

  const handleArchive = async (id: number) => {
    try {
      await api.post(`/backstage/${id}/archive`);
      toast.success("Conteúdo arquivado");
      fetchBackstage();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar");
    }
  };

  const handleRestore = async (id: number) => {
    try {
      await api.post(`/backstage/${id}/restore`);
      toast.success("Conteúdo restaurado");
      fetchBackstage();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar");
    }
  };

  if (isLoading) {
      return (
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="animate-spin text-white/20" size={32} />
        </div>
      );
  }

  return (
    <div className="space-y-8 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Bastidores</h2>
          <div className="flex items-center gap-3">
            <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">Processo Criativo</p>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-white/5 bg-white/5 text-white/40">
                <Film size={10} />
                <span className="text-[9px] font-black uppercase tracking-widest">{contents.length} Clipes/Fotos</span>
            </div>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
            <input 
              type="file" 
              ref={fileInputRef}
              onChange={handleUpload}
              multiple
              accept="image/*,video/*"
              className="hidden"
            />
            <Button 
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="bg-white text-black hover:bg-white/90 h-12 px-6 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl"
            >
                {isUploading ? (
                  <Loader2 className="animate-spin" size={16} />
                ) : (
                  <>
                    <Upload size={16} className="mr-2" />
                    Subir Mídia
                  </>
                )}
            </Button>
            <Button onClick={() => setShowArchived((value) => !value)} variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
              {showArchived ? "Ver ativos" : "Ver arquivados"}
            </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
        <DndContext 
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext 
            items={contents.map(c => c.id)}
            strategy={rectSortingStrategy}
          >
            <AnimatePresence>
              {contents.map((content) => (
                <SortableBackstageItem 
                  key={content.id}
                  content={content}
                  onArchive={handleArchive}
                  onRestore={handleRestore}
                  onDelete={handleDelete}
                />
              ))}
            </AnimatePresence>
          </SortableContext>
        </DndContext>
      </div>
      
      {contents.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 border-2 border-dashed border-white/5 rounded-3xl text-white/10 gap-4">
              <Film size={48} strokeWidth={1} />
              <p className="text-[10px] uppercase tracking-widest font-black">Nenhum registro de bastidores</p>
          </div>
      )}
    </div>
  );
};

export default BackstageManager;
