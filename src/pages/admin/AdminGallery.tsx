import { useEffect, useState, useCallback, useRef } from "react";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff, Loader2, Image as ImageIcon, Upload, Trash2, LayoutGrid, GripVertical, Plus, Shuffle } from "lucide-react";
import { toast } from "sonner";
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
import { Badge } from "@/components/ui/badge";
import { chunkFiles, prepareUploadFiles } from "@/lib/uploadBatches";

interface GalleryImage {
  id: number;
  type: 'cover' | 'photo' | 'mural';
  url: string;
  visible: boolean;
  projectTitle: string;
  order: number;
  homeOrder?: number;
  layoutSize?: 'S' | 'M' | 'L';
  tags?: { id: number; name: string }[];
}

const layoutSizes = ['S', 'M', 'L'] as const;

const getUploadErrorMessage = (error: unknown) => {
  const response = (error as any)?.response;
  if (response?.status === 413) {
    return "Arquivo muito grande. Tente uma imagem menor.";
  }
  const apiMessage = response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) {
    return apiMessage;
  }
  return "Erro ao fazer upload das fotos";
};

const getApiErrorMessage = (error: unknown, fallback: string) => {
  const response = (error as any)?.response;
  const apiMessage = response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;
  if (response?.status) return `${fallback} (HTTP ${response.status})`;
  return fallback;
};

const isUnsupportedIphoneImage = (file: File) => {
  const name = file.name.toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif") || file.type === "image/heic" || file.type === "image/heif";
};

