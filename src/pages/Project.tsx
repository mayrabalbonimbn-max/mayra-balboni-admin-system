import { useParams, useNavigate, Link } from 'react-router-dom';
import { useState, useMemo, useEffect } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import ToggleSML, { type GridSize } from '@/components/ToggleSML';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import api, { getOptimizedImageUrl, getImageSrcSet } from '@/lib/api';
import { readStoredGridSize, saveStoredGridSize } from '@/lib/gallerySizePreference';

const fetchProjectBySlug = async (slug: string) => {
  const response = await api.get(`/projects/${slug}`);
  return response.data;
};

const fetchAllProjects = async () => {
  const response = await api.get('/projects');
  return response.data;
};

const ProjectContent = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { scrollYProgress } = useScroll();
  const opacity = useTransform(scrollYProgress, [0, 0.1], [1, 1]);
  
  const [gridSize, setGridSizeState] = useState<GridSize>(readStoredGridSize);
  const [isMobile, setIsMobile] = useState(false);

  const setGridSize = (size: GridSize) => {
    setGridSizeState(size);
    saveStoredGridSize(size);
  };

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const { data: project, isLoading, error } = useQuery({
    queryKey: ['project', slug],
    queryFn: () => fetchProjectBySlug(slug!),
    enabled: !!slug,
  });

  const { columns, thumbWidth } = useMemo(() => {
    const getColumnCount = () => {
      if (isMobile) return gridSize === 'L' ? 1 : 2;
      return gridSize === 'S' ? 4 : gridSize === 'M' ? 3 : 2;
    };
    
    const count = getColumnCount();
    const cols: any[][] = Array.from({ length: count }, () => []);
    
    const images = project?.images || [];
    images.forEach((img: any, i: number) => {
      cols[i % count].push(img);
    });

    const width = gridSize === 'S' ? 400 : gridSize === 'M' ? 600 : 800;
    
    return { columns: cols, thumbWidth: width };
  }, [project, gridSize, isMobile]);

  const { data: allData } = useQuery({
    queryKey: ['projects'],
    queryFn: fetchAllProjects,
  });

  const allProjects = allData?.projects || [];

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-background flex items-center justify-center">
        <div className="text-white/10 animate-pulse tracking-[1em] uppercase font-black text-[10px]">Narrativa...</div>
      </div>
    );
  }

  if (!project || error) {
    return (
      <div className="min-h-dvh bg-background flex items-center justify-center">
        <div className="text-center space-y-6">
          <p className="text-white/20 font-black text-[10px] uppercase tracking-[0.5em]">Projeto não encontrado</p>
          <Link to="/projetos" className="inline-block text-white font-black text-[10px] tracking-[0.3em] uppercase border-b border-white/20 pb-1">
            Voltar ao portfólio
          </Link>
        </div>
      </div>
    );
  }

  const currentIdx = allProjects.findIndex((p: any) => p.slug === slug);
  const nextProject = currentIdx < allProjects.length - 1 ? allProjects[currentIdx + 1] : allProjects[0];

  return (
    <div className="min-h-dvh bg-background">
      <Header />

      <main className="pt-0">
        {/* Immersive Splash Header */}
        <div className="relative h-[80vh] md:h-dvh w-full overflow-hidden bg-[#0a0a0a]">
           <motion.img
             initial={{ scale: 1.1, opacity: 0 }}
             animate={{ scale: 1, opacity: 1 }}
             transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1] }}
             src={getOptimizedImageUrl(project.coverImage, 1920)}
             srcSet={getImageSrcSet(project.coverImage)}
             sizes="100vw"
             alt={`Ensaio fotográfico ${project.title} por Mayra Balboni em São Paulo`}
             className="w-full h-full object-cover grayscale brightness-50"
           />
           <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-background z-10" />
           
           <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 z-20">
              <motion.div
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5, duration: 1 }}
                className="space-y-6"
              >
                <div className="flex items-center justify-center gap-6 text-[10px] md:text-xs uppercase tracking-[0.5em] text-white/40 font-black">
                   <span>{project.category}</span>
                   <div className="w-1.5 h-1.5 bg-white/10 rounded-full" />
                   <span>{project.year}</span>
                </div>
                <h1 className="text-5xl md:text-[120px] font-black tracking-tight uppercase text-white italic leading-none">
                  {project.title}
                </h1>
              </motion.div>
           </div>
        </div>

        {/* Narrative Description Section */}
        <div className="max-w-4xl mx-auto px-6 py-32 md:py-48 text-center space-y-12">
            <div className="w-[1px] h-20 bg-gradient-to-b from-white/20 to-transparent mx-auto" />
            <p className="text-white/60 font-body text-lg md:text-2xl leading-[2] tracking-wider italic">
               {project.description}
            </p>
        </div>

        {/* Grid Sizer Toggle */}
        <div className="sticky top-[var(--header-offset)] z-30 bg-background/5 backdrop-blur-[2px] mb-12">
           <div className="flex items-center justify-center py-2">
              <ToggleSML value={gridSize} onChange={setGridSize} />
           </div>
        </div>

        {/* Masonry Organic Grid Adapted for Project Narrative */}
        <div className="flex gap-2 px-1 md:px-2 pb-32">
          {columns.map((col, colIdx) => (
            <div key={colIdx} className="flex-1 flex flex-col gap-2">
              {col.map((img: any, i: number) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full bg-[#0a0a0a] overflow-hidden"
                >
                  <img
                    src={getOptimizedImageUrl(img.url, thumbWidth)}
                    srcSet={getImageSrcSet(img.url)}
                    sizes={`(max-width: 768px) ${isMobile ? (gridSize === 'L' ? '100vw' : '50vw') : '33vw'}, ${thumbWidth}px`}
                    alt={`Retrato do projeto ${project.title} por Mayra Balboni - foto ${i + 1}`}
                    loading="lazy"
                    className="w-full h-auto"
                  />
                </motion.div>
              ))}
            </div>
          ))}
        </div>

        {/* Next Project Teaser */}
        {nextProject && (
          <div 
            onClick={() => navigate(`/project/${nextProject.slug}`)}
            className="group relative h-[60vh] w-full cursor-pointer overflow-hidden bg-black flex flex-col items-center justify-center"
          >
             <img
               src={getOptimizedImageUrl(nextProject.coverImage, 1200)}
               alt={`Próximo projeto do portfólio Mayra Balboni: ${nextProject.title}`}
               className="absolute inset-0 w-full h-full object-cover opacity-20 transition-all duration-[1s] group-hover:scale-110 group-hover:opacity-40"
             />
             <div className="relative z-10 text-center space-y-4">
                <span className="text-[10px] uppercase tracking-[0.5em] text-white/40 font-black">Próximo Projeto</span>
                <h3 className="text-4xl md:text-7xl font-black uppercase tracking-tight text-white italic group-hover:translate-y-[-10px] transition-transform duration-700">
                   {nextProject.title}
                </h3>
             </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default ProjectContent;
