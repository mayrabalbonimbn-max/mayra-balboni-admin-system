import { NavLink, useNavigate } from "react-router-dom";
import { CreditCard, Download, Images, LayoutDashboard, LogOut, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navItems = [
  { label: "Dashboard", path: "/admin", icon: LayoutDashboard },
  { label: "Galerias de escolha", path: "/admin/galleries", icon: Images },
  { label: "Galerias finais", path: "/admin/final", icon: Sparkles },
  { label: "Pagamentos de extras", path: "/admin/extras", icon: CreditCard },
  { label: "Downloads", path: "/admin/downloads", icon: Download },
];

const GalleriesAdminLayout = ({ children }: { children: React.ReactNode }) => {
  const navigate = useNavigate();

  const handleLogout = () => {
    localStorage.removeItem("token");
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "MAYRA_BALBONI_CLEAR_RUNTIME_CACHES" });
    }
    navigate("/admin/login");
  };

  return (
    <div className="admin-shell min-h-dvh bg-[#050404] text-white">
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#050404]/92 pt-[var(--safe-area-top)] backdrop-blur-2xl">
        <div className="mx-auto flex w-full max-w-[1520px] flex-col gap-4 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <NavLink to="/admin" className="flex items-center gap-4">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[18px] border border-[#f3b8c8]/25 bg-[#f3b8c8]/10">
              <Images className="text-[#f3b8c8]" size={20} />
              <span className="absolute inset-x-2 bottom-2 h-px bg-[#f3b8c8]/35" />
            </div>
            <div>
              <p className="text-base font-black uppercase leading-none tracking-[0.18em] text-white">Mayra Balboni</p>
              <p className="mt-1 text-[10px] font-black uppercase tracking-[0.28em] text-[#f3b8c8]/70">Área de Galerias</p>
            </div>
          </NavLink>

          <nav className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar lg:overflow-visible lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/admin"}
                  className={({ isActive }) =>
                    cn(
                      "flex h-10 shrink-0 items-center gap-2 rounded-2xl border px-3 text-[10px] font-black uppercase tracking-[0.14em] transition",
                      isActive
                        ? "border-[#f3b8c8]/30 bg-[#f3b8c8]/12 text-[#f3b8c8]"
                        : "border-white/[0.07] bg-white/[0.025] text-white/45 hover:bg-white/[0.055] hover:text-white/80"
                    )
                  }
                >
                  <Icon size={14} />
                  {item.label}
                </NavLink>
              );
            })}
            <Button
              type="button"
              onClick={handleLogout}
              variant="outline"
              className="h-10 shrink-0 rounded-2xl border-white/[0.07] bg-white/[0.025] px-3 text-[10px] font-black uppercase tracking-[0.14em] text-white/45 hover:bg-white/[0.055] hover:text-white"
            >
              <LogOut size={14} className="mr-2" />
              Sair
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1520px] px-4 pb-[calc(1.5rem+var(--safe-area-bottom))] pt-6 sm:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
    </div>
  );
};

export default GalleriesAdminLayout;
