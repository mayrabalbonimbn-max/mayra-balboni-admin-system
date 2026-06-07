const CONTRACT_HOST = "contrato.mayrabalboni.com.br";
const MAIN_HOSTS = new Set(["mayrabalboni.com.br", "www.mayrabalboni.com.br", "admin.mayrabalboni.com.br"]);

export const isProductionMayraHost = (hostname: string) => hostname === CONTRACT_HOST || MAIN_HOSTS.has(hostname);

export const getContractPortalPath = (token: string) => `/${encodeURIComponent(token)}`;

export const getContractPortalUrl = (token: string) => {
  const path = getContractPortalPath(token);
  if (typeof window === "undefined") return path;

  if (isProductionMayraHost(window.location.hostname)) {
    return `https://${CONTRACT_HOST}${path}`;
  }

  return `/contrato/${encodeURIComponent(token)}`;
};

export const getContractTokenFromInput = (input: string) => {
  const trimmed = input.trim();
  if (!trimmed) return "";

  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split("/").filter(Boolean);
    return segments.at(-1) || "";
  } catch {
    const segments = trimmed.split(/[/?#]/).filter(Boolean);
    return segments.at(-1) || trimmed;
  }
};
