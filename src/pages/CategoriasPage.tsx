import Header from "@/components/Header";
import Footer from "@/components/Footer";
import AllPhotosGallery from "@/components/AllPhotosGallery";
import { motion } from "framer-motion";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

const CategoriasPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTag = searchParams.get("tag");

  const { data: tags = [], isLoading } = useQuery({
    queryKey: ['public-tags'],
    queryFn: async () => {
      const res = await api.get('/projects/tags');
      return res.data;
    }
  });

  // Extract unique tag names
  const categoryOrder = ["Editorial", "Externa", "Retrato", "Studio"];
  const fetchedCategories = tags.map((t: any) => t.name).filter(Boolean);
  const categories = fetchedCategories.length > 0
    ? [...fetchedCategories].sort((a, b) => {
        const aIndex = categoryOrder.indexOf(a);
        const bIndex = categoryOrder.indexOf(b);
        if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
        if (aIndex >= 0) return -1;
        if (bIndex >= 0) return 1;
        return a.localeCompare(b);
      })
    : categoryOrder;

  const chooseCategory = (category: string) => {
    setSearchParams({ tag: category });
    window.setTimeout(() => document.getElementById("category-gallery")?.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
  };

  const clearCategory = () => {
    setSearchParams({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <Header />
      
      <main className="flex-grow pt-56 pb-32 md:pt-64">
        <div className="px-10 md:px-20 text-center">
            <motion.div
               initial={{ opacity: 0, y: 20 }}
               animate={{ opacity: 1, y: 0 }}
               transition={{ duration: 0.8 }}
               className="flex flex-col items-center gap-6"
            >
               <p className="text-[10px] font-black uppercase tracking-[0.45em] text-[#f4c7d7]/60">Portfólio por atmosfera</p>
               <h1 className="text-5xl md:text-8xl font-black uppercase tracking-tight text-white italic">Categorias</h1>
               {activeTag ? (
                 <p className="max-w-xl text-sm leading-7 text-white/42">
                   Explorando a curadoria de <span className="font-black uppercase tracking-[0.18em] text-white">{activeTag}</span>.
                 </p>
               ) : (
                 <p className="max-w-xl text-sm leading-7 text-white/38">
                   Escolha uma categoria para ver apenas os projetos e fotos daquela curadoria, sem sair desta página.
                 </p>
               )}
            </motion.div>

            <div className="mt-16 flex flex-wrap justify-center gap-x-12 gap-y-8 max-w-4xl mx-auto">
               {isLoading ? (
                 <div className="text-white/10 text-[10px] uppercase tracking-widest animate-pulse">Carregando categorias...</div>
               ) : categories.map((cat: string) => (
                  <button
                     key={cat}
                     onClick={() => chooseCategory(cat)}
                     className={`text-[14px] md:text-[18px] font-black uppercase tracking-[0.4em] transition-all duration-500 ${
                       activeTag === cat
                         ? "scale-110 text-white"
                         : "text-white/20 hover:text-white hover:scale-110"
                     }`}
                  >
                     {cat}
                  </button>
               ))}
            </div>
        </div>

        {activeTag ? (
          <section id="category-gallery" className="mt-24">
            <AllPhotosGallery
              filterTag={activeTag}
              onClearFilter={clearCategory}
              emptyMessage="Nenhum projeto publicado nesta categoria ainda."
            />
          </section>
        ) : null}
      </main>

      <Footer />
    </div>
  );
};

export default CategoriasPage;
