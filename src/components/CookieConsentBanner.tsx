import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Settings2, X } from "lucide-react";
import {
  CookieConsentPreferences,
  defaultCookiePreferences,
  hasCookieConsentChoice,
  saveCookieConsent,
} from "@/lib/cookieConsent";

const allOptionalEnabled: CookieConsentPreferences = {
  necessary: true,
  analytics: true,
  marketing: true,
  preferences: true,
};

const essentialOnly: CookieConsentPreferences = {
  ...defaultCookiePreferences,
  necessary: true,
};

const CookieConsentBanner = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(!hasCookieConsentChoice());
  }, []);

  const apply = (preferences: CookieConsentPreferences) => {
    saveCookieConsent(preferences);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <aside className="fixed inset-x-3 bottom-3 z-[80] mx-auto max-w-5xl rounded-[22px] border border-white/12 bg-[#080808]/92 p-4 text-white shadow-[0_24px_90px_rgba(0,0,0,0.45)] backdrop-blur-2xl mobile-safe-bottom md:inset-x-4 md:bottom-6 md:p-5">
      <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <div className="flex items-center justify-between gap-4">
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#f4c7d7]">Privacidade</p>
            <button
              type="button"
              onClick={() => apply(essentialOnly)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/35 transition hover:bg-white/10 hover:text-white md:hidden"
              aria-label="Fechar banner de cookies"
            >
              <X size={15} />
            </button>
          </div>
          <h2 className="mt-2 text-lg font-black uppercase italic tracking-tight">Cookies sob controle</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">
            Usamos apenas o necessário por padrão. Analytics, marketing e preferências ficam desativados até você autorizar.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link to="/cookies" className="text-[10px] font-black uppercase tracking-[0.16em] text-white/32 underline-offset-4 transition hover:text-white hover:underline">
              Política de cookies
            </Link>
            <Link to="/privacidade" className="text-[10px] font-black uppercase tracking-[0.16em] text-white/32 underline-offset-4 transition hover:text-white hover:underline">
              Privacidade
            </Link>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3 md:min-w-[520px]">
          <button
            type="button"
            onClick={() => apply(allOptionalEnabled)}
            className="min-h-11 rounded-full bg-white px-4 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-black transition hover:bg-[#f4c7d7]"
          >
            Aceitar todos
          </button>
          <button
            type="button"
            onClick={() => apply(essentialOnly)}
            className="min-h-11 rounded-full border border-white/10 bg-white/[0.035] px-4 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            Rejeitar não essenciais
          </button>
          <Link
            to="/preferencias-de-cookies"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 px-4 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-[#f4c7d7] transition hover:bg-[#f4c7d7]/15"
          >
            <Settings2 size={14} />
            Personalizar
          </Link>
        </div>
      </div>
    </aside>
  );
};

export default CookieConsentBanner;
