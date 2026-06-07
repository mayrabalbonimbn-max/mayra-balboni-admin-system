import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { Link } from "react-router-dom";
import LegalLinks from "@/components/LegalLinks";

const fetchSettings = async () => {
  const response = await api.get("/settings");
  return response.data;
};

const Footer = () => {
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: fetchSettings,
  });

  const instagramUrl = settings?.instagram || "https://instagram.com";

  return (
    <footer className="py-20 px-4 md:px-12 border-t border-white/5 flex flex-col items-center gap-8 bg-background">
      <p className="text-foreground/20 text-[9px] font-body tracking-[0.3em] uppercase font-black">
        © {new Date().getFullYear()} Mayra Balboni — Todos os direitos reservados
      </p>
      
      <div className="flex flex-wrap justify-center gap-6 md:gap-10">
        <Link to="/infos" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Sobre</Link>
        <Link to="/portfolio" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Portfólio</Link>
        <Link to="/ensaios" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Ensaios</Link>
        <Link to="/servicos" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Serviços</Link>
        <Link to="/categorias" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Categorias</Link>
        <Link to="/contato" className="text-[10px] uppercase tracking-[0.2em] text-white/40 hover:text-white transition-colors">Contato</Link>
      </div>

      <LegalLinks
        className="flex flex-wrap justify-center gap-4 md:gap-6"
        linkClassName="text-[9px] uppercase tracking-[0.18em] text-white/25 hover:text-white/70 transition-colors"
      />

      <a
        href={instagramUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-white/40 hover:text-white transition-all transform hover:scale-110"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
          <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
        </svg>
      </a>
    </footer>
  );
};

export default Footer;
