import { motion } from 'framer-motion';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CustomCursor from '@/components/CustomCursor';
import { useSmoothScroll } from '@/hooks/useSmoothScroll';
import { useQuery } from '@tanstack/react-query';
import api, { getDirectImageUrl } from '@/lib/api';
import { Loader2 } from 'lucide-react';

const fetchSettings = async () => {
    const response = await api.get('/settings');
    return response.data;
};

const About = () => {
  useSmoothScroll();

  const { data, isLoading } = useQuery({
    queryKey: ['site-settings'],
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

  return (
    <div className="min-h-dvh bg-background">
      <CustomCursor />
      <Header />

      <main className="pt-[var(--nav-height)]">
        <div className="grid grid-cols-1 md:grid-cols-2 min-h-[90vh]">
          {/* Image */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1 }}
            className="relative bg-[#0a0a0a]"
          >
            {settings.bioImage ? (
                <img
                    src={getDirectImageUrl(settings.bioImage)}
                    alt="Mayra Balboni — fotógrafa, São Paulo"
                    className="w-full h-full object-cover object-top min-h-[50vh] md:min-h-[90vh] brightness-75 transition-all duration-700 hover:brightness-100"
                />
            ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-white/5 space-y-4">
                    <div className="w-16 h-1 w-1 bg-white/5 rounded-full" />
                    <span className="text-[10px] uppercase tracking-[0.4em] font-black">Aguardando Retrato</span>
                </div>
            )}
          </motion.div>

          {/* Bio */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.3 }}
            className="flex flex-col justify-center px-8 md:px-24 py-16 md:py-24"
          >
            <h1 className="text-foreground font-body text-2xl md:text-4xl tracking-[0.3em] uppercase font-bold mb-14 underline underline-offset-8 decoration-foreground/10">
              {settings.bioTitle || "Sobre"}
            </h1>

            <div className="space-y-8 text-muted-foreground font-body text-sm md:text-base leading-[2] max-w-lg whitespace-pre-wrap italic">
                {settings.bioText || "Mayra Balboni é uma fotógrafa baseada em São Paulo..."}
            </div>
          </motion.div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default About;
