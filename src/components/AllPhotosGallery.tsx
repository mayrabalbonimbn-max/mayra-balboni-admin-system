import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import ToggleSML, { type GridSize } from './ToggleSML';
import api, { getOptimizedImageUrl, getImageSrcSet } from '@/lib/api';
import { X } from 'lucide-react';
import { buildDailyEditorialSeed, buildEditorialShuffle, inferUploadBatchKey } from '@/lib/editorialShuffle';
import { readStoredGridSize, saveStoredGridSize } from '@/lib/gallerySizePreference';

const fetchProjects = async () => {
  const response = await api.get('/projects');
  return response.data;
};

type PublicGalleryPhoto = {
  id: string;
  url: string;
  projectId: number | null;
  projectSlug: string | null;
  projectTitle: string;
  year: string;
  category: string;
  tags: any[];
  homeOrder: number;
  createdAt?: string;
  uploadBatchId?: string;
  originGroup: string;
  layoutSize: 'S' | 'M' | 'L';
};

const defaultLayoutPattern: Array<'S' | 'M' | 'L'> = ['L', 'M', 'M', 'S', 'M', 'L', 'S', 'M', 'S', 'L', 'M', 'S'];

const normalizeLayoutSize = (value: unknown, index: number): 'S' | 'M' | 'L' => {
  const size = String(value || '').toUpperCase();
  if (size === 'S' || size === 'M' || size === 'L') return size;
  return defaultLayoutPattern[index % defaultLayoutPattern.length];
};

const getManualOrder = (photo: PublicGalleryPhoto) => {
  const order = Number(photo.homeOrder);
  return Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER;
};

const getPhotoTypeRank = (id: string) => {
  if (id.startsWith('cover-')) return 0;
  if (id.startsWith('img-')) return 1;
  return 2;
};

const getPhotoNumericId = (id: string) => {
  const value = Number(id.split('-').pop());
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
};

const compareManualGalleryOrder = (a: PublicGalleryPhoto, b: PublicGalleryPhoto) => {
  const orderDiff = getManualOrder(a) - getManualOrder(b);
  if (orderDiff !== 0) return orderDiff;

  const typeDiff = getPhotoTypeRank(a.id) - getPhotoTypeRank(b.id);
  if (typeDiff !== 0) return typeDiff;

  return getPhotoNumericId(a.id) - getPhotoNumericId(b.id);
};

