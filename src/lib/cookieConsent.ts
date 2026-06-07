export type CookieConsentCategory = "necessary" | "analytics" | "marketing" | "preferences";

export type CookieConsentPreferences = Record<CookieConsentCategory, boolean>;

export type StoredCookieConsent = {
  version: 1;
  savedAt: string;
  preferences: CookieConsentPreferences;
};

export const COOKIE_CONSENT_STORAGE_KEY = "mayra_balboni_cookie_preferences_v1";

export const defaultCookiePreferences: CookieConsentPreferences = {
  necessary: true,
  analytics: false,
  marketing: false,
  preferences: false,
};

export const cookieCategories: Array<{
  key: CookieConsentCategory;
  title: string;
  description: string;
  required?: boolean;
}> = [
  {
    key: "necessary",
    title: "Necessários",
    description: "Mantêm o site, segurança, formulários, autenticação administrativa e links privados funcionando.",
    required: true,
  },
  {
    key: "analytics",
    title: "Analytics",
    description: "Mediriam uso e desempenho do site. Permanecem bloqueados até autorização.",
  },
  {
    key: "marketing",
    title: "Marketing",
    description: "Pixels e campanhas. Permanecem bloqueados até autorização específica.",
  },
  {
    key: "preferences",
    title: "Preferências",
    description: "Lembrariam escolhas visuais e configurações não essenciais da experiência.",
  },
];

const isBrowser = () => typeof window !== "undefined";

const normalizePreferences = (value: Partial<CookieConsentPreferences> | undefined): CookieConsentPreferences => ({
  necessary: true,
  analytics: Boolean(value?.analytics),
  marketing: Boolean(value?.marketing),
  preferences: Boolean(value?.preferences),
});

export const readCookieConsent = (): StoredCookieConsent | null => {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCookieConsent>;
    if (parsed.version !== 1 || !parsed.preferences) return null;
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date(0).toISOString(),
      preferences: normalizePreferences(parsed.preferences),
    };
  } catch {
    return null;
  }
};

export const saveCookieConsent = (preferences: Partial<CookieConsentPreferences>) => {
  if (!isBrowser()) return;
  const consent: StoredCookieConsent = {
    version: 1,
    savedAt: new Date().toISOString(),
    preferences: normalizePreferences(preferences),
  };
  window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(consent));
  window.dispatchEvent(new CustomEvent("mayra-balboni-cookie-consent-updated", { detail: consent }));
};

export const hasCookieConsentChoice = () => Boolean(readCookieConsent());

export const getCookiePreferences = () => readCookieConsent()?.preferences ?? defaultCookiePreferences;

export const canUseCookieCategory = (category: CookieConsentCategory) => {
  if (category === "necessary") return true;
  return Boolean(getCookiePreferences()[category]);
};
