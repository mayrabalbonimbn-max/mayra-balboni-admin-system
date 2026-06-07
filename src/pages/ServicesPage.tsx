import { Link } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { officialPackages } from "@/config/packages";

const serviceHighlights = [
  {
    title: "Ensaios fotográficos em São Paulo",
    text: "Sessões externas ou em estúdio para retratos, imagem profissional, portfólio e projetos pessoais, com direção durante todo o ensaio.",
  },
  {
    title: "Processo profissional",
    text: "O atendimento organiza briefing, orçamento, contrato digital, agenda e orientações para que cada etapa fique clara antes da sessão.",
  },
  {
    title: "Galeria privada e entrega digital",
    text: "Depois do ensaio, a seleção acontece em galeria privada. As fotos finais são tratadas e entregues digitalmente em alta qualidade.",
  },
];

const ServicesPage = ({ mode = "servicos" }: { mode?: "servicos" | "ensaios" }) => {
  const title = mode === "ensaios" ? "Ensaios fotográficos em São Paulo" : "Serviços fotográficos";
  const subtitle =
    mode === "ensaios"
      ? "Retratos, portfólio, ensaio feminino, sessão externa ou em estúdio, com direção cuidadosa e entrega digital."
      : "Fotografia de retratos, ensaios, portfólio e projetos editoriais com processo organizado do primeiro contato à galeria final.";

  return (
    <div className="min-h-dvh bg-background text-white">
      <Header />

      <main className="mx-auto max-w-7xl px-6 pb-28 pt-40 md:px-12 md:pt-52">
        <section className="max-w-4xl">
          <p className="text-[10px] font-black uppercase tracking-[0.45em] text-[#f4c7d7]/60">Mayra Balboni Fotografia</p>
          <h1 className="mt-6 text-5xl font-black uppercase italic leading-none tracking-tight md:text-7xl">
            {title}
          </h1>
          <p className="mt-8 max-w-3xl text-base leading-8 text-white/55 md:text-lg">
            {subtitle}
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild className="h-12 rounded-full bg-white px-7 text-xs font-black uppercase tracking-[0.18em] text-black hover:bg-white/90">
              <Link to="/contato">Solicitar orçamento</Link>
            </Button>
            <Button asChild variant="outline" className="h-12 rounded-full border-white/10 bg-white/5 px-7 text-xs font-black uppercase tracking-[0.18em] text-white hover:bg-white/10">
              <Link to="/portfolio">Ver portfólio</Link>
            </Button>
          </div>
        </section>

        <section className="mt-20 grid gap-5 md:grid-cols-3">
          {serviceHighlights.map((item) => (
            <article key={item.title} className="rounded-lg border border-white/10 bg-white/[0.035] p-6">
              <h2 className="text-lg font-black uppercase italic tracking-tight">{item.title}</h2>
              <p className="mt-4 text-sm leading-7 text-white/52">{item.text}</p>
            </article>
          ))}
        </section>

        <section className="mt-24">
          <div className="max-w-3xl">
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-white/30">Pacotes e formatos</p>
            <h2 className="mt-4 text-3xl font-black uppercase italic tracking-tight md:text-5xl">Externos, estúdio e editoriais</h2>
            <p className="mt-5 text-sm leading-7 text-white/50">
              Os formatos podem ser adaptados para objetivos diferentes: retratos profissionais, ensaio feminino, fotografia de portfólio, campanhas pessoais e projetos autorais.
            </p>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {officialPackages.slice(0, 6).map((pkg) => (
              <article key={pkg.id} className="rounded-lg border border-white/10 bg-black/20 p-5">
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#f4c7d7]/70">{pkg.category}</p>
                <h3 className="mt-3 text-xl font-black uppercase italic">{pkg.name}</h3>
                <p className="mt-3 text-sm leading-7 text-white/48">{pkg.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default ServicesPage;