const AllPhotosGallery = ({
  filterTag: propFilterTag,
  onClearFilter,
  emptyMessage = 'Nenhum projeto publicado nesta categoria ainda.',
}: {
  filterTag?: string;
  onClearFilter?: () => void;
  emptyMessage?: string;
}) => {
  const [gridSize, setGridSizeState] = useState<GridSize>(readStoredGridSize);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth));
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const setGridSize = (size: GridSize) => {
    setGridSizeState(size);
    saveStoredGridSize(size);
  };

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  
  const filterTag = propFilterTag || searchParams.get('tag');
  const gallerySeed = useMemo(
    () => buildDailyEditorialSeed(`public-gallery:${filterTag || 'home'}`),
    [filterTag]
  );

  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: fetchProjects,
  });

  const projects = useMemo(() => (data as any)?.projects || [], [data]);
  const muralPhotos = useMemo(() => (data as any)?.muralPhotos || [], [data]);

  // Flatten and filter photos based on curatorship and optional tags
  const allPhotos = useMemo(() => {
    const photos: PublicGalleryPhoto[] = [];

    // Add mural photos
    muralPhotos.forEach((photo: any, index: number) => {
      if (filterTag && !photo.tags?.some((t: any) => t.name === filterTag)) return;
      if (!photo.visible) return;

      const uploadBatchId = inferUploadBatchKey(photo, `mural-${Math.floor((photo.order || 0) / 8)}`);
      
      photos.push({
        id: `mural-${photo.id}`,
        url: photo.url,
        projectId: null,
        projectSlug: null,
        projectTitle: '',
        year: '',
        category: photo.tags?.[0]?.name || '',
        tags: photo.tags || [],
        homeOrder: photo.order || 0,
        createdAt: photo.createdAt,
        uploadBatchId,
        originGroup: `mural-${uploadBatchId}`,
        layoutSize: normalizeLayoutSize(photo.layoutSize, index),
      });
    });

    // Add project photos ONLY if manually selected (isHomeVisible)
    projects.forEach((project: any) => {
      const projectTags = project.tags?.map((t: any) => t.name) || [];
      // Include cover only if explicitly visible
      if (project.isCoverVisible) {
         // A project matches if:
         // 1. No filter is active
         // 2. One of its tags matches the filter
         // 3. It has NO tags but its category matches the filter (fallback)
         const matchesTag = !filterTag || 
                            projectTags.includes(filterTag) || 
                            (projectTags.length === 0 && project.category === filterTag);
                            
         if (matchesTag) {
            photos.push({ 
              id: `cover-${project.id}`, 
              url: project.coverImage, 
              projectId: project.id,
              projectSlug: project.slug,
              projectTitle: project.title,
              year: project.year,
              category: project.category,
              tags: project.tags || [],
              homeOrder: project.homeOrder || 0,
              createdAt: project.createdAt,
              uploadBatchId: inferUploadBatchKey(project, `cover-${project.id}`),
              originGroup: `project-${project.id}`,
              layoutSize: normalizeLayoutSize(project.layoutSize, photos.length),
            });
         }
      }
      
      if (project.images && Array.isArray(project.images)) {
        project.images.forEach((img: any, idx: number) => {
          if (img.isHomeVisible) { // Crucial check for manual curatorship
            const photoTags = img.tags?.map((t: any) => t.name) || [];
            // A photo matches if:
            // 1. No filter is active
            // 2. The photo itself has the tag
            // 3. The project it belongs to has the tag
            // 4. The project has NO tags but its category matches (inherited fallback)
            const matchesTag = !filterTag || 
                               photoTags.includes(filterTag) || 
                               projectTags.includes(filterTag) || 
                               (projectTags.length === 0 && project.category === filterTag);
                               
            if (!matchesTag) return;

            photos.push({
              id: `img-${img.id || idx}`,
              url: img.url,
              projectId: project.id,
              projectSlug: project.slug,
              projectTitle: project.title,
              year: project.year,
              category: project.category,
              tags: img.tags || [],
              homeOrder: img.homeOrder || 0,
              createdAt: img.createdAt,
              uploadBatchId: inferUploadBatchKey(img, `project-${project.id}-${Math.floor((img.order ?? idx) / 6)}`),
              originGroup: `project-${project.id}`,
              layoutSize: normalizeLayoutSize(img.layoutSize, photos.length),
            });
          }
        });
      }
    });

    if (!filterTag) {
      return [...photos].sort(compareManualGalleryOrder);
    }

    return buildEditorialShuffle(photos, {
      seed: gallerySeed,
      avoidCategoryRepeats: !filterTag,
      getProjectKey: (photo) => photo.projectId ?? photo.originGroup,
      getBatchKey: (photo) => photo.uploadBatchId,
      getCategoryKey: (photo) => photo.category || photo.tags?.[0]?.name,
    });
  }, [projects, muralPhotos, filterTag, gallerySeed]);

  const columnCount = useMemo(() => {
    if (viewportWidth < 640) return gridSize === 'S' ? 2 : 1;
    if (viewportWidth < 1024) return gridSize === 'S' ? 3 : gridSize === 'M' ? 2 : 1;
    if (viewportWidth < 1280) return gridSize === 'S' ? 5 : gridSize === 'M' ? 3 : 2;
    return gridSize === 'S' ? 6 : gridSize === 'M' ? 4 : 2;
  }, [gridSize, viewportWidth]);

  const columns = useMemo(() => {
    const nextColumns: PublicGalleryPhoto[][] = Array.from({ length: columnCount }, () => []);
    allPhotos.forEach((photo, index) => {
      nextColumns[index % columnCount].push(photo);
    });
    return nextColumns;
  }, [allPhotos, columnCount]);

  const galleryGapClass = {
    S: 'gap-2 md:gap-3',
    M: 'gap-3 md:gap-4',
    L: 'gap-4 md:gap-5',
  }[gridSize];

  const itemGapClass = {
    S: 'mb-2 md:mb-3',
    M: 'mb-3 md:mb-4',
    L: 'mb-4 md:mb-5',
  }[gridSize];

  const columnOffsetPatterns = {
    S: ['pt-0', 'pt-8 md:pt-14', 'pt-3 md:pt-6', 'pt-12 md:pt-24', 'pt-5 md:pt-10', 'pt-16 md:pt-28'],
    M: ['pt-0', 'pt-10 md:pt-20', 'pt-4 md:pt-8', 'pt-14 md:pt-28'],
    L: ['pt-0', 'pt-12 md:pt-28'],
  };

  const getColumnOffsetClass = (index: number) => {
    if (columnCount === 1) return '';
    const pattern = columnOffsetPatterns[gridSize];
    return pattern[index % pattern.length];
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-40 border-none bg-background">
        <div className="text-white/20 animate-pulse tracking-[1em] uppercase font-black text-[10px]">Curadoria...</div>
      </div>
    );
  }

  const getThumbnailWidth = (layoutSize: PublicGalleryPhoto['layoutSize']) => {
    if (layoutSize === 'L') return 1200;
    if (layoutSize === 'M') return 800;
    return 500;
  };

  const getPhotoAlt = (photo: PublicGalleryPhoto) => {
    const category = photo.category ? `${photo.category} ` : "";
    const project = photo.projectTitle ? `do projeto ${photo.projectTitle}` : "do portfólio";
    return `Ensaio fotográfico ${category}${project} por Mayra Balboni em São Paulo`.replace(/\s+/g, " ").trim();
  };

  return (
    <section id="gallery" className="px-1 md:px-2 bg-background">
      <div className="relative z-10">
        <div className="flex items-center justify-between px-6 py-2 md:px-12">
           <div className="flex-1">
             <AnimatePresence>
               {filterTag && (
                 <motion.button
                   initial={{ opacity: 0, x: -20 }}
                   animate={{ opacity: 1, x: 0 }}
                   exit={{ opacity: 0, x: -20 }}
                   onClick={() => {
                     if (onClearFilter) {
                       onClearFilter();
                       return;
                     }
                     const newParams = new URLSearchParams(searchParams);
                     newParams.delete('tag');
                     setSearchParams(newParams);
                   }}
                   className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-white/40 hover:text-white transition-all group"
                 >
                   <span className="text-[10px] font-black uppercase tracking-widest">{filterTag}</span>
                   <X size={12} className="group-hover:rotate-90 transition-transform duration-300" />
                 </motion.button>
               )}
             </AnimatePresence>
           </div>
           <ToggleSML value={gridSize} onChange={setGridSize} />
           <div className="flex-1" />
        </div>
      </div>

      {!allPhotos.length ? (
        <div className="flex min-h-[38vh] items-center justify-center px-6 py-24 text-center">
          <p className="max-w-md text-sm font-bold uppercase tracking-[0.22em] text-white/28">
            {emptyMessage}
          </p>
        </div>
      ) : null}

      {allPhotos.length ? (
        <div className={`flex px-1 md:px-2 ${galleryGapClass}`}>
          {columns.map((column, columnIndex) => (
            <div key={`${gridSize}-${columnCount}-${columnIndex}`} className={`min-w-0 flex-1 ${getColumnOffsetClass(columnIndex)}`}>
              {column.map((photo, index) => {
                const thumbWidth = getThumbnailWidth(photo.layoutSize);
                return (
                  <motion.div
                    key={photo.id}
                    layout
                    initial={{ opacity: 0, y: 36 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.75, delay: ((index * columnCount + columnIndex) % 6) * 0.045, ease: [0.22, 1, 0.36, 1] }}
                    className={`group relative break-inside-avoid overflow-hidden bg-[#0c0c0c] ${itemGapClass} ${photo.projectSlug ? 'cursor-pointer' : 'cursor-default'}`}
                    onClick={() => photo.projectSlug && navigate(`/project/${photo.projectSlug}`)}
                  >
                    <img
                      src={getOptimizedImageUrl(photo.url, thumbWidth)}
                      srcSet={getImageSrcSet(photo.url)}
                      sizes={`(max-width: 640px) ${columnCount === 1 ? '100vw' : '50vw'}, ${Math.ceil(100 / columnCount)}vw`}
                      alt={getPhotoAlt(photo)}
                      loading="lazy"
                      className="block h-auto w-full transition-all duration-[1.2s] ease-out group-hover:scale-[1.015]"
                    />
                  </motion.div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
};

export default AllPhotosGallery;
