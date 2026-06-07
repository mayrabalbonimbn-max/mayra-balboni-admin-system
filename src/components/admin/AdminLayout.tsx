import { Link, useLocation, useNavigate } from "react-router-dom";
import { 
  LayoutDashboard, 
  Image, 
  FolderKanban, 
  LogOut, 
  ChevronRight,
  Settings as SettingsIcon,
  Film,
  ExternalLink,
  Tag as TagIcon,
  CalendarDays,
  UsersRound,
  MessageCircle,
  FileText,
  FileArchive,
  ScrollText,
  CreditCard,
  Images,
  Workflow,
  SlidersHorizontal,
  Aperture,
  Radio,
  CircleDot,
  Menu,
  X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import api from "@/lib/api";

const AdminLayout = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState<{ username: string; displayName?: string | null; role?: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = () => {
    localStorage.removeItem("token");
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "MAYRA_BALBONI_CLEAR_RUNTIME_CACHES" });
    }
    navigate("/admin/login");
  };

  useEffect(() => {
    const fetchMe = async () => {
      try {
        const res = await api.get("/auth/me");
        setUser(res.data.user ?? null);
      } catch {
        setUser(null);
      }
    };
    fetchMe();
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const navSections = [
    {
      title: "Command",
      items: [
        {
          label: "Overview",
          icon: <LayoutDashboard size={18} />,
          path: "/admin",
          description: "Visão Geral",
        },
        {
          label: "Media e Content",
          icon: <Image size={18} />,
          path: "/admin/gallery",
          aliases: ["/admin/gallery", "/admin/infos", "/admin/contact"],
          description: "Curadoria do Site",
        },
      ],
    },
    {
      title: "Operations",
      items: [
        {
          label: "Leads",
          icon: <MessageCircle size={18} />,
          path: "/admin/leads",
          description: "Entrada & Triagem",
        },
        {
          label: "Clients",
          icon: <UsersRound size={18} />,
          path: "/admin/clients",
          description: "Ecosystem",
        },
        {
          label: "Quotes",
          icon: <FileText size={18} />,
          path: "/admin/quotes",
          description: "Orçamentos",
        },
        {
          label: "Contract",
          icon: <ScrollText size={18} />,
          path: "/admin/contracts",
          description: "Motor Legal",
        },
        {
          label: "Modelos de Contrato",
          icon: <FileText size={18} />,
          path: "/admin/contract-templates",
          description: "Templates legais",
        },
        {
          label: "Ensaios de Portfólio",
          icon: <Radio size={18} />,
          path: "/admin/portfolio-sessions",
          aliases: ["/admin/portfolio-sessions", "/admin/portfolio"],
          description: "Ensaios colaborativos",
        },
        {
          label: "Documents",
          icon: <FileArchive size={18} />,
          path: "/admin/documents",
          description: "PDFs privados",
        },
        {
          label: "Scheduling",
          icon: <CalendarDays size={18} />,
          path: "/admin/agenda",
          description: "Calendário",
        },
        {
          label: "Payments",
          icon: <CreditCard size={18} />,
          path: "/admin/payments",
          description: "Recebíveis",
        },
        {
          label: "Galleries",
          icon: <Images size={18} />,
          path: "/admin/galleries",
          aliases: ["/admin/galleries", "/admin/client-galleries"],
          description: "Entrega Final",
        },
        {
          label: "Automation",
          icon: <Workflow size={18} />,
          path: "/admin/automation",
          description: "Motor Global",
        },
      ],
    },
    {
      title: "Portfolio",
      items: [
        {
          label: "Projetos",
          icon: <FolderKanban size={18} />,
          path: "/admin/projects",
          description: "Ensaios",
        },
        {
          label: "Hero",
          icon: <Aperture size={18} />,
          path: "/admin/hero",
          description: "Destaques iniciais",
        },
        {
          label: "Categorias",
          icon: <TagIcon size={18} />,
          path: "/admin/categories",
          description: "Taxonomia",
        },
        {
          label: "Bastidores",
          icon: <Film size={18} />,
          path: "/admin/backstage",
          description: "Backstage",
        },
      ],
    },
    {
      title: "System",
      items: [
        {
          label: "Settings",
          icon: <SettingsIcon size={18} />,
          path: "/admin/settings",
          description: "Configurações",
        },
        {
          label: "Google Calendar",
          icon: <CalendarDays size={18} />,
          path: "/admin/settings/google-calendar",
          description: "Agenda externa",
        },
        {
          label: "Comercial",
          icon: <SlidersHorizontal size={18} />,
          path: "/admin/commercial",
          description: "Pacotes & preços",
        },
        {
          label: "Usuários",
          icon: <UsersRound size={18} />,
          path: "/admin/users",
          description: "Acessos",
        },
      ],
    },
  ];

  const isItemActive = (item: { path?: string; aliases?: string[] }) => {
    if (!item.path) return false;
    if (item.path === "/admin") return location.pathname === "/admin";
    if (item.path === "/admin/settings") return location.pathname === "/admin/settings";
    const paths = item.aliases ?? [item.path];
    return paths.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));
  };

  return (
    <div className="admin-shell min-h-dvh bg-[#030303] text-white flex font-body">
      {menuOpen ? (
        <div className="fixed inset-0 z-[90] lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-xl"
            aria-label="Fechar menu"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[min(88vw,340px)] flex-col border-r border-white/[0.08] bg-[#050404] shadow-[30px_0_100px_rgba(0,0,0,0.55)]">
            <div className="flex items-center justify-between px-5 py-5">
              <Link to="/admin" className="flex items-center gap-3">
                <div className="relative h-10 w-10 overflow-hidden rounded-[16px] border border-[#f4c7d7]/25 bg-[#f4c7d7]/10">
                  <div className="absolute inset-[9px] rounded-full border border-[#f4c7d7]/70" />
                  <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#f4c7d7]/25" />
                  <div className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#f4c7d7]/25" />
                </div>
                <div>
                  <p className="text-lg font-black uppercase leading-none tracking-[0.18em]">Mayra</p>
                  <p className="mt-1 text-[8px] font-black uppercase tracking-[0.28em] text-white/25">Balboni</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.035] text-white/60"
                aria-label="Fechar menu"
              >
                <X size={19} />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-4 pb-5 custom-scrollbar">
              <div className="space-y-6">
                {navSections.map((section) => (
                  <div key={section.title} className="space-y-2">
                    <p className="px-3 text-[9px] font-black uppercase tracking-[0.28em] text-white/22">{section.title}</p>
                    <div className="space-y-1">
                      {section.items.map((item) => {
                        const isActive = isItemActive(item);
                        if (item.disabled || !item.path) {
                          return (
                            <div key={item.label} className="flex min-h-12 items-center gap-3 rounded-[18px] px-3 py-2 text-white/24 opacity-65">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] border border-white/[0.06] bg-white/[0.025]">{item.icon}</span>
                              <span className="text-[12px] font-black uppercase tracking-[0.12em]">{item.label}</span>
                            </div>
                          );
                        }
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            className={cn(
                              "flex min-h-12 items-center gap-3 rounded-[18px] px-3 py-2 transition",
                              isActive ? "bg-[#f4c7d7] text-[#170d11]" : "text-white/58 hover:bg-white/[0.045] hover:text-white"
                            )}
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] border border-current/10 bg-black/[0.04]">{item.icon}</span>
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] font-black uppercase tracking-[0.12em]">{item.label}</span>
                              <span className="block truncate text-[9px] font-black uppercase tracking-[0.14em] opacity-55">{item.description}</span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </nav>

            <div className="border-t border-white/[0.06] p-4">
              <Button
                variant="ghost"
                onClick={handleLogout}
                className="h-12 w-full justify-start gap-3 rounded-[18px] text-red-300/55 hover:bg-red-500/10 hover:text-red-200"
              >
                <LogOut size={18} />
                Sair
              </Button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Sidebar */}
      <aside className="hidden w-[310px] border-r border-white/[0.07] bg-[#050404] lg:flex flex-col sticky top-0 h-dvh">
        <div className="px-8 pt-8 pb-6">
          <Link to="/admin" className="block group">
            <div className="flex items-center gap-4">
              <div className="relative h-11 w-11 overflow-hidden rounded-[18px] border border-[#f4c7d7]/25 bg-[#f4c7d7]/10">
                <div className="absolute inset-[10px] rounded-full border border-[#f4c7d7]/70" />
                <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#f4c7d7]/25" />
                <div className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#f4c7d7]/25" />
              </div>
              <div>
                <h1 className="text-[22px] font-black tracking-[0.28em] uppercase leading-none group-hover:text-[#f4c7d7] transition-colors">
                  Mayra
                </h1>
                <p className="text-[9px] text-white/25 uppercase tracking-[0.36em] font-black mt-2">
                  Balboni
                </p>
              </div>
            </div>
          </Link>
          <div className="mt-7 rounded-[22px] border border-white/[0.06] bg-white/[0.025] px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Runtime</span>
              <span className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">
                <CircleDot size={10} className="fill-[#f4c7d7]/50" />
                Live
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-5 pb-5 custom-scrollbar">
          <div className="space-y-7">
            {navSections.map((section) => (
              <div key={section.title} className="space-y-2">
                <p className="px-4 text-[9px] font-black uppercase tracking-[0.32em] text-white/20">
                  {section.title}
                </p>
                <div className="space-y-1.5">
                  {section.items.map((item) => {
                    const isActive = isItemActive(item);
                    const content = (
                      <>
                        <div
                          className={cn(
                            "relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] border transition-all duration-300",
                            isActive
                              ? "border-black/10 bg-black/[0.08] text-[#170d11]"
                              : "border-white/[0.06] bg-white/[0.025] text-white/40 group-hover:border-[#f4c7d7]/20 group-hover:text-[#f4c7d7]"
                          )}
                        >
                          {item.icon}
                        </div>
                        <div className="relative z-10 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-black tracking-tight">{item.label}</span>
                            {item.disabled ? (
                              <span className="rounded-full border border-white/10 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.18em] text-white/25">
                                Soon
                              </span>
                            ) : null}
                          </div>
                          <span
                            className={cn(
                              "mt-0.5 block truncate text-[9px] font-black uppercase tracking-[0.2em]",
                              isActive ? "text-[#170d11]/[0.55]" : "text-white/25 group-hover:text-white/40"
                            )}
                          >
                            {item.description}
                          </span>
                        </div>
                        {isActive ? (
                          <motion.div
                            layoutId="sidebar-active"
                            className="absolute inset-0 rounded-[20px] bg-[#f4c7d7]"
                            transition={{ type: "spring", bounce: 0.18, duration: 0.58 }}
                          />
                        ) : (
                          <ChevronRight
                            size={14}
                            className="relative z-10 ml-auto opacity-0 -translate-x-2 text-white/20 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                          />
                        )}
                      </>
                    );

                    if (item.disabled || !item.path) {
                      return (
                        <div
                          key={item.label}
                          className="group relative flex cursor-not-allowed items-center gap-3 overflow-hidden rounded-[20px] px-3 py-3 text-white/25 opacity-65"
                        >
                          {content}
                        </div>
                      );
                    }

                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        className={cn(
                          "group relative flex items-center gap-3 overflow-hidden rounded-[20px] px-3 py-3 transition-all duration-300",
                          isActive
                            ? "text-[#170d11] shadow-[0_18px_44px_rgba(244,199,215,0.12)]"
                            : "text-white/50 hover:bg-white/[0.035] hover:text-white"
                        )}
                      >
                        {content}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="border-t border-white/[0.06] p-6 space-y-3">
          <Button
            variant="ghost"
            asChild
            className="w-full justify-start gap-4 h-12 rounded-[18px] border border-white/[0.06] bg-white/[0.025] text-white/40 hover:text-white hover:bg-white/[0.055] font-black text-[10px] uppercase tracking-[0.22em]"
          >
            <a href="/" target="_blank" rel="noopener noreferrer">
              <ExternalLink size={18} />
              Ver Site
            </a>
          </Button>
          
          <Button
            variant="ghost"
            onClick={handleLogout}
            className="w-full justify-start gap-4 h-12 rounded-[18px] text-red-300/40 hover:text-red-200 hover:bg-red-500/10 font-black text-[10px] uppercase tracking-[0.22em]"
          >
            <LogOut size={18} />
            Sair
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="relative h-dvh min-w-0 flex-1 overflow-y-auto custom-scrollbar">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_0%,rgba(244,199,215,0.055),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.025),transparent_22%)]" />
        <header className="relative sticky top-0 z-50 flex min-h-20 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#030303]/[0.9] px-4 pb-3 pt-[calc(0.75rem+var(--safe-area-top))] backdrop-blur-2xl md:h-24 md:px-8 md:pt-3 lg:px-12">
          <div className="flex min-w-0 items-center gap-3 md:gap-4">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] border border-white/[0.08] bg-white/[0.035] text-white/70 lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu size={20} />
            </button>
            <div className="w-11 h-11 rounded-[18px] bg-[#f4c7d7]/10 border border-[#f4c7d7]/20 flex items-center justify-center text-[#f4c7d7]">
               <Aperture size={20} strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[9px] text-white/25 uppercase tracking-[0.2em] font-black sm:text-[10px] sm:tracking-[0.32em]">Sistema operacional de estúdio</p>
              <p className="mt-1 hidden text-xs text-white/50 font-semibold tracking-tight sm:block">cockpit editorial, comercial e financeiro</p>
            </div>
          </div>
          
          <div className="flex shrink-0 items-center gap-3 md:gap-6">
            <div className="hidden lg:flex items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.025] px-4 py-2">
              <Radio size={13} className="text-[#f4c7d7]" />
              <span className="text-[9px] font-black uppercase tracking-[0.24em] text-white/40">Live Admin</span>
            </div>
            <div className="hidden h-8 w-[1px] bg-white/[0.07] sm:block" />
            <div className="max-w-[128px] text-right sm:max-w-none">
              <p className="text-[10px] text-white/25 uppercase tracking-widest font-black">Operador</p>
              <p className="truncate text-xs font-bold text-white tracking-tight">
                {user?.displayName || user?.username || "—"}
              </p>
              {user?.role ? (
                <p className="text-[10px] text-white/20 uppercase tracking-widest font-black">{user.role}</p>
              ) : null}
            </div>
          </div>
        </header>

        <div className="relative p-4 pb-[calc(2rem+var(--safe-area-bottom))] md:p-8 lg:p-10 xl:p-12">
          {children}
        </div>
      </main>
    </div>
  );
};

export default AdminLayout;
