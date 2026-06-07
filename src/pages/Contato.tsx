import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CustomCursor from '@/components/CustomCursor';
import { useSmoothScroll } from '@/hooks/useSmoothScroll';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { Loader2, ArrowRight, Instagram, Mail, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { officialContacts, publicContactEmail } from '@/config/officialContacts';

const fetchSettings = async () => {
    const response = await api.get('/settings');
    return response.data;
};

const Contact = () => {
  useSmoothScroll();

  const { data, isLoading } = useQuery({
    queryKey: ['site-settings-contact'],
    queryFn: fetchSettings,
  });

  if (isLoading) {
    return (
      <div className="h-dvh w-full bg-background flex items-center justify-center">
        <Loader2 className="animate-spin text-foreground/40" size={32} />
      </div>
    );
  }

  const settings = data || {};
  const contactEmail = publicContactEmail(settings.email, officialContacts.generalEmail);

  return (
    <div className="min-h-dvh bg-background">
      <CustomCursor />
      <Header />
      
      <main className="relative flex min-h-dvh flex-col items-center justify-start overflow-hidden px-6 pb-24 pt-[calc(var(--nav-height)+2rem)] md:pt-48 lg:pt-52">
        {/* Background Text */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -z-10 opacity-5 select-none text-[30vw] font-black uppercase tracking-tighter mix-blend-difference pointer-events-none">
          Contact
        </div>

        <div className="w-full max-w-4xl">
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1 }}
            className="flex flex-col items-center text-center space-y-12"
          >
            <h1 className="text-4xl md:text-5xl font-bold tracking-[0.2em] uppercase text-foreground leading-[1.2]">
              Vamos dar vida <br className="hidden md:block" /> ao próximo manifesto?
            </h1>

            <div className="h-[2px] w-24 bg-foreground/10" />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-12 w-full mt-12 py-10 border-y border-foreground/5">
                {/* Email */}
                <a 
                    href={`mailto:${contactEmail}`}
                    className="group space-y-4"
                >
                    <div className="flex flex-col items-center gap-4">
                        <Mail size={18} className="text-foreground/20 group-hover:text-foreground transition-colors duration-500" />
                        <span className="text-[10px] uppercase font-black tracking-[0.3em] text-foreground/20 group-hover:text-foreground/40 transition-colors">E-mail</span>
                        <p className="text-sm font-bold tracking-tight text-foreground transition-all duration-500 group-hover:translate-x-1">
                            {contactEmail}
                        </p>
                    </div>
                </a>

                {/* WhatsApp */}
                <a 
                    href={`https://wa.me/${settings.whatsapp?.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group space-y-4"
                >
                    <div className="flex flex-col items-center gap-4">
                        <MessageCircle size={18} className="text-foreground/20 group-hover:text-foreground transition-colors duration-500" />
                        <span className="text-[10px] uppercase font-black tracking-[0.3em] text-foreground/20 group-hover:text-foreground/40 transition-colors">WhatsApp</span>
                        <p className="text-sm font-bold tracking-tight text-foreground transition-all duration-500 group-hover:translate-x-1">
                            {settings.whatsapp || "+55 11 99999-9999"}
                        </p>
                    </div>
                </a>

                {/* Instagram */}
                <a 
                    href={`https://instagram.com/${settings.instagram?.replace('@', '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group space-y-4"
                >
                    <div className="flex flex-col items-center gap-4">
                        <Instagram size={18} className="text-foreground/20 group-hover:text-foreground transition-colors duration-500" />
                        <span className="text-[10px] uppercase font-black tracking-[0.3em] text-foreground/20 group-hover:text-foreground/40 transition-colors">Instagram</span>
                        <p className="text-sm font-bold tracking-tight text-foreground transition-all duration-500 group-hover:translate-x-1">
                            {settings.instagram || "@mayrabalboni"}
                        </p>
                    </div>
                </a>
            </div>

            <div className="mt-16 space-y-8">
              <p className="text-[11px] uppercase tracking-[0.4em] font-black text-foreground/30 px-10">
                Preencha o formulário para orçamentos e informações detalhadas sobre as sessões.
              </p>
              <Button
                asChild
                variant="ghost"
                className="h-16 px-12 rounded-full border border-foreground/10 group overflow-hidden"
              >
                <Link to="/contato/formulario">
                  <div className="relative z-10 flex items-center gap-4 text-xs font-black uppercase tracking-[0.4em]">
                    Iniciar Consulta
                    <ArrowRight size={16} className="group-hover:translate-x-4 transition-transform duration-500" />
                  </div>
                  <motion.div className="absolute inset-0 bg-foreground/5 translate-y-full group-hover:translate-y-0 transition-transform duration-500" />
                </Link>
              </Button>
            </div>
          </motion.div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default Contact;
