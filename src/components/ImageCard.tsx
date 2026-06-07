import { motion } from 'framer-motion';
import type { PortfolioImage } from '@/data/portfolio';

interface ImageCardProps {
  image: PortfolioImage;
  onClick: () => void;
}

const ImageCard = ({ image, onClick }: ImageCardProps) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-50px' }}
      transition={{ duration: 0.6, ease: [0.25, 0.46, 0.45, 0.94] }}
      className="group relative cursor-none overflow-hidden"
      onClick={onClick}
    >
      <div className="relative overflow-hidden">
        <img
          src={image.src}
          alt={`${image.title} — ${image.category}, ${image.year}`}
          loading="lazy"
          className="w-full h-full object-cover transition-all duration-700 group-hover:scale-[1.03] group-hover:brightness-[0.6]"
        />
        {/* Grain overlay on hover */}
        <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 grain pointer-events-none" />
        
        {/* Info overlay */}
        <div className="absolute inset-0 flex flex-col items-start justify-end p-4 md:p-6 opacity-0 group-hover:opacity-100 transition-opacity duration-500">
          <p className="text-foreground font-body text-sm tracking-[0.1em] uppercase font-medium mb-1">
            {image.title}
          </p>
          <span className="text-muted-foreground font-body text-[10px] tracking-[0.2em] uppercase">
            {image.category} — {image.year}
          </span>
        </div>
      </div>
    </motion.div>
  );
};

export default ImageCard;
