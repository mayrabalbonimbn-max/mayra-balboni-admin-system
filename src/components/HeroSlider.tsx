import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import api, { getOptimizedImageUrl, getImageSrcSet } from '@/lib/api';
import { ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';

const fetchData = async () => {
  const response = await api.get('/hero');
  return response.data.slides || [];
};

type HeroItem = {
  id: string;
  projectId: number;
  imageUrl: string;
  photoId?: number | null;
  title: string;
  subtitle?: string;
  link?: string;
  active: boolean;
  project?: { slug?: string };
};

const HeroSlider = () => {
  const [current, setCurrent] = useState(0);
  const [direction, setDirection] = useState(0);
  const navigate = useNavigate();
  const isTransitioning = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { data: heroItems = [], isLoading } = useQuery({
    queryKey: ['hero-data'],
    queryFn: fetchData,
  });

  const { scrollY } = useScroll();
  const opacity = useTransform(scrollY, [0, 400], [1, 0]);
  const scale = useTransform(scrollY, [0, 600], [1, 1.1]);

  const total = heroItems.length;

  useEffect(() => {
    if (current >= total && total > 0) setCurrent(0);
  }, [current, total]);

  const goTo = useCallback((index: number, dir?: number) => {
    if (isTransitioning.current || total === 0) return;
    isTransitioning.current = true;
    setDirection(dir ?? (index > current ? 1 : -1));
    setCurrent(index);
    setTimeout(() => { isTransitioning.current = false; }, 800);
  }, [current, total]);

  const next = useCallback(() => {
    if (total === 0) return;
    goTo((current + 1) % total, 1);
  }, [current, total, goTo]);

  const prev = useCallback(() => {
    if (total === 0) return;
    goTo((current - 1 + total) % total, -1);
  }, [current, total, goTo]);

  useEffect(() => {
    if (total <= 1) return;
    intervalRef.current = setInterval(next, 6000); // 6 seconds as requested
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [next, total]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') prev();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [next, prev]);

  if (isLoading || total === 0) return (
    <div className="h-dvh w-full bg-background flex items-center justify-center">
      <div className="w-12 h-12 border-2 border-foreground/10 border-t-foreground rounded-full animate-spin" />
    </div>
  );

  const activeItem = heroItems[current] as any;

  return (
    <motion.section 
      id="hero"
      style={{ opacity, scale }}
      className="relative h-dvh w-full overflow-hidden bg-background"
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={current}
          initial={{ opacity: 0, scale: 1.1 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0"
        >
          {/* Dual-Layer Image Rendering to avoid cutting */}
          <div className="absolute inset-0 overflow-hidden">
             <img
               src={getOptimizedImageUrl(activeItem.imageUrl, 1920)}
               srcSet={getImageSrcSet(activeItem.imageUrl)}
               sizes="100vw"
               alt={`Ensaio fotográfico de retrato por Mayra Balboni em São Paulo - ${activeItem.title}`}
               className="absolute inset-0 h-full w-full object-cover object-[center_30%] brightness-90 z-10"
               loading="eager"
               {...({ fetchpriority: 'high' } as any)}
             />
          </div>
          
          <div className="absolute inset-0 bg-gradient-to-b from-background/20 via-transparent to-background z-20" />
          
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 z-30">
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5, duration: 1 }}
              className="space-y-4"
            >
              <h1 className="text-5xl md:text-[120px] font-bold tracking-[0.3em] uppercase text-foreground leading-none">
                {activeItem.title}
              </h1>

              {activeItem.subtitle ? (
                <p className="mx-auto max-w-2xl text-[10px] md:text-xs font-black uppercase tracking-[0.35em] text-white/38">
                  {activeItem.subtitle}
                </p>
              ) : null}
              
              <button
                onClick={() => navigate(activeItem.link || `/project/${activeItem.project?.slug}`)}
                className="mt-8 text-[10px] md:text-xs font-black uppercase tracking-[0.5em] text-white/40 hover:text-white transition-all duration-500 border-b border-white/10 hover:border-white/40 pb-1"
              >
                ver projeto
              </button>
            </motion.div>
            
            {/* Button removed for minimalist look */}
          </div>
        </motion.div>
      </AnimatePresence>

      {/* Numerical Indicators on the right side */}
      <div className="absolute right-10 top-1/2 -translate-y-1/2 flex flex-col gap-6 z-40">
        {heroItems.map((_, i) => (
          <button
            key={i}
            onClick={() => goTo(i)}
            className="group relative flex items-center justify-end"
          >
            <span className={`text-[10px] font-black tracking-widest transition-all duration-500 ${
              current === i ? 'text-white opacity-100 scale-125' : 'text-white/20 hover:text-white/40'
            }`}>
              0{i + 1}
            </span>
            {current === i && (
               <motion.div 
                 layoutId="activeIndicator"
                 className="absolute -right-4 w-1 h-8 bg-white"
                 transition={{ type: "spring", stiffness: 300, damping: 30 }}
               />
            )}
          </button>
        ))}
      </div>

    </motion.section>
  );
};

export default HeroSlider;
