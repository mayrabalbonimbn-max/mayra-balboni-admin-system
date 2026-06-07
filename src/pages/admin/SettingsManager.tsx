import { useEffect, useState } from "react";
import api, { getDirectImageUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2, Save, User as UserIcon, Mail, Instagram, MessageCircle, Link, Image as ImageIcon } from "lucide-react";
import { motion } from "framer-motion";
import { officialContacts } from "@/config/officialContacts";

const SettingsManager = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [settings, setSettings] = useState<any>({
    bioTitle: "Sobre",
    bioText: "",
    bioImage: "",
    email: "",
    whatsapp: "",
    instagram: "",
    formLink: ""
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
    Object.entries(settings).forEach(([key, value]) => {
      if (key !== 'bioImage') formData.append(key, value as string);
    });
    
    if (newBioImage) {
      formData.append("bioImage", newBioImage);
    }

    try {
      const response = await api.put("/settings", formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      setSettings(response.data);
      setNewBioImage(null);
      toast.success("Configurações atualizadas com sucesso!");
    } catch (error) {
      console.error("Error updating settings:", error);
      toast.error("Erro ao salvar configurações");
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
      className="max-w-4xl mx-auto space-y-12 pb-32"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Infos & Contato</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black italic">Identidade Institucional</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-10">
        {/* Bio Section */}
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl p-10 space-y-8">
            <div className="flex items-center gap-3 border-b border-white/5 pb-4">
              <UserIcon size={18} className="text-white/40" />
              <h3 className="text-sm font-bold uppercase tracking-widest">Biografia / Sobre</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
              <div className="space-y-6">
                <div>
                  <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Título</label>
                  <Input 
                    value={settings.bioTitle} 
                    onChange={(e) => setSettings({ ...settings, bioTitle: e.target.value })}
                    className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Texto da Bio</label>
                  <Textarea 
                    value={settings.bioText} 
                    onChange={(e) => setSettings({ ...settings, bioText: e.target.value })}
                    rows={10}
                    className="bg-white/5 border-white/5 rounded-2xl focus:border-white/20 leading-relaxed p-5 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 mb-3 block">Imagem de Perfil</label>
                <div className="relative group aspect-[4/5] rounded-2xl overflow-hidden bg-white/5 border border-white/5">
                    {(newBioImage || settings.bioImage) ? (
                        <img 
                        src={newBioImage ? URL.createObjectURL(newBioImage) : getDirectImageUrl(settings.bioImage)}
                        className="w-full h-full object-cover transition duration-700 group-hover:scale-110" 
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-white/10 gap-3">
                            <ImageIcon size={40} strokeWidth={1} />
                            <span className="text-[10px] uppercase tracking-widest">Sem Imagem</span>
                        </div>
                    )}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-sm">
                        <Button 
                            type="button" 
                            variant="secondary" 
                            onClick={() => document.getElementById("bioImage")?.click()}
                            className="bg-white text-black font-bold h-10 rounded-xl px-6"
                        >
                            Substituir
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
              </div>
            </div>
        </div>

        {/* Contact Section */}
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl p-10 space-y-8">
            <div className="flex items-center gap-3 border-b border-white/5 pb-4">
              <Mail size={18} className="text-white/40" />
              <h3 className="text-sm font-bold uppercase tracking-widest">Canais de Contato</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30 ml-1 flex items-center gap-2">
                        <Mail size={12} /> E-mail
                    </label>
                    <Input 
                        value={settings.email || ""} 
                        onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                        placeholder={officialContacts.generalEmail}
                        className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20"
                    />
                </div>
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30 ml-1 flex items-center gap-2">
                        <MessageCircle size={12} /> WhatsApp
                    </label>
                    <Input 
                        value={settings.whatsapp || ""} 
                        onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })}
                        placeholder="+55 11 99999-9999"
                        className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20"
                    />
                </div>
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30 ml-1 flex items-center gap-2">
                        <Instagram size={12} /> Instagram
                    </label>
                    <Input 
                        value={settings.instagram || ""} 
                        onChange={(e) => setSettings({ ...settings, instagram: e.target.value })}
                        placeholder="@mayrabalboni"
                        className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20"
                    />
                </div>
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.2em] font-black text-white/30 ml-1 flex items-center gap-2">
                        <Link size={12} /> Link do Formulário
                    </label>
                    <Input 
                        value={settings.formLink || ""} 
                        onChange={(e) => setSettings({ ...settings, formLink: e.target.value })}
                        placeholder="https://form.exemplo.com/..."
                        className="bg-white/5 border-white/5 h-12 rounded-xl focus:border-white/20"
                    />
                </div>
            </div>
        </div>

        <Button 
          type="submit" 
          disabled={isSaving}
          className="w-full bg-white text-black hover:bg-white/90 h-16 text-xs font-black uppercase tracking-[0.3em] rounded-2xl shadow-xl transition-all"
        >
          {isSaving ? <Loader2 className="animate-spin" size={20} /> : (
            <div className="flex items-center gap-3">
              <Save size={18} />
              Confirmar Alterações
            </div>
          )}
        </Button>
      </form>
    </motion.div>
  );
};

export default SettingsManager;
