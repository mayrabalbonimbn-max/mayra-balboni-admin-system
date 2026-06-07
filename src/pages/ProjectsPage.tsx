import { useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import api, { getDirectImageUrl } from '@/lib/api';
import Header from '@/components/Header';
import Footer from '@/components/Footer';

const fetchProjects = async () => {
  const response = await api.get('/projects');
  return response.data;
};

const ProjectsPage = () => {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['projects-list'],
    queryFn: fetchProjects,
  });

  const projects = (data as any)?.projects || [];

  return (
    <div className="min-h-dvh bg-background">
      <Header />
      
      <main className="pt-40 pb-20 px-4 md:px-12 lg:px-20 max-w-[1600px] mx-auto">
        <div className="mb-24 flex flex-col items-center md:items-start gap-4">
            <span className="text-[10px] uppercase tracking-[0.5em] font-black text-white/20">Portfolio</span>
            <h1 className="text-5xl md:text-[100px] font-black uppercase tracking-tight text-white leading-none italic">Trabalhos</h1>
        </div>

        {isLoading ? (
          <div className="py-40 text-center text-white/10 tracking-widest uppercase text-[10px]">Carregando Arquivos...</div>
        ) : projects.length === 0 ? (
          <div className="py-40 text-center text-white/20 tracking-widest uppercase text-[10px]">
            Nenhum projeto publicado ainda.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-12 gap-y-24">
            {projects.map((project: any, index: number) => (
              <motion.div
                key={project.id}
                initial={{ opacity: 0, y: 50 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1, delay: (index % 6) * 0.1, ease: [0.22, 1, 0.36, 1] }}
                className="group cursor-pointer space-y-8"
                onClick={() => navigate(`/project/${project.slug}`)}
              >
                <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#0c0c0c] border border-white/5 transition-all duration-700 group-hover:shadow-[0_40px_80px_-20px_rgba(0,0,0,0.8)]">
                  <img
                    src={getDirectImageUrl(project.coverImage)}
                    alt={`Portfólio fotográfico ${project.title} por Mayra Balboni em São Paulo`}
                    loading={index < 3 ? "eager" : "lazy"}
                    className="w-full h-full object-cover transition-all duration-[1.5s] ease-out group-hover:scale-[1.15]"
                  />
                  
                  {/* Interaction layer removed */}
                </div>

                <div className="space-y-2 flex flex-col items-center md:items-start transition-all duration-700 group-hover:translate-x-2">
                  <div className="flex items-center gap-4 text-[10px] uppercase tracking-[0.3em] text-white/20 font-black">
                     <span>{project.category}</span>
                     <div className="w-1 h-1 bg-white/10 rounded-full" />
                     <span>{project.year}</span>
                  </div>
                  <h3 className="text-3xl font-bold tracking-tight text-white/60 group-hover:text-white transition-colors uppercase">
                    {project.title}
                  </h3>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default ProjectsPage;
