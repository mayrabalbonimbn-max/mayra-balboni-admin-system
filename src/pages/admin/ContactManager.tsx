import { useEffect, useState } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Loader2, Save, Mail, Instagram, MessageCircle, Link, Globe } from "lucide-react";
import { motion } from "framer-motion";
import { officialContacts } from "@/config/officialContacts";

const ContactManager = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [settings, setSettings] = useState<any>({
    email: "",
    whatsapp: "",
    instagram: "",
    formLink: ""
  });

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
    
    // Using simple object but matching existing API structure
    const data = {
        email: settings.email,
        whatsapp: settings.whatsapp,
        instagram: settings.instagram,
        formLink: settings.formLink
    };

    try {
      await api.put("/settings", data);
      toast.success("Canais de contato atualizados!");
    } catch (error) {
      console.error("Error updating settings:", error);
      toast.error("Erro ao salvar contatos");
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
          <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Contato</h2>
          <p className="text-white/20 text-[10px] uppercase tracking-[0.2em] font-black italic">Canais de Atendimento & Orçamentos</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-10">
        <div className="bg-[#080808]/50 backdrop-blur-xl border border-white/5 rounded-3xl p-10 space-y-10">
            <div className="flex items-center gap-3 border-b border-white/5 pb-6">
              <Globe size={18} className="text-white/40" />
              <h3 className="text-sm font-bold uppercase tracking-widest text-white/80">Presença Digital</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-8">
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 flex items-center gap-3 italic">
                        <Mail size={14} strokeWidth={3} /> E-mail Profissional
                    </label>
                    <Input 
                        value={settings.email || ""} 
                        onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                        placeholder={officialContacts.generalEmail}
                        className="bg-white/5 border-white/5 h-14 rounded-2xl focus:border-white/20 text-white font-medium"
                    />
                </div>
                
                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 flex items-center gap-3 italic">
                        <MessageCircle size={14} strokeWidth={3} /> WhatsApp
                    </label>
                    <Input 
                        value={settings.whatsapp || ""} 
                        onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })}
                        placeholder="+55 11 99999-9999"
                        className="bg-white/5 border-white/5 h-14 rounded-2xl focus:border-white/20 text-white font-medium"
                    />
                </div>

                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 flex items-center gap-3 italic">
                        <Instagram size={14} strokeWidth={3} /> Instagram
                    </label>
                    <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20 font-bold">@</span>
                        <Input 
                            value={settings.instagram?.replace('@', '') || ""} 
                            onChange={(e) => setSettings({ ...settings, instagram: e.target.value })}
                            placeholder="username"
                            className="bg-white/5 border-white/5 h-14 pl-10 rounded-2xl focus:border-white/20 text-white font-medium"
                        />
                    </div>
                </div>

                <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-[0.3em] font-black text-white/30 ml-1 flex items-center gap-3 italic">
                        <Link size={14} strokeWidth={3} /> Link do Formulário
                    </label>
                    <Input 
                        value={settings.formLink || ""} 
                        onChange={(e) => setSettings({ ...settings, formLink: e.target.value })}
                        placeholder="https://form.exemplo.com/..."
                        className="bg-white/5 border-white/5 h-14 rounded-2xl focus:border-white/20 text-white font-medium"
                    />
                </div>
            </div>

            <div className="p-6 bg-emerald-500/5 border border-emerald-500/10 rounded-2xl mt-4">
                <p className="text-[9px] text-emerald-500/60 uppercase tracking-[0.2em] font-black leading-relaxed">
                   Essas informações serão exibidas na página de contato e no rodapé do site. Certifique-se de que os links de redirecionamento estejam corretos.
                </p>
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
              Confirmar Canais
            </div>
          )}
        </Button>
      </form>
    </motion.div>
  );
};

export default ContactManager;
