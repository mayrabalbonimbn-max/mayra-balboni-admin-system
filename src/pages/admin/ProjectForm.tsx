import { useEffect, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Upload, X, Loader2, Undo2, ArrowLeft, Image as ImageIcon, Plus, BadgeCheck, Globe, EyeOff, Tag as TagIcon, GripVertical } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  DndContext, 
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { SortablePhoto } from "@/components/admin/SortablePhoto";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { prepareUploadFiles } from "@/lib/uploadBatches";

const projectSchema = z.object({
  title: z.string().min(1, "O título é obrigatório"),
  slug: z.string().min(1, "O slug é obrigatório"),
  category: z.string().min(1, "A categoria é obrigatória"),
  year: z.string().min(1, "O ano é obrigatório"),
  description: z.string().min(1, "A descrição é obrigatória"),
  aspect: z.enum(["portrait", "landscape", "square"]),
  status: z.enum(["published", "draft", "archived"]),
});

type ProjectFormValues = z.infer<typeof projectSchema>;

const getApiErrorMessage = (error: any, fallback: string) => {
  const apiMessage = error?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;
  if (error?.response?.status) return `${fallback} (HTTP ${error.response.status})`;
  return fallback;
};

const isUnsupportedIphoneImage = (file: File) => {
  const name = file.name.toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif") || file.type === "image/heic" || file.type === "image/heif";
};

const isAllowedProjectImage = (file: File) => {
  const name = file.name.toLowerCase();
  const hasAllowedExtension = /\.(jpe?g|png|webp)$/i.test(name);
  return hasAllowedExtension && ["image/jpeg", "image/png", "image/webp"].includes(file.type);
};

const validateSelectedImages = (files: File[]) => {
  const unsupportedIphone = files.find(isUnsupportedIphoneImage);
  if (unsupportedIphone) {
    return `"${unsupportedIphone.name}" está em HEIC/HEIF. Exporte como JPG, PNG ou WebP e tente novamente.`;
  }

  const invalid = files.find((file) => !isAllowedProjectImage(file));
  if (invalid) {
    return `"${invalid.name}" não é aceito. Use JPG, PNG ou WebP.`;
  }

  return null;
};

