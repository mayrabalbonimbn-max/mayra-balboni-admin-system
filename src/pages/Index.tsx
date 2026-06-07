import Header from '@/components/Header';
import IndexHero from '@/components/HeroSlider';
import AllPhotosGallery from '@/components/AllPhotosGallery';
import Footer from '@/components/Footer';
import { useSmoothScroll } from '@/hooks/useSmoothScroll';
import { Link } from 'react-router-dom';

const Index = () => {
  useSmoothScroll();

  return (
    <div className="min-h-dvh bg-background">
      <Header />
      <IndexHero />
      <main>
        <section className="mx-auto grid max-w-7xl gap-10 px-6 py-20 md:grid-cols-[0.9fr_1.1fr] md:px-12 md:py-28">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.42em] text-[#f4c7d7]/60">Fotógrafa em São Paulo</p>
            <h1 className="mt-5 text-4xl font-black uppercase italic leading-none tracking-tight text-white md:text-6xl">
              Retratos e ensaios fotográficos com direção sensível
            </h1>
          </div>
          <div className="space-y-6 text-sm leading-8 text-white/55 md:text-base">
            <p>
              Mayra Balboni fotografa ensaios em São Paulo para retratos, portfólio, imagem profissional e projetos autorais. As sessões podem acontecer em ambiente externo ou em estúdio, com direção durante o ensaio e cuidado com presença, luz e narrativa.
            </p>
            <p>
              O processo é organizado pelo site: contato inicial, orçamento, contrato, agenda, galeria privada para seleção das fotos e entrega digital em alta qualidade.
            </p>
            <div className="flex flex-wrap gap-4 pt-2">
              <Link to="/portfolio" className="text-[10px] font-black uppercase tracking-[0.22em] text-white underline decoration-white/20 underline-offset-8 hover:decoration-white">
                Ver portfólio
              </Link>
              <Link to="/ensaios" className="text-[10px] font-black uppercase tracking-[0.22em] text-white/55 underline decoration-white/10 underline-offset-8 hover:text-white hover:decoration-white/50">
                Ensaios e serviços
              </Link>
            </div>
          </div>
        </section>
        <AllPhotosGallery />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
