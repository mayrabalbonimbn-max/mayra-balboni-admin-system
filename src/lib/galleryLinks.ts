const GALLERY_HOST = "galeria.mayrabalboni.com.br";
const MAIN_HOSTS = new Set(["mayrabalboni.com.br", "www.mayrabalboni.com.br", "admin.mayrabalboni.com.br"]);

export const isGalleryHost = (hostname: string) => hostname === GALLERY_HOST;
export const isProductionGalleryAwareHost = (hostname: string) => isGalleryHost(hostname) || MAIN_HOSTS.has(hostname);

export const getGalleryPortalPath = (token: string, mode: "root" | "selection" | "final" = "root") => {
  const encoded = encodeURIComponent(token);
  if (mode === "selection") return `/escolha/${encoded}`;
  if (mode === "final") return `/entrega/${encoded}`;
  return `/${encoded}`;
};

export const getMainDomainGalleryPath = (token: string, mode: "root" | "selection" | "final" = "root") => {
  const encoded = encodeURIComponent(token);
  if (mode === "selection") return `/galeria/escolha/${encoded}`;
  if (mode === "final") return `/galeria/entrega/${encoded}`;
  return `/galeria/${encoded}`;
};

export const getGalleryPortalUrl = (token: string, mode: "root" | "selection" | "final" = "root") => {
  if (typeof window === "undefined") return getMainDomainGalleryPath(token, mode);
  const path = getGalleryPortalPath(token, mode);
  if (isProductionGalleryAwareHost(window.location.hostname)) return `https://${GALLERY_HOST}${path}`;
  return getMainDomainGalleryPath(token, mode);
};

export const getGalleryLoginUrl = () => {
  if (typeof window === "undefined") return "/galeria";
  if (isProductionGalleryAwareHost(window.location.hostname)) return `https://${GALLERY_HOST}/cliente`;
  return "/galeria";
};

export const getGalleryTokenFromInput = (input: string) => {
  const trimmed = input.trim();
  if (!trimmed) return "";

  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split("/").filter(Boolean);
    return segments.at(-1) || "";
  } catch {
    const pathToken = trimmed.match(/\/(?:galeria|cliente|escolha|entrega)\/([^/?#]+)/i)?.[1];
    return (pathToken || trimmed).replace(/[^a-zA-Z0-9_-]/g, "");
  }
};
