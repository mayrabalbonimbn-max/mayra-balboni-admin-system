import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Image, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import LegalLinks from "@/components/LegalLinks";
import { getGalleryPortalPath, getGalleryTokenFromInput, isGalleryHost } from "@/lib/galleryLinks";

const GalleryAccess = () => {
  const navigate = useNavigate();
  const [accessCode, setAccessCode] = useState("");
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    document.title = "Área de Galerias | Mayra Balboni";
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex,nofollow,noarchive";
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const token = getGalleryTokenFromInput(accessCode);
    if (!token) {
      toast.error("Digite o codigo ou cole o link da sua galeria.");
      return;
    }

    setIsChecking(true);
    try {
      const res = await api.post("/portal/login", { code: token });
      const accessToken = res.data.accessToken;
      if (!accessToken) throw new Error("missing_access_token");
      navigate(isGalleryHost(window.location.hostname) ? getGalleryPortalPath(accessToken) : `/galeria/${encodeURIComponent(accessToken)}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Código inválido ou expirado.");
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <main className="min-h-dvh overflow-hidden bg-[#080706] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_28%_20%,rgba(184,91,118,0.18),transparent_34%),radial-gradient(circle_at_80%_70%,rgba(255,255,255,0.08),transparent_30%)]" />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-7xl flex-col px-6 pb-[calc(1.5rem+var(--safe-area-bottom))] pt-[calc(1.5rem+var(--safe-area-top))]">
        <header className="flex items-center justify-between">
          <Link to="/" className="text-[11px] font-black uppercase tracking-[0.28em] text-white/55 hover:text-white">
            Mayra Balboni
          </Link>
          <Link
            to="/admin"
            className="inline-flex h-11 items-center rounded-full border border-white/10 bg-white/[0.04] px-5 text-[10px] font-black uppercase tracking-[0.18em] text-white/65 transition hover:bg-white/10 hover:text-white"
          >
            <UserRound size={14} className="mr-2" />
            Admin
          </Link>
        </header>

        <section className="grid flex-1 grid-cols-1 items-center gap-10 py-12 lg:grid-cols-[0.95fr_1.05fr]">
          <div className="space-y-8">
            <div className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-[10px] font-black uppercase tracking-[0.22em] text-[#f3b8c8]">
              <LockKeyhole size={14} className="mr-2" />
              Portal privado de galerias
            </div>
            <div>
              <h1 className="max-w-2xl text-5xl font-black uppercase italic tracking-tight md:text-7xl">
                Galeria Mayra Balboni
              </h1>
              <p className="mt-6 max-w-xl text-base leading-8 text-white/48 md:text-lg">
                Um acesso reservado para escolher fotos, acompanhar extras e baixar a entrega final em alta resolução quando a Mayra publicar.
              </p>
            </div>

            <div className="grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                ["01", "Escolha protegida"],
                ["02", "Extras rastreados"],
                ["03", "Entrega final"],
              ].map(([step, label]) => (
                <div key={step} className="rounded-2xl border border-white/8 bg-white/[0.035] p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#f3b8c8]">{step}</p>
                  <p className="mt-2 text-sm font-bold text-white/70">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="mx-auto w-full max-w-xl rounded-[34px] border border-white/10 bg-[#11100f]/80 p-5 shadow-[0_30px_100px_rgba(0,0,0,0.45)] backdrop-blur-xl md:p-7">
            <div className="rounded-[28px] border border-white/8 bg-white/[0.035] p-6 md:p-8">
              <div className="mb-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-black">
                <Image size={24} />
              </div>
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/35">Acesso da cliente</p>
              <h2 className="mt-3 text-3xl font-black uppercase italic">Entrar na galeria</h2>
              <p className="mt-3 text-sm leading-7 text-white/42">
                Acesse sua galeria privada com o código enviado pela Mayra.
              </p>

              <form onSubmit={submit} className="mt-8 space-y-4">
                <label className="block">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.22em] text-white/35">
                    Código de acesso
                  </span>
                  <input
                    value={accessCode}
                    onChange={(event) => setAccessCode(event.target.value)}
                    placeholder="Ex: MB-7KQ9HD"
                    className="h-14 w-full rounded-2xl border border-white/10 bg-black/30 px-5 text-sm font-bold text-white outline-none transition placeholder:text-white/22 focus:border-[#f3b8c8]/60"
                  />
                </label>
                <button
                  type="submit"
                  disabled={isChecking}
                  className="inline-flex h-14 w-full items-center justify-center rounded-2xl bg-white px-6 text-[11px] font-black uppercase tracking-[0.18em] text-black transition hover:bg-[#f7dbe3] disabled:opacity-60"
                >
                  {isChecking ? "Validando..." : "Acessar galeria"}
                  <ArrowRight size={17} className="ml-2" />
                </button>
              </form>

              <div className="mt-7 rounded-2xl border border-white/8 bg-black/20 p-4">
                <div className="flex gap-3">
                  <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#f3b8c8]" />
                  <p className="text-xs leading-6 text-white/42">
                    O link não lista outras galerias e não abre fotos de outra cliente. Downloads finais só aparecem quando a entrega for publicada.
                  </p>
                </div>
              </div>
              <LegalLinks
                className="mt-6 flex flex-wrap gap-3"
                linkClassName="text-[9px] font-black uppercase tracking-[0.16em] text-white/28 transition hover:text-white/70"
              />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};

export default GalleryAccess;