const ProjectForm = () => {
  const { id } = useParams();
  const isEditing = !!id;
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [existingPhotos, setExistingPhotos] = useState<any[]>([]);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<number[]>([]);
  const [existingCover, setExistingCover] = useState("");
  const [isReorderMode, setIsReorderMode] = useState(false);
  
  // Tags
  const [tagInput, setTagInput] = useState("");
  const [tags, setTags] = useState<string[]>([]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      title: "",
      slug: "",
      category: "Editorial",
      year: new Date().getFullYear().toString(),
      description: "",
      aspect: "portrait",
      status: "published",
    },
  });

  useEffect(() => {
    if (isEditing) {
      const fetchProject = async () => {
        try {
          const response = await api.get(`/projects/admin/by-id/${id}`);
          const p = response.data;
          form.reset({
            title: p.title,
            slug: p.slug,
            category: p.category,
            year: p.year?.toString() || "",
            description: p.description,
            aspect: p.aspect as any,
            status: (p.status as any) || "published",
          });
          setExistingCover(p.coverImage);
          setExistingPhotos(p.images?.sort((a: any, b: any) => (a.order || 0) - (b.order || 0)) || []);
          setTags(p.tags?.map((t: any) => t.name) || []);
	        } catch (error) {
	          console.error("Error fetching project:", error);
	          toast.error(getApiErrorMessage(error, "Erro ao carregar dados do projeto"));
	        }
	      };
	      fetchProject();
    }
  }, [id, isEditing, form]);

  const handleDragEnd = useCallback(async (event: any) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      setExistingPhotos((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over.id);
        const newItems = arrayMove(items, oldIndex, newIndex);
        
        // Update order in background
        const photoIds = newItems.map(p => p.id);
        api.patch(`/projects/${id}/photos/reorder`, { photoIds })
           .catch(() => toast.error("Falha ao salvar nova ordem"));
           
        return newItems;
      });
    }
  }, [id]);

  const toggleRemovePhoto = (photoId: number) => {
    if (removedPhotoIds.includes(photoId)) {
      setRemovedPhotoIds(prev => prev.filter(pid => pid !== photoId));
    } else {
      setRemovedPhotoIds(prev => [...prev, photoId]);
    }
  };

  const updatePhotoTags = async (photoId: number, newTags: string[]) => {
    try {
      const response = await api.patch(`/projects/photos/${photoId}/tags`, { tags: newTags });
      setExistingPhotos(prev => prev.map(p => p.id === photoId ? response.data : p));
      toast.success("Tags da foto atualizadas");
    } catch (error) {
      console.error("Error updating photo tags:", error);
      toast.error("Erro ao atualizar tags");
    }
  };

  const [availableTags, setAvailableTags] = useState<string[]>([]);

  useEffect(() => {
    const fetchTags = async () => {
      try {
        const response = await api.get("/projects/admin/tags");
        const names = response.data.map((t: any) => t.name);
        setAvailableTags(names.length > 0 ? names : ["Retrato", "Editorial", "Studio", "Externa", "Autoral"]);
      } catch (error) {
        console.error("Error fetching tags:", error);
      }
    };
    fetchTags();
  }, []);

  const toggleTag = (tag: string) => {
    if (tags.includes(tag)) {
      setTags(tags.filter(t => t !== tag));
    } else {
      setTags([...tags, tag]);
    }
  };

  const addTag = (e?: React.KeyboardEvent) => {
    if (e && e.key !== 'Enter') return;
    if (e) e.preventDefault();
    
    const trimmed = tagInput.trim();
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed]);
      setTagInput("");
    }
  };

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const onSubmit = async (values: ProjectFormValues) => {
    setIsLoading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      Object.entries(values).forEach(([key, value]) => formData.append(key, value));
      formData.append("tags", JSON.stringify(tags));

      if (coverImage) {
        const preparedCover = await prepareUploadFiles([coverImage], { maxDimension: 2600, quality: 0.84 });
        formData.append("coverImage", preparedCover[0]);
      }

      if (photos.length > 0) {
        const preparedPhotos = await prepareUploadFiles(photos, { maxDimension: 2600, quality: 0.84 });
        preparedPhotos.forEach(photo => {
          formData.append("photos", photo);
        });
      }

      if (isEditing && removedPhotoIds.length > 0) {
        removedPhotoIds.forEach(pid => {
          formData.append("removedPhotos", pid.toString());
        });
      }

      const axiosConfig = {
        onUploadProgress: (progressEvent: any) => {
          const total = progressEvent.total || 1;
          const percentCompleted = Math.round((progressEvent.loaded * 100) / total);
          setUploadProgress(percentCompleted);
        }
      };

      if (isEditing) {
        await api.put(`/projects/${id}`, formData, axiosConfig);
        toast.success("Projeto atualizado com sucesso!");
      } else {
        await api.post("/projects", formData, axiosConfig);
        toast.success("Projeto criado com sucesso!");
      }
      navigate("/admin/projects");
    } catch (error: any) {
      console.error("Submission error:", error?.response?.data || error);
      toast.error(getApiErrorMessage(error, "Erro ao salvar projeto"));
    } finally {
      setIsLoading(false);
      setUploadProgress(0);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-4xl mx-auto space-y-12 pb-32"
    >
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Button 
            variant="ghost" 
            onClick={() => navigate("/admin")}
            className="h-12 w-12 rounded-xl bg-white/5 border border-white/5 text-white/40 hover:text-white hover:bg-white/10"
          >
            <ArrowLeft size={18} />
          </Button>
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-white mb-1">
              {isEditing ? "Editar Manifesto" : "Novo Manifesto"}
            </h2>
            <div className="flex items-center gap-3">
              <p className="text-white/20 text-xs uppercase tracking-[0.2em] font-black">Área de Criação</p>
              {isEditing && (
                <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full border ${
                  form.getValues("status") === 'published' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                }`}>
                  {form.getValues("status") === 'published' ? <Globe size={10} /> : <EyeOff size={10} />}
                  <span className="text-[9px] font-black uppercase tracking-widest">{form.getValues("status")}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl p-10 shadow-2xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-10">
            {/* Basic Info Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Título do Projeto</FormLabel>
                    <FormControl>
                      <Input {...field} className="bg-white/5 border-white/5 h-14 rounded-xl focus:border-white/20 transition-all text-base font-medium" />
                    </FormControl>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Visibilidade</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="bg-white/5 border-white/5 h-14 rounded-xl focus:ring-0 focus:border-white/20 transition-all text-base font-medium">
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="bg-[#0c0c0c] border border-white/10 rounded-xl text-white">
                        <SelectItem value="published">Público (Site)</SelectItem>
                        <SelectItem value="draft">Rascunho (Privado)</SelectItem>
                        <SelectItem value="archived">Arquivado</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="slug"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Identificador URL</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="meu-ensaio-2024" className="bg-white/5 border-white/5 h-14 rounded-xl focus:border-white/20 transition-all text-base font-medium" />
                    </FormControl>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Categoria Principal</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="bg-white/5 border-white/5 h-14 rounded-xl focus:ring-0 focus:border-white/20 transition-all text-base font-medium">
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="bg-[#0c0c0c] border border-white/10 rounded-xl text-white">
                        <SelectItem value="Editorial">Editorial</SelectItem>
                        <SelectItem value="Fine Art">Fine Art</SelectItem>
                        <SelectItem value="Pessoal">Pessoal</SelectItem>
                        <SelectItem value="Retrato">Retrato</SelectItem>
                        <SelectItem value="Autoral">Autoral</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-red-400 text-[10px]" />
                  </FormItem>
                )}
              />
            </div>

            {/* Tags / Multiple Categories */}
            <div className="space-y-6">
              <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Categorias & Taxonomia (Multiseção)</FormLabel>
              
              {/* Quick Select Categories */}
              <div className="flex flex-wrap gap-3 mb-4">
                {availableTags.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleTag(cat)}
                    className={cn(
                      "px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border",
                      tags.includes(cat) 
                        ? "bg-white text-black border-white shadow-[0_0_20px_rgba(255,255,255,0.1)]" 
                        : "bg-white/5 text-white/30 border-white/5 hover:border-white/20 hover:text-white"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 p-4 bg-white/5 border border-white/5 rounded-2xl min-h-[56px] items-center">
                {tags.filter(t => !availableTags.includes(t)).map(tag => (
                  <Badge key={tag} className="bg-white/10 text-white hover:bg-white/20 px-3 py-1 rounded-lg flex items-center gap-2 border-none">
                    <span className="text-[11px] font-bold tracking-wide">{tag}</span>
                    <X size={12} className="cursor-pointer text-white/40 hover:text-white" onClick={() => removeTag(tag)} />
                  </Badge>
                ))}
                <input 
                  type="text" 
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={addTag}
                  placeholder="Extra tags..."
                  className="bg-transparent border-none outline-none text-sm text-white flex-1 min-w-[200px]"
                />
              </div>
              <p className="text-[10px] text-white/20 ml-1 italic flex items-center gap-1.5"><TagIcon size={10} /> Dica: Uma mesma foto pode estar em várias categorias ao mesmo tempo.</p>
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem className="space-y-3">
                  <FormLabel className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1">Narrativa do Projeto</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={6} className="bg-white/5 border-white/5 rounded-2xl focus:border-white/20 transition-all text-base leading-relaxed p-6" />
                  </FormControl>
                  <FormMessage className="text-red-400 text-[10px]" />
                </FormItem>
              )}
            />

            {/* Visual Assets Section */}
            <div className="space-y-8 pt-6 border-t border-white/5">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-1 bg-white rounded-full" />
                  <span className="text-[10px] uppercase tracking-[0.3em] font-black text-white/60">Ativos Visuais</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
                  {/* Cover Upload */}
                  <div className="space-y-4">
                    <FormLabel className="text-[11px] font-bold text-white/80">Imagem de Capa</FormLabel>
                    <div className="relative group aspect-[3/4] rounded-2xl overflow-hidden bg-white/5 border border-white/5">
                        {(coverImage || existingCover) ? (
                           <img 
                            src={coverImage ? URL.createObjectURL(coverImage) : getDirectImageUrl(existingCover)}
                            className="w-full h-full object-cover group-hover:scale-110 transition duration-700" 
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-white/10 gap-3">
                             <ImageIcon size={48} strokeWidth={1} />
                             <span className="text-[10px] uppercase tracking-widest">Aguardando Capa</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-sm">
                           <Button 
                              type="button" 
                              variant="outline" 
                              onClick={() => document.getElementById("cover")?.click()}
                              className="bg-white text-black hover:bg-white font-bold h-10 rounded-xl"
                            >
                              Substituir Imagem
                            </Button>
                        </div>
                    </div>
                    <Input 
                      type="file" 
                      id="cover" 
                      className="hidden" 
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (!file) return;
                        const error = validateSelectedImages([file]);
                        if (error) {
                          toast.error(error);
                          e.currentTarget.value = "";
                          return;
                        }
                        setCoverImage(file);
                      }}
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    />
                  </div>

                  <div className="space-y-8">
                    {/* Orientation Select */}
                    <FormField
                        control={form.control}
                        name="aspect"
                        render={({ field }) => (
                        <div className="space-y-4">
                            <FormLabel className="text-[11px] font-bold text-white/80">Layout de Grade</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                            <FormControl>
                                <SelectTrigger className="bg-white/5 border-white/5 h-14 rounded-xl focus:ring-0 focus:border-white/20 transition-all text-sm">
                                <SelectValue placeholder="Selecione a proporção" />
                                </SelectTrigger>
                            </FormControl>
                            <SelectContent className="bg-[#0c0c0c] border border-white/10 rounded-xl text-white">
                                <SelectItem value="portrait">Vertical (Portrait)</SelectItem>
                                <SelectItem value="landscape">Horizontal (Landscape)</SelectItem>
                                <SelectItem value="square">Quadrado (Square)</SelectItem>
                            </SelectContent>
                            </Select>
                            <p className="text-[10px] text-white/20 leading-relaxed italic">
                            Define como o projeto será apresentado na galeria principal.
                            </p>
                        </div>
                        )}
                    />
                    
                    <FormField
                        control={form.control}
                        name="year"
                        render={({ field }) => (
                        <FormItem className="space-y-3">
                            <FormLabel className="text-[11px] font-bold text-white/80">Ano de Produção</FormLabel>
                            <FormControl>
                            <Input {...field} className="bg-white/5 border-white/5 h-14 rounded-xl focus:border-white/20 transition-all text-sm font-medium" />
                            </FormControl>
                            <FormMessage className="text-red-400 text-[10px]" />
                        </FormItem>
                        )}
                    />
                  </div>
                </div>
            </div>

            {/* Gallery Section */}
            <div className="space-y-6 pt-6 border-t border-white/5">
                  <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                      <div className="w-1.5 h-1.5 bg-white rounded-full shadow-[0_0_10px_rgba(255,255,255,0.4)]" />
                      <span className="text-[11px] font-black uppercase tracking-[0.4em] text-white/80">Galeria do Projeto</span>
                      <span className="text-[10px] font-medium text-white/20 ml-2">{existingPhotos.length} ativos</span>
                    </div>

                    <div className="flex items-center gap-3">
                      <Button
                        type="button"
                        variant={isReorderMode ? "default" : "secondary"}
                        onClick={() => setIsReorderMode(!isReorderMode)}
                        className={cn(
                          "h-10 px-6 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-xl transition-all",
                          isReorderMode ? "bg-white text-black hover:bg-white/90 ring-4 ring-white/10" : "bg-white/5 text-white/30 border-white/5"
                        )}
                      >
                        <GripVertical size={14} className={cn("mr-2", isReorderMode && "animate-pulse")} />
                        {isReorderMode ? "Salvar Ordem" : "Reordenar"}
                      </Button>

                      <Button 
                        type="button" 
                        variant="outline" 
                        onClick={() => document.getElementById("photos")?.click()}
                        className="bg-white/5 border-white/5 hover:bg-white/10 text-white/40 h-10 px-4 rounded-xl font-black text-[10px] uppercase tracking-widest"
                      >
                        <Plus size={14} className="mr-2" />
                        Add Fotos
                      </Button>
                    </div>
                  </div>

                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  <DndContext 
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext 
                      items={existingPhotos.map(p => p.id)}
                      strategy={rectSortingStrategy}
                    >
                      <AnimatePresence>
                        {/* Existing Photos */}
                        {existingPhotos.map((photo) => (
                          <SortablePhoto
                            key={photo.id}
                            photo={photo}
                            isRemoved={removedPhotoIds.includes(photo.id)}
                            onToggleRemove={toggleRemovePhoto}
                            onUpdateTags={updatePhotoTags}
                            isReorderMode={isReorderMode}
                          />
                        ))}
                      </AnimatePresence>
                    </SortableContext>
                  </DndContext>
                  
                  {/* New Photos Preview */}
                  {photos.map((photo, index) => (
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      key={`new-${index}`} 
                      className="relative ring-1 ring-emerald-500/30 aspect-square border border-emerald-500/20 rounded-xl overflow-hidden bg-emerald-500/5 flex items-center justify-center group shadow-[0_0_20px_rgba(16,185,129,0.05)]"
                    >
                      <img src={URL.createObjectURL(photo)} alt="" className="absolute inset-0 w-full h-full object-cover transition duration-500 group-hover:scale-110" />
                      <div className="absolute top-2 left-2 px-1.5 py-0.5 bg-emerald-500 text-[8px] font-black uppercase tracking-widest text-black rounded-md z-10">Novo</div>
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-sm">
                        <Button 
                          type="button"
                          variant="destructive" 
                          size="icon" 
                          className="bg-red-600 hover:bg-red-700 h-10 w-10 rounded-full shadow-lg" 
                          onClick={() => setPhotos(photos.filter((_, i) => i !== index))}
                        >
                          <X size={18} />
                        </Button>
                      </div>
                    </motion.div>
                  ))}

                  {/* Add More Button */}
                  <button 
                    type="button" 
                    onClick={() => document.getElementById("photos")?.click()}
                    className="aspect-square rounded-xl border border-white/5 border-dashed bg-white/[0.02] flex flex-col items-center justify-center text-white/20 hover:text-white/60 hover:bg-white/[0.04] transition-all group"
                  >
                    <Plus size={24} className="group-hover:scale-110 transition-transform mb-2" strokeWidth={1} />
                    <span className="text-[10px] font-black uppercase tracking-widest">Incluir</span>
                  </button>
                </div>

                {existingPhotos.length === 0 && photos.length === 0 ? (
                  <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-5 py-4 text-center text-[10px] font-black uppercase tracking-widest text-white/28">
                    Adicione fotos para publicar este projeto.
                  </div>
                ) : null}

                <Input 
                  type="file" 
                  id="photos" 
                  className="hidden" 
                  multiple 
                  onChange={(e) => {
                    if (e.target.files) {
                      const selected = Array.from(e.target.files);
                      const error = validateSelectedImages(selected);
                      if (error) {
                        toast.error(error);
                        e.currentTarget.value = "";
                        return;
                      }
                      setPhotos([...photos, ...selected]);
                      e.currentTarget.value = "";
                    }
                  }}
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                />
            </div>

            {/* Submition Action */}
            <div className="pt-10 border-t border-white/5">
                <Button 
                  type="submit" 
                  className="w-full bg-white text-black hover:bg-white/90 h-16 text-xs font-black uppercase tracking-[0.3em] rounded-2xl shadow-[0_0_40px_rgba(255,255,255,0.05)] transition-all active:scale-[0.98]" 
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <div className="flex items-center gap-4">
                      <motion.div 
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                        className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full"
                      />
                      <span>
                        {uploadProgress > 0 ? `Subindo Visuais ${uploadProgress}%` : "Sincronizando..."}
                      </span>
                    </div>
                  ) : (
                    isEditing ? "Confirmar Edição" : "Publicar Manifesto"
                  )}
                </Button>
            </div>
          </form>
        </Form>
      </div>
    </motion.div>
  );
};

export default ProjectForm;
