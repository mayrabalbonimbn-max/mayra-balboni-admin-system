import { motion } from 'framer-motion';
import heroImg from '@/assets/hero-mayra.jpg';
import { ChevronDown } from 'lucide-react';

const Hero = () => {
  return (
    <section className="relative h-dvh w-full overflow-hidden grain">
      {/* Background image */}
      <div className="absolute inset-0">
        <img
          src={heroImg}
          alt="Mayra Balboni — fotógrafa editorial e artística, São Paulo"
          className="w-full h-full object-cover"
          style={{ objectPosition: '50% 20%' }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/50 to-background/20" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/60 to-transparent" />
      </div>

      {/* Content */}
      <div className="relative z-10 h-full flex flex-col justify-end px-6 md:px-10 pb-28 md:pb-36">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 0.3, ease: [0.25, 0.46, 0.45, 0.94] }}
        >
          <h1 className="text-foreground font-body text-4xl md:text-6xl lg:text-7xl tracking-[0.08em] uppercase font-bold leading-none mb-6">
            Mayra Balboni
          </h1>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.7, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="text-muted-foreground/80 font-body text-sm md:text-base leading-relaxed tracking-wide max-w-sm md:max-w-md mb-10"
          >
            Luz e sombra como linguagem.
            <br />
            Um encontro entre força e silêncio,
            <br />
            onde o corpo fala antes das palavras.
          </motion.p>
          <motion.a
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 1.1 }}
            href="#projects"
            className="inline-block px-8 py-3 border border-border text-foreground text-xs font-body tracking-[0.2em] uppercase hover:bg-foreground hover:text-background transition-all duration-300"
          >
            Ver trabalhos
          </motion.a>
        </motion.div>
      </div>

      {/* Scroll indicator */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.5, duration: 0.6 }}
        className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2"
      >
        <span className="text-muted-foreground text-[10px] tracking-[0.3em] uppercase font-body">Scroll</span>
        <ChevronDown size={14} className="text-muted-foreground animate-bounce" />
      </motion.div>
    </section>
  );
};

export default Hero;
