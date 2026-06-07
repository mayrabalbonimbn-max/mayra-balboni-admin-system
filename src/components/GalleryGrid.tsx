import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import ToggleSML, { type GridSize } from './ToggleSML';
import api, { getOptimizedImageUrl } from '@/lib/api';
import { type Project } from '@/data/portfolio';
import { readStoredGridSize, saveStoredGridSize } from '@/lib/gallerySizePreference';

const fetchProjects = async () => {
  const response = await api.get('/projects');
  return response.data;
};

const GalleryGrid = () => {
  const [gridSize, setGridSizeState] = useState<GridSize>(readStoredGridSize);
  const navigate = useNavigate();

  const setGridSize = (size: GridSize) => {
    setGridSizeState(size);
    saveStoredGridSize(size);
  };

  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: fetchProjects,
  });

  const projects = data?.projects || [];

  const gridCols = {
    S: 'grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-[2px]',
    M: 'grid-cols-2 md:grid-cols-3 gap-[3px]',
    L: 'grid-cols-1 md:grid-cols-2 gap-1',
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-muted-foreground animate-pulse tracking-widest uppercase text-[10px]">Carregando galeria...</div>
      </div>
    );
  }

  return (
    <section className="px-0 md:px-0">
      <div className="relative z-10">
        <div className="flex items-center justify-end px-4 md:px-8 py-3">
          <ToggleSML value={gridSize} onChange={setGridSize} />
        </div>
      </div>

      {/* Grid */}
      <motion.div
        layout
        className={`grid ${gridCols[gridSize]}`}
        transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
      >
        <AnimatePresence mode="popLayout">
          {projects.map((project, index) => (
            <motion.div
              key={project.id}
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4, delay: index * 0.04 }}
              className="group relative cursor-pointer overflow-hidden"
              onClick={() => navigate(`/project/${project.slug}`)}
              data-cursor="lens"
            >
              <div className="relative overflow-hidden aspect-square">
                <img
                  src={getOptimizedImageUrl(project.coverImage, gridSize === 'S' ? 400 : gridSize === 'M' ? 800 : 1200)}
                  alt={`${project.title} — ${project.category}, ${project.year}`}
                  loading={index < 6 ? 'eager' : 'lazy'}
                  className="w-full h-full object-cover transition-all duration-700 ease-out group-hover:scale-[1.04] group-hover:brightness-[0.55]"
                />

                {/* Hover overlay */}
                <div className="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-500">
                  <p className="text-foreground font-body text-xs md:text-sm tracking-[0.25em] uppercase font-medium">
                    {project.title}
                  </p>
                  <span className="text-muted-foreground font-body text-[9px] tracking-[0.3em] uppercase mt-1">
                    {project.year}
                  </span>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
};

export default GalleryGrid;
