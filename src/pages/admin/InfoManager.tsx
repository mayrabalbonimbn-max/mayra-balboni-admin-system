import { useEffect, useState } from "react";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2, Save, User as UserIcon, Image as ImageIcon, Info } from "lucide-react";
import { motion } from "framer-motion";

const InfoManager = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [settings, setSettings] = useState<any>({
    bioTitle: "Sobre",
    bioText: "",
    bioImage: ""
  });
  const [newBioImage, setNewBioImage] = useState<File | null>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await api.get("/settings");
        setSettings(response.data);
      } catch (error) {
        console.error("Error fetching settings:", error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    
    const formData = new FormData();
    formData.append("bioTitle", settings.bioTitle);
    formData.append("bioText", settings.bioText);
    
    if (newBioImage) {
      formData.append("bioImage", newBioImage);
    }

    try {
      const response = await api.put("/settings", formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      setSettings(response.data);
      setNewBioImage(null);
      toast.success("Informações da Bio atualizadas!");
    } catch (error) {
      console.error("Error updating settings:", error);
      toast.error("Erro ao salvar informações");
    } finally {
      setIsSaving(false);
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
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-4xl space-y-12 pb-32"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Infos (Sobre)</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black italic">Release & Manifesto Pessoal</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-10">
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl p-10 space-y-8">
            <div className="flex items-center gap-3 border-b border-white/5 pb-4">
              <UserIcon size={18} className="text-white/40" />
              <h3 className="text-sm font-bold uppercase tracking-widest text-white/80">Gestão de Identidade</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
              <div className="space-y-6">
                <div>
                  <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Título da Página</label>
                  <Input 
                    value={settings.bioTitle} 
                    onChange={(e) => setSettings({ ...settings, bioTitle: e.target.value })}
                    className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Texto da Bio</label>
                  <Textarea 
                    value={settings.bioText} 
                    onChange={(e) => setSettings({ ...settings, bioText: e.target.value })}
                    rows={12}
                    className="bg-white/5 border-white/5 rounded-2xl focus:border-white/20 leading-relaxed p-6 text-sm text-white/80"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Retrato Principal</label>
                <div className="relative group aspect-[4/5] rounded-3xl overflow-hidden bg-white/5 border border-white/5 group shadow-2xl">
                    {(newBioImage || settings.bioImage) ? (
                        <img 
                        src={newBioImage ? URL.createObjectURL(newBioImage) : getDirectImageUrl(settings.bioImage)}
                        className="w-full h-full object-cover transition duration-700 group-hover:scale-110" 
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-white/10 gap-3">
                            <ImageIcon size={40} strokeWidth={1} />
                            <span className="text-[10px] uppercase tracking-widest">Aguardando Imagem</span>
                        </div>
                    )}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-sm z-10">
                        <Button 
                            type="button" 
                            variant="secondary" 
                            onClick={() => document.getElementById("bioImage")?.click()}
                            className="bg-white text-black font-bold h-12 rounded-2xl px-8 shadow-xl"
                        >
                            Substituir Foto
                        </Button>
                    </div>
                </div>
                <input 
                  type="file" 
                  id="bioImage" 
                  className="hidden" 
                  onChange={(e) => setNewBioImage(e.target.files?.[0] || null)}
                  accept="image/*"
                />
                <div className="flex items-center gap-2 p-4 bg-blue-500/5 border border-blue-500/10 rounded-2xl">
                    <Info size={14} className="text-blue-500/60" />
                    <p className="text-[9px] text-blue-500/60 uppercase tracking-widest font-black">Recomendado: 1200x1500px (4:5)</p>
                </div>
              </div>
            </div>
        </div>

        <Button 
          type="submit" 
          disabled={isSaving}
          className="w-full bg-white text-black hover:bg-white/90 h-16 text-xs font-black uppercase tracking-[0.3em] rounded-2xl shadow-xl transition-all active:scale-[0.98]"
        >
          {isSaving ? <Loader2 className="animate-spin" size={20} /> : (
            <div className="flex items-center gap-3">
              <Save size={18} />
              Atualizar Perfil
            </div>
          )}
        </Button>
      </form>
    </motion.div>
  );
};

export default InfoManager;
