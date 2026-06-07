import { motion } from 'framer-motion';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CustomCursor from '@/components/CustomCursor';
import { useSmoothScroll } from '@/hooks/useSmoothScroll';
import { useQuery } from '@tanstack/react-query';
import api, { getDirectImageUrl } from '@/lib/api';
import { Loader2, Film, Image as ImageIcon } from 'lucide-react';

const fetchBackstage = async () => {
    const response = await api.get('/backstage');
    return response.data;
};

const BastidoresPage = () => {
  useSmoothScroll();

  const { data, isLoading } = useQuery({
    queryKey: ['backstage-content'],
    queryFn: fetchBackstage,
  });

  if (isLoading) {
    return (
      <div className="h-dvh w-full bg-background flex items-center justify-center">
        <Loader2 className="animate-spin text-foreground/40" size={32} />
      </div>
    );
  }

  const contents = data || [];

  return (
    <div className="min-h-dvh bg-background">
      <CustomCursor />
      <Header />

      <main className="pt-[var(--nav-height)] px-6 md:px-12 pb-32">
        <div className="max-w-7xl mx-auto space-y-20 mt-20">
          <header className="space-y-6 max-w-2xl">
            <h1 className="text-4xl md:text-5xl font-bold tracking-[0.2em] uppercase text-foreground leading-[1.2]">
              Bastidores
            </h1>
            <p className="text-[10px] uppercase font-black tracking-[0.4em] text-foreground/20 leading-[1.8]">
              Um registro cru do processo criativo, experimentação e o caos ordenado que precede cada manifesto.
            </p>
            <div className="h-[1px] w-20 bg-foreground/10" />
          </header>

          <div className="columns-2 md:columns-3 lg:columns-4 gap-4 space-y-4">
            {contents.map((item: any, index: number) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: index * 0.1 }}
                className="relative group rounded-xl overflow-hidden bg-foreground/[0.02] border border-foreground/[0.05] break-inside-avoid shadow-xl hover:shadow-2xl transition-all duration-700"
              >
                {item.type === 'video' ? (
                  <div className="relative">
                    <video
                      src={getDirectImageUrl(item.url)}
                      className="w-full h-auto transition-all duration-700"
                      muted
                      loop
                      autoPlay
                      playsInline
                    />
                    <div className="absolute top-4 left-4 p-1.5 bg-black/60 backdrop-blur-md rounded-lg text-white/40">
                      <Film size={12} />
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <img
                      src={getDirectImageUrl(item.url)}
                      alt="Bastidores de ensaio fotográfico por Mayra Balboni em São Paulo"
                      loading="lazy"
                      className="w-full h-auto transition-all duration-700"
                    />
                    <div className="absolute top-4 left-4 p-1.5 bg-black/60 backdrop-blur-md rounded-lg text-white/40">
                      <ImageIcon size={12} />
                    </div>
                  </div>
                )}
                
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center p-6 text-center backdrop-blur-[2px] pointer-events-none">
                    <div className="w-1.5 h-1.5 bg-white rounded-full scale-0 group-hover:scale-100 transition-transform duration-700" />
                </div>
              </motion.div>
            ))}
          </div>

          {contents.length === 0 && (
              <div className="flex flex-col items-center justify-center py-40 border border-foreground/5 rounded-3xl text-foreground/5 gap-6">
                <Film size={64} strokeWidth={1} />
                <span className="text-xs uppercase font-black tracking-widest">Nada por aqui no momento...</span>
              </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default BastidoresPage;
