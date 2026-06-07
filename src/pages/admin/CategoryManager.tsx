import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Tag as TagIcon, 
  Plus, 
  Loader2, 
  Hash, 
  FilesIcon,
  Search
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";

interface Tag {
  id: number;
  name: string;
  archivedAt?: string | null;
  _count: {
    projects: number;
    photos: number;
    muralPhotos: number;
  };
}

const CategoryManager = () => {
  const [tags, setTags] = useState<Tag[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [newTagName, setNewTagName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const fetchTags = useCallback(async () => {
    try {
      const response = await api.get("/projects/admin/tags", { params: showArchived ? { archived: "true" } : undefined });
      setTags(response.data);
    } catch (error) {
      console.error("Error fetching tags:", error);
      toast.error("Erro ao carregar categorias");
    } finally {
      setIsLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;

    setIsCreating(true);
    try {
      await api.post("/projects/admin/tags", { name: newTagName.trim() });
      toast.success("Categoria criada com sucesso!");
      setNewTagName("");
      fetchTags();
    } catch (error) {
      console.error("Error creating tag:", error);
      toast.error("Erro ao criar categoria");
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteTag = async (id: number) => {
    try {
      await api.delete(`/projects/admin/tags/${id}`, { data: { confirmation: "EXCLUIR" } });
      setTags(prev => prev.filter(t => t.id !== id));
      toast.success("Categoria excluída!");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao excluir categoria");
    }
  };

  const archiveTag = async (id: number) => {
    try {
      await api.post(`/projects/admin/tags/${id}/archive`);
      toast.success("Categoria arquivada");
      fetchTags();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao arquivar categoria");
    }
  };

  const restoreTag = async (id: number) => {
    try {
      await api.post(`/projects/admin/tags/${id}/restore`);
      toast.success("Categoria restaurada");
      fetchTags();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao restaurar categoria");
    }
  };

  const filteredTags = tags.filter(t => 
    t.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalUsage = (tag: Tag) => 
    tag._count.projects + tag._count.photos + tag._count.muralPhotos;

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-12 pb-32"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Categorias & Tags</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">
            Taxonomia Digital & Organização do Acervo
          </p>
        </div>

        <form onSubmit={handleCreateTag} className="flex gap-3">
          <Input 
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="Nova Categoria..."
            className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20 w-64"
          />
          <Button 
            disabled={isCreating}
            className="bg-white text-black hover:bg-white/90 h-12 px-6 rounded-xl font-bold"
          >
            {isCreating ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />}
          </Button>
        </form>
      </div>

      <div className="relative max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
          <Input 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar categorias..."
            className="bg-white/5 border-white/5 h-12 pl-12 rounded-2xl focus:border-white/20"
          />
          <Button onClick={() => setShowArchived((value) => !value)} variant="outline" className="mt-3 h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
            {showArchived ? "Ver ativas" : "Ver arquivadas"}
          </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="animate-spin text-white/20" size={32} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
          <AnimatePresence>
            {filteredTags.map((tag) => (
              <motion.div
                key={tag.id}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="group relative bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-2xl p-6 hover:border-white/10 transition-all hover:bg-white/[0.02]"
              >
                <div className="flex justify-between items-start mb-4">
                    <div className="p-2 bg-white/5 rounded-lg">
                        <Hash size={14} className="text-white/30" />
                    </div>
                    <div className="w-32 opacity-0 transition-all group-hover:opacity-100">
                      <AdminRecordActions
                        actions={[
                          tag.archivedAt
                            ? {
                                label: "Restaurar",
                                title: "Restaurar categoria?",
                                description: "A categoria voltará para uso público/admin.",
                                onConfirm: () => restoreTag(tag.id),
                              }
                            : {
                                label: "Arquivar",
                                title: "Arquivar categoria?",
                                description: "A categoria será ocultada sem remover vínculos de projetos/fotos.",
                                onConfirm: () => archiveTag(tag.id),
                              },
                          {
                            label: "Excluir",
                            title: "Excluir categoria permanentemente?",
                            description: `Só categorias sem uso podem ser excluídas. Uso atual: ${totalUsage(tag)} ativos.`,
                            confirmText: "EXCLUIR",
                            tone: "danger",
                            disabled: totalUsage(tag) > 0,
                            disabledReason: "Categoria em uso deve ser arquivada.",
                            onConfirm: () => handleDeleteTag(tag.id),
                          },
                        ]}
                      />
                    </div>
                </div>
                
                <h4 className="text-sm font-bold text-white mb-4 truncate pr-4">{tag.name}</h4>
                
                <div className="flex flex-wrap gap-2 opacity-40 group-hover:opacity-80 transition-opacity">
                    <div className="flex items-center gap-1.5 px-2 py-1 bg-white/5 rounded-lg border border-white/5">
                        <FilesIcon size={10} />
                        <span className="text-[10px] font-black uppercase tracking-widest">{totalUsage(tag)} Usos</span>
                    </div>
                </div>
                
                <div className="absolute top-1/2 right-4 -translate-y-1/2 text-white/[0.02] pointer-events-none group-hover:text-white/[0.05] transition-all">
                    <TagIcon size={80} />
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
      
      {filteredTags.length === 0 && !isLoading && (
          <div className="text-center py-24">
              <TagIcon className="mx-auto h-12 w-12 text-white/5 mb-4" />
              <p className="text-white/20 text-sm font-medium italic">Nenhuma categoria encontrada.</p>
          </div>
      )}
    </motion.div>
  );
};

export default CategoryManager;
