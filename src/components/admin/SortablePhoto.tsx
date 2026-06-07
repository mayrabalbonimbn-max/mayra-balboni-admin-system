import { useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { X, Undo2, GripVertical, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDirectImageUrl } from "@/lib/api";

interface SortablePhotoProps {
  photo: any;
  isRemoved: boolean;
  onToggleRemove: (id: number) => void;
  onUpdateTags?: (id: number, tags: string[]) => void;
  isReorderMode?: boolean;
}

export const SortablePhoto = ({ photo, isRemoved, onToggleRemove, onUpdateTags, isReorderMode }: SortablePhotoProps) => {
  const [isTagging, setIsTagging] = useState(false);
  const [tagInput, setTagInput] = useState("");
  
  const CATEGORIES = ["Retrato", "Editorial", "Studio", "Externa", "Autoral"];
  const currentTags = photo.tags?.map((t: any) => t.name) || [];

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: photo.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0,
    opacity: isDragging ? 0.6 : 1,
  };

  const toggleCategory = (cat: string) => {
    if (!onUpdateTags) return;
    const newTags = currentTags.includes(cat) 
      ? currentTags.filter((t: string) => t !== cat) 
      : [...currentTags, cat];
    onUpdateTags(photo.id, newTags);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative group aspect-square border border-white/5 rounded-xl overflow-hidden shadow-xl transition-all ${
        isRemoved ? 'opacity-20 grayscale scale-95' : ''
      } ${isDragging ? 'scale-105 shadow-2xl ring-2 ring-white/20' : ''} ${
        isReorderMode ? 'ring-1 ring-white/20' : ''
      }`}
    >
      <img 
        src={getDirectImageUrl(photo.url)}
        alt="" 
        className={`w-full h-full object-cover pointer-events-none transition-all duration-500 ${
          isReorderMode ? 'scale-[0.8] rounded-lg' : ''
        }`} 
      />
      
      {/* Drag Handle - Always visible in reorder mode */}
      <div 
        {...attributes} 
        {...listeners}
        className={`absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px] transition-all cursor-grab active:cursor-grabbing text-white z-20 ${
          isReorderMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 pointer-events-none'
        }`}
      >
        <div className="bg-white text-black p-2.5 rounded-xl shadow-2xl scale-110">
          <GripVertical size={20} />
        </div>
      </div>

      {/* Tag Display */}
      <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1 z-10 pointer-events-none opacity-60 group-hover:opacity-100 transition-opacity">
        {photo.tags?.map((tag: any) => (
          <span key={tag.id} className="bg-black/60 backdrop-blur-md text-[8px] px-1.5 py-0.5 rounded-md text-white/80">
            {tag.name}
          </span>
        ))}
      </div>

      {/* Tag Editor Overlay - Compact for grid items */}
      <div className={`absolute inset-0 bg-black/90 flex flex-col items-center justify-center p-4 gap-4 transition-all duration-300 z-30 ${
        isTagging ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}>
        <p className="text-[9px] uppercase tracking-widest font-black text-white/30">Categorizar Ativo</p>
        
        {/* Category Selection Icons/Chips */}
        <div className="flex flex-wrap justify-center gap-1.5">
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => toggleCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-tight transition-all border ${
                currentTags.includes(cat)
                  ? "bg-white text-black border-white"
                  : "bg-white/5 text-white/40 border-white/5 hover:border-white/20"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="w-full h-[1px] bg-white/5" />

        <input 
          type="text"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => {
             if (e.key === 'Enter' && onUpdateTags) {
                onUpdateTags(photo.id, [...currentTags, tagInput]);
                setTagInput("");
                setIsTagging(false);
             }
             if (e.key === 'Escape') setIsTagging(false);
          }}
          autoFocus={isTagging}
          placeholder="+ Custom..."
          className="w-full bg-white/5 border border-white/5 rounded-lg h-10 px-3 text-[10px] text-white focus:outline-none focus:border-white/20"
        />
        <Button size="sm" variant="ghost" className="text-[10px] uppercase font-black text-white/20 h-6" onClick={() => setIsTagging(false)}>Fechar</Button>
      </div>

      <div className={`absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center backdrop-blur-sm gap-2 ${
        isTagging ? 'hidden' : ''
      }`}>
        <Button 
          type="button"
          variant="ghost" 
          size="icon"
          className="text-white hover:bg-white/10 rounded-full h-10 w-10 border border-white/20"
          onClick={() => onToggleRemove(photo.id)}
        >
          {isRemoved ? <Undo2 size={18} /> : <X size={18} />}
        </Button>
        <Button 
          type="button"
          variant="ghost" 
          size="icon"
          className="text-white hover:bg-white/10 rounded-full h-10 w-10 border border-white/20"
          onClick={() => setIsTagging(true)}
        >
          <Plus size={18} />
        </Button>
      </div>
    </div>
  );
};