const SortableMuralItem = ({ 
  image, 
  onToggle, 
  isUpdating, 
  onUpdateTags,
  availableTags,
  onDelete,
  isReorderMode,
  position,
  onLayoutSizeChange
}: { 
  image: GalleryImage, 
  onToggle: (img: GalleryImage) => void, 
  isUpdating: boolean,
  onUpdateTags: (id: number, type: string, tags: string[]) => void,
  availableTags: string[],
  onDelete?: (id: number) => void,
  isReorderMode: boolean,
  position: number,
  onLayoutSizeChange: (image: GalleryImage, size: 'S' | 'M' | 'L') => void
}) => {
  const [isTagging, setIsTagging] = useState(false);
  const [tagInput, setTagInput] = useState("");

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: `${image.type}-${image.id}` });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0
  };

  return (
    <motion.div
      ref={setNodeRef}
      style={style}
      layout
      className={`relative group aspect-square bg-[#0c0c0c] border border-white/5 rounded-2xl overflow-hidden transition-all shadow-xl ${
        !image.visible ? 'opacity-40 grayscale scale-95' : ''
      } ${isDragging ? 'scale-105 shadow-2xl ring-2 ring-white/20' : ''} ${
        isReorderMode ? 'ring-1 ring-white/10' : ''
      }`}
    >
      <img 
        src={getDirectImageUrl(image.url)}
        className={`w-full h-full object-cover transition duration-700 pointer-events-none ${
          isReorderMode ? 'scale-[0.85] rounded-xl' : 'group-hover:scale-110'
        }`} 
      />
      
      {/* Drag Handle - Always visible in reorder mode */}
      <div 
        {...attributes} 
        {...listeners}
        className={`absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[2px] transition-all cursor-grab active:cursor-grabbing text-white z-20 ${
          isReorderMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 pointer-events-none'
        }`}
      >
        <div className="bg-white text-black p-3 rounded-2xl shadow-2xl scale-110">
          <GripVertical size={24} />
        </div>
      </div>

      <div className="absolute top-3 left-3 z-20 rounded-lg border border-white/10 bg-black/55 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-white/70 backdrop-blur-md">
        #{position}
      </div>

      <div className="absolute left-3 top-12 z-20 flex overflow-hidden rounded-lg border border-white/10 bg-black/55 backdrop-blur-md">
        {layoutSizes.map((size) => {
          const active = (image.layoutSize || 'M') === size;
          return (
            <button
              key={size}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onLayoutSizeChange(image, size);
              }}
              className={`h-7 min-w-7 px-2 text-[9px] font-black transition-colors ${
                active ? 'bg-white text-black' : 'text-white/45 hover:bg-white/10 hover:text-white'
              }`}
              aria-label={`Tamanho ${size}`}
            >
              {size}
            </button>
          );
        })}
      </div>

      <div className="absolute top-3 right-3 flex gap-2 z-20">
        <div className={`px-2 py-1 rounded-lg text-[8px] font-black uppercase tracking-widest backdrop-blur-md border ${
          image.type === 'cover' ? 'bg-amber-500/20 border-amber-500/30 text-amber-500' : 
          image.type === 'mural' ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-500' :
          'bg-blue-500/20 border-blue-500/30 text-blue-500'
        }`}>
          {image.type === 'cover' ? 'Capa' : image.type === 'mural' ? 'Mural' : 'Projeto'}
        </div>
      </div>

      {/* Tags Display */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-1 z-10 opacity-60 group-hover:opacity-100 transition-opacity pointer-events-none">
        {image.tags?.map(tag => (
          <Badge key={tag.id} className="bg-black/60 text-[8px] px-1.5 py-0 border-none text-white/60">
            {tag.name}
          </Badge>
        ))}
      </div>

      {/* Tag Editor Overlay */}
      <div className={`absolute inset-0 bg-black/90 z-40 flex flex-col items-center justify-center p-6 gap-4 transition-all duration-300 ${
        isTagging ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}>
        <p className="text-[9px] uppercase tracking-[0.2em] font-black text-white/40">Categorizar Ativo</p>
        
        {/* Category Selection Chips */}
        <div className="flex flex-wrap justify-center gap-1.5">
          {(availableTags || []).map(cat => {
            const isSelected = image.tags?.some(t => t.name === cat);
            return (
              <button
                key={cat}
                onClick={() => {
                  const currentNames = image.tags?.map(t => t.name) || [];
                  const newTags = isSelected 
                    ? currentNames.filter(t => t !== cat) 
                    : [...currentNames, cat];
                  onUpdateTags(image.id, image.type, newTags);
                }}
                className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-tight transition-all border ${
                  isSelected
                    ? "bg-white text-black border-white"
                    : "bg-white/5 text-white/40 border-white/5 hover:border-white/20"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="w-full h-[1px] bg-white/5" />

        <input 
          type="text"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
               if (tagInput.trim()) {
                 onUpdateTags(image.id, image.type, [...(image.tags?.map(t => t.name) || []), tagInput.trim()]);
               }
               setTagInput("");
               setIsTagging(false);
            }
            if (e.key === 'Escape') setIsTagging(false);
          }}
          autoFocus={isTagging}
          placeholder="+ Custom..."
          className="w-full bg-white/5 border border-white/5 rounded-xl h-12 px-4 text-[10px] text-white focus:outline-none focus:border-white/20"
        />
        <Button variant="ghost" size="sm" className="text-[10px] uppercase font-black text-white/20 h-6" onClick={() => setIsTagging(false)}>Fechar</Button>
      </div>

      {/* Controls Overlay */}
      <div className={`absolute inset-0 bg-black/60 transition-opacity flex flex-col items-center justify-center gap-3 backdrop-blur-sm z-30 ${
        isTagging || isReorderMode ? 'opacity-0 pointer-events-none' : 'opacity-0 group-hover:opacity-100'
      }`}>
        <div className="flex items-center gap-2">
            <Button 
                variant={image.visible ? "destructive" : "secondary"}
                size="sm"
                className="h-10 px-4 rounded-xl font-bold text-[10px] uppercase tracking-widest"
                onClick={() => onToggle(image)}
                disabled={isUpdating}
            >
                {isUpdating ? <Loader2 className="animate-spin" size={14} /> : (image.visible ? <EyeOff size={14} className="mr-2" /> : <Eye size={14} className="mr-2" />)}
                {image.visible ? "Remover" : "Exibir"}
            </Button>
            
            <Button 
                variant="secondary"
                size="icon"
                className="h-10 w-10 rounded-xl bg-white/10 border border-white/10 text-white"
                onClick={() => setIsTagging(true)}
            >
                <Plus size={16} />
            </Button>

            {image.type === 'mural' && (
              <Button 
                  variant="destructive"
                  size="icon"
                  className="h-10 w-10 rounded-xl bg-red-500/20 border border-red-500/30 text-red-500 hover:bg-red-500 hover:text-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm("Deseja realmente excluir esta imagem do mural?")) {
                      onDelete?.(image.id);
                    }
                  }}
              >
                  <Trash2 size={16} />
              </Button>
            )}
        </div>
        <p className="text-[10px] text-white/40 font-medium px-4 text-center truncate w-full">
          {image.projectTitle}
        </p>
      </div>
    </motion.div>
  );
};

const AdminGallery = () => {
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState<string | null>(null);
  const [isUploadingMural, setIsUploadingMural] = useState(false);
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [hasOrderChanges, setHasOrderChanges] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchTags = async () => {
    try {
      const response = await api.get("/projects/admin/tags");
      const names = response.data.map((t: any) => t.name);
      setAvailableTags(names.length > 0 ? names : ["Retrato", "Editorial", "Studio", "Externa", "Autoral"]);
    } catch (error) {
      console.error("Error fetching tags:", error);
    }
  };

  useEffect(() => {
    fetchTags();
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const fetchImages = async () => {
    try {
      const response = await api.get("/projects/admin/all-images");
      // Use the order from backend which is already sorted by homeOrder
      setImages(response.data);
      setHasOrderChanges(false);
    } catch (error) {
      console.error("Error fetching images:", error);
      toast.error(getApiErrorMessage(error, "Erro ao carregar galeria"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchImages();
  }, []);

  const handleDragEnd = useCallback((event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setImages((items) => {
      const oldIndex = items.findIndex((i) => `${i.type}-${i.id}` === active.id);
      const newIndex = items.findIndex((i) => `${i.type}-${i.id}` === over.id);
      if (oldIndex < 0 || newIndex < 0) return items;

      const newItems = arrayMove(items, oldIndex, newIndex).map((item, index) => ({
        ...item,
        homeOrder: index,
      }));
      setHasOrderChanges(true);
      return newItems;
    });
  }, []);

  const saveGalleryOrder = useCallback(async () => {
    setIsSavingOrder(true);
    try {
      const itemsToReorder = images.map(i => ({ id: i.id, type: i.type, layoutSize: i.layoutSize || 'M' }));
      await api.patch(`/projects/admin/gallery/reorder`, { items: itemsToReorder });
      toast.success("Curadoria Home salva.");
      setHasOrderChanges(false);
      setIsReorderMode(false);
      await fetchImages();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Falha ao salvar nova ordem da galeria"));
    } finally {
      setIsSavingOrder(false);
    }
  }, [images]);

  const handleReorderButtonClick = useCallback(() => {
    if (isReorderMode || hasOrderChanges) {
      void saveGalleryOrder();
      return;
    }
    setIsReorderMode(true);
  }, [hasOrderChanges, isReorderMode, saveGalleryOrder]);

  const handleLayoutSizeChange = useCallback((image: GalleryImage, layoutSize: 'S' | 'M' | 'L') => {
    setImages((items) =>
      items.map((item) =>
        item.id === image.id && item.type === image.type
          ? { ...item, layoutSize }
          : item
      )
    );
    setHasOrderChanges(true);
  }, []);

  const handleShuffleGallery = useCallback(async () => {
    if (hasOrderChanges && !window.confirm("Existem alterações manuais ainda não salvas. Embaralhar agora vai substituir essa sequência. Continuar?")) {
      return;
    }

    setIsShuffling(true);
    try {
      const response = await api.post("/projects/admin/gallery/shuffle");
      setImages(response.data.items || []);
      setHasOrderChanges(false);
      setIsReorderMode(false);
      toast.success(response.data.message || "Mural embaralhado e salvo com sucesso.");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Falha ao embaralhar mural"));
    } finally {
      setIsShuffling(false);
    }
  }, [hasOrderChanges]);

  const toggleVisibility = async (image: GalleryImage) => {
    const updateId = `${image.type}-${image.id}`;
    setIsUpdating(updateId);
    
    try {
      let endpoint = '';
      if (image.type === 'cover') endpoint = `/projects/${image.id}/cover-visibility`;
      else if (image.type === 'photo') endpoint = `/projects/photos/${image.id}/visibility`;
      else if (image.type === 'mural') endpoint = `/projects/mural/${image.id}/visibility`;
      
      await api.patch(endpoint, { visible: !image.visible });
      
      setImages(prev => prev.map(img => {
        if (img.id === image.id && img.type === image.type) {
          return { ...img, visible: !img.visible };
        }
        return img;
      }));
      
      toast.success(image.visible ? "Removida do Mural" : "Adicionada ao Mural");
    } catch (error) {
      console.error("Error toggling visibility:", error);
      toast.error(getApiErrorMessage(error, "Erro ao atualizar visibilidade"));
    } finally {
      setIsUpdating(null);
    }
  };

  const handleUpdateTags = async (id: number, type: string, tags: string[]) => {
    try {
      let endpoint = '';
      if (type === 'mural') endpoint = `/projects/mural/${id}/tags`;
      else if (type === 'photo') endpoint = `/projects/photos/${id}/tags`;
      else if (type === 'cover') endpoint = `/projects/${id}/tags`;
      
      const response = await api.patch(endpoint, { tags });
      
      setImages(prev => prev.map(img => {
        if (img.id === id && img.type === type) {
          return { ...img, tags: response.data.tags };
        }
        return img;
      }));
      toast.success("Tags atualizadas");
    } catch (error) {
      console.error("Error updating tags:", error);
      toast.error(getApiErrorMessage(error, "Erro ao atualizar tags"));
    }
  };

  const handleDeleteMural = async (id: number) => {
    try {
      await api.delete(`/projects/mural/${id}`);
      setImages(prev => prev.filter(img => !(img.id === id && img.type === 'mural')));
      toast.success("Imagem removida do mural");
    } catch (error) {
      console.error("Error deleting mural photo:", error);
      toast.error(getApiErrorMessage(error, "Erro ao excluir imagem"));
    }
  };

  const handleMuralUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const unsupportedFile = Array.from(files).find(isUnsupportedIphoneImage);
    if (unsupportedFile) {
      toast.error(`"${unsupportedFile.name}" está em HEIC/HEIF. Exporte como JPG, PNG ou WebP e tente novamente.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploadingMural(true);
    const newPhotos: GalleryImage[] = [];

    try {
      const preparedFiles = await prepareUploadFiles(files, { maxDimension: 2400, quality: 0.84 });
      const batches = chunkFiles(preparedFiles);

      for (const batch of batches) {
        const formData = new FormData();
        batch.forEach(file => {
          formData.append('photos', file);
        });

        const response = await api.post('/projects/mural', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });

        newPhotos.push(...response.data.map((p: any) => ({
          id: p.id,
          type: 'mural' as const,
          url: p.url,
          visible: p.visible,
          projectTitle: 'Mural',
          order: p.order || 0,
          homeOrder: p.order || 0,
          layoutSize: p.layoutSize || 'M',
          tags: []
        })));
      }

      setImages(prev => [...prev, ...newPhotos]);
      toast.success(`${newPhotos.length} foto(s) adicionada(s) com sucesso!`);
    } catch (error) {
      console.error("Error uploading mural photos:", error);
      if (newPhotos.length) {
        setImages(prev => [...prev, ...newPhotos]);
      }
      toast.error(
        newPhotos.length
          ? `${getUploadErrorMessage(error)} ${newPhotos.length} foto(s) foram adicionada(s) antes da falha.`
          : getUploadErrorMessage(error)
      );
    } finally {
      setIsUploadingMural(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="animate-spin text-white/20" size={32} />
      </div>
    );
  }

  const activeCount = images.filter((image) => image.visible).length;

  return (
    <div className="space-y-8 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Curadoria Home</h2>
          <div className="flex items-center gap-3">
            <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black">Organização Visual</p>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-white/5 bg-white/5 text-white/40">
                <LayoutGrid size={10} />
                <span className="text-[9px] font-black uppercase tracking-widest">
                  {activeCount} ativos · {images.length} total
                </span>
            </div>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
            <Button
                variant="secondary"
                onClick={handleShuffleGallery}
                disabled={isShuffling || isSavingOrder || isUploadingMural || activeCount < 2}
                className="h-12 px-6 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl bg-white/5 text-white/40 border-white/5 hover:bg-white/10"
            >
                {isShuffling ? (
                  <Loader2 size={16} className="mr-2 animate-spin" />
                ) : (
                  <Shuffle size={16} className="mr-2" />
                )}
                Embaralhar mural
            </Button>

            <Button
                variant={isReorderMode ? "default" : "secondary"}
                onClick={handleReorderButtonClick}
                disabled={isSavingOrder || isShuffling}
                className={`h-12 px-6 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl transition-all ${
                  isReorderMode || hasOrderChanges ? 'bg-white text-black hover:bg-white/90 ring-4 ring-white/10' : 'bg-white/5 text-white/40 border-white/5'
                }`}
            >
                {isSavingOrder ? (
                  <Loader2 size={16} className="mr-2 animate-spin" />
                ) : (
                  <GripVertical size={16} className={`mr-2 ${isReorderMode ? 'animate-pulse' : ''}`} />
                )}
                {hasOrderChanges ? "Salvar curadoria" : isReorderMode ? "Salvar Ordem Atual" : "Reordenar"}
            </Button>

            <input 
              type="file" 
              ref={fileInputRef}
              onChange={handleMuralUpload}
              multiple
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="hidden"
            />
            <Button 
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingMural}
                className="bg-white text-black hover:bg-white/90 h-12 px-6 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl"
            >
                {isUploadingMural ? (
                  <Loader2 className="animate-spin" size={16} />
                ) : (
                  <>
                    <Upload size={16} className="mr-2" />
                    Upload Direto
                  </>
                )}
            </Button>
        </div>
      </div>

      {images.length === 0 ? (
        <div className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-3xl border border-white/5 bg-white/[0.02] px-6 text-center">
          <ImageIcon className="text-white/10" size={44} strokeWidth={1} />
          <div>
            <p className="text-sm font-bold text-white/35">Nenhuma foto na curadoria ainda.</p>
            <p className="mt-2 text-[10px] font-black uppercase tracking-widest text-white/20">
              Use Upload Direto para adicionar imagens ao mural público.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
          <DndContext 
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext 
              items={images.map(img => `${img.type}-${img.id}`)}
              strategy={rectSortingStrategy}
            >
              <AnimatePresence>
                {images.map((image, index) => (
                  <SortableMuralItem 
                    key={`${image.type}-${image.id}`}
                    image={image}
                    onToggle={toggleVisibility}
                    isUpdating={isUpdating === `${image.type}-${image.id}`}
                    onUpdateTags={handleUpdateTags}
                    availableTags={availableTags}
                    onDelete={handleDeleteMural}
                    isReorderMode={isReorderMode}
                    position={index + 1}
                    onLayoutSizeChange={handleLayoutSizeChange}
                  />
                ))}
              </AnimatePresence>
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
};

export default AdminGallery;
