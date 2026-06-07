import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { officialContacts } from "@/config/officialContacts";

const CANONICAL_ORIGIN = "https://www.mayrabalboni.com.br";
const OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.jpg`;
const PUBLIC_HOSTS = new Set(["mayrabalboni.com.br", "www.mayrabalboni.com.br", "localhost", "127.0.0.1"]);
const PRIVATE_HOSTS = new Set([
  "admin.mayrabalboni.com.br",
  "formulario.mayrabalboni.com.br",
  "contrato.mayrabalboni.com.br",
  "galeria.mayrabalboni.com.br",
  "portfolio.mayrabalboni.com.br",
]);

const privatePathPrefixes = [
  "/admin",
  "/api",
  "/contrato",
  "/galeria",
  "/cliente",
  "/documents",
  "/uploads",
  "/private",
  "/formulario",
  "/formulario-portfolio",
  "/ensaio-portfolio",
  "/contato/formulario",
];

const defaultDescription =
  "Ensaios fotográficos em São Paulo com direção sensível, processo profissional, contrato, agenda e galeria privada para seleção e entrega das fotos.";

type SeoConfig = {
  title: string;
  description: string;
  canonicalPath: string;
  keywords?: string;
  breadcrumb?: Array<{ name: string; path: string }>;
};

const pageSeo: Record<string, SeoConfig> = {
  "/": {
    title: "Mayra Balboni | Fotógrafa em São Paulo",
    description:
      "Fotografia de retratos e ensaios em São Paulo com direção cuidadosa, processo profissional, contrato digital, agenda e galeria privada.",
    canonicalPath: "/",
  },
  "/portfolio": {
    title: "Portfólio | Mayra Balboni Fotografia",
    description:
      "Conheça o portfólio de ensaios fotográficos, retratos e projetos autorais da fotógrafa Mayra Balboni em São Paulo.",
    canonicalPath: "/portfolio",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Portfólio", path: "/portfolio" },
    ],
  },
  "/projetos": {
    title: "Portfólio | Mayra Balboni Fotografia",
    description:
      "Conheça o portfólio de ensaios fotográficos, retratos e projetos autorais da fotógrafa Mayra Balboni em São Paulo.",
    canonicalPath: "/portfolio",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Portfólio", path: "/portfolio" },
    ],
  },
  "/ensaios": {
    title: "Ensaios Fotográficos em São Paulo | Mayra Balboni",
    description:
      "Ensaios fotográficos externos ou em estúdio, com direção, seleção em galeria privada e entrega digital em alta qualidade.",
    canonicalPath: "/ensaios",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Ensaios", path: "/ensaios" },
    ],
  },
  "/servicos": {
    title: "Serviços Fotográficos | Mayra Balboni",
    description:
      "Conheça os serviços de fotografia, ensaios, retratos, portfólio e entregas digitais oferecidos por Mayra Balboni.",
    canonicalPath: "/servicos",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Serviços", path: "/servicos" },
    ],
  },
  "/contato": {
    title: "Contato | Mayra Balboni Fotografia",
    description:
      "Entre em contato para solicitar orçamento, tirar dúvidas ou iniciar seu ensaio fotográfico com Mayra Balboni.",
    canonicalPath: "/contato",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Contato", path: "/contato" },
    ],
  },
  "/categorias": {
    title: "Categorias de Ensaios | Mayra Balboni Fotografia",
    description:
      "Explore categorias de retratos, ensaios externos, estúdio e projetos editoriais da fotógrafa Mayra Balboni.",
    canonicalPath: "/categorias",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Categorias", path: "/categorias" },
    ],
  },
  "/infos": {
    title: "Sobre Mayra Balboni | Fotógrafa em São Paulo",
    description:
      "Conheça a fotógrafa Mayra Balboni e sua abordagem para retratos, ensaios fotográficos e projetos de portfólio em São Paulo.",
    canonicalPath: "/infos",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Sobre", path: "/infos" },
    ],
  },
  "/privacidade": {
    title: "Política de Privacidade | Mayra Balboni",
    description:
      "Política de Privacidade do site, formulários, contratos e galerias da Mayra Balboni Fotografia.",
    canonicalPath: "/privacidade",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Privacidade", path: "/privacidade" },
    ],
  },
  "/termos": {
    title: "Termos de Uso | Mayra Balboni",
    description: "Termos de uso do site público e dos portais privados da Mayra Balboni Fotografia.",
    canonicalPath: "/termos",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Termos", path: "/termos" },
    ],
  },
  "/cookies": {
    title: "Política de Cookies | Mayra Balboni",
    description: "Informações sobre cookies e preferências de privacidade no site Mayra Balboni.",
    canonicalPath: "/cookies",
    breadcrumb: [
      { name: "Início", path: "/" },
      { name: "Cookies", path: "/cookies" },
    ],
  },
};

const defaultKeywords =
  "fotógrafa em São Paulo, ensaio fotográfico, retratos, fotografia de portfólio, ensaio feminino, ensaio externo, ensaio em estúdio, Mayra Balboni";

const isPrivateSurface = (hostname: string, pathname: string) =>
  PRIVATE_HOSTS.has(hostname) || privatePathPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

const publicSeoForPath = (pathname: string): SeoConfig => {
  if (pathname.startsWith("/project/")) {
    return {
      title: "Projeto Fotográfico | Mayra Balboni Fotografia",
      description:
        "Projeto do portfólio de Mayra Balboni, com retratos e ensaios fotográficos realizados em São Paulo.",
      canonicalPath: pathname,
      breadcrumb: [
        { name: "Início", path: "/" },
        { name: "Portfólio", path: "/portfolio" },
        { name: "Projeto", path: pathname },
      ],
    };
  }
  return pageSeo[pathname] ?? pageSeo["/"];
};

const setMeta = (selector: string, attributes: Record<string, string>) => {
  let element = document.head.querySelector(selector) as HTMLMetaElement | HTMLLinkElement | null;
  if (!element) {
    element = selector.startsWith("link")
      ? document.createElement("link")
      : document.createElement("meta");
    Object.entries(attributes)
      .filter(([key]) => key === "name" || key === "property" || key === "rel")
      .forEach(([key, value]) => element!.setAttribute(key, value));
    document.head.appendChild(element);
  }
  Object.entries(attributes).forEach(([key, value]) => element!.setAttribute(key, value));
};

const setJsonLd = (id: string, data: unknown) => {
  let script = document.getElementById(id) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement("script");
    script.id = id;
    script.type = "application/ld+json";
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
};

const removeJsonLd = (id: string) => document.getElementById(id)?.remove();

const businessSchema = {
  "@context": "https://schema.org",
  "@type": ["LocalBusiness", "ProfessionalService"],
  "@id": `${CANONICAL_ORIGIN}/#mayra-balboni`,
  name: "Mayra Balboni",
  url: `${CANONICAL_ORIGIN}/`,
  image: OG_IMAGE,
  description: defaultDescription,
  areaServed: {
    "@type": "City",
    name: "São Paulo",
    addressRegion: "SP",
    addressCountry: "BR",
  },
  address: {
    "@type": "PostalAddress",
    addressLocality: "São Paulo",
    addressRegion: "SP",
    addressCountry: "BR",
  },
  serviceType: [
    "Ensaio fotográfico",
    "Retratos",
    "Fotografia de portfólio",
    "Ensaio em estúdio",
    "Ensaio externo",
  ],
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "Atendimento",
    email: officialContacts.generalEmail,
    areaServed: "BR",
    availableLanguage: "pt-BR",
  },
  sameAs: ["https://instagram.com/itsmayphotography"],
};

const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${CANONICAL_ORIGIN}/#website`,
  name: "Mayra Balboni Fotografia",
  url: `${CANONICAL_ORIGIN}/`,
  inLanguage: "pt-BR",
  publisher: { "@id": `${CANONICAL_ORIGIN}/#mayra-balboni` },
};

const breadcrumbSchema = (items: Array<{ name: string; path: string }>) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: item.name,
    item: `${CANONICAL_ORIGIN}${item.path}`,
  })),
});

export const SeoManager = () => {
  const location = useLocation();

  useEffect(() => {
    const hostname = window.location.hostname;
    const pathname = location.pathname || "/";

    document.documentElement.lang = "pt-BR";

    if (isPrivateSurface(hostname, pathname) || !PUBLIC_HOSTS.has(hostname)) {
      document.title = "Área privada | Mayra Balboni";
      setMeta('meta[name="robots"]', { name: "robots", content: "noindex,nofollow,noarchive,noimageindex" });
      setMeta('meta[name="googlebot"]', { name: "googlebot", content: "noindex,nofollow,noarchive,noimageindex" });
      removeJsonLd("seo-business-jsonld");
      removeJsonLd("seo-website-jsonld");
      removeJsonLd("seo-breadcrumb-jsonld");
      return;
    }

    const seo = publicSeoForPath(pathname);
    const canonicalUrl = `${CANONICAL_ORIGIN}${seo.canonicalPath}`;
    document.title = seo.title;
    setMeta('meta[name="description"]', { name: "description", content: seo.description });
    setMeta('meta[name="keywords"]', { name: "keywords", content: seo.keywords || defaultKeywords });
    setMeta('meta[name="robots"]', { name: "robots", content: "index,follow" });
    setMeta('meta[name="googlebot"]', { name: "googlebot", content: "index,follow" });
    setMeta('link[rel="canonical"]', { rel: "canonical", href: canonicalUrl });
    setMeta('meta[property="og:title"]', { property: "og:title", content: seo.title });
    setMeta('meta[property="og:description"]', { property: "og:description", content: seo.description });
    setMeta('meta[property="og:type"]', { property: "og:type", content: "website" });
    setMeta('meta[property="og:url"]', { property: "og:url", content: canonicalUrl });
    setMeta('meta[property="og:image"]', { property: "og:image", content: OG_IMAGE });
    setMeta('meta[property="og:image:secure_url"]', { property: "og:image:secure_url", content: OG_IMAGE });
    setMeta('meta[property="og:site_name"]', { property: "og:site_name", content: "Mayra Balboni" });
    setMeta('meta[property="og:locale"]', { property: "og:locale", content: "pt_BR" });
    setMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
    setMeta('meta[name="twitter:title"]', { name: "twitter:title", content: seo.title });
    setMeta('meta[name="twitter:description"]', { name: "twitter:description", content: seo.description });
    setMeta('meta[name="twitter:image"]', { name: "twitter:image", content: OG_IMAGE });

    setJsonLd("seo-business-jsonld", businessSchema);
    setJsonLd("seo-website-jsonld", websiteSchema);
    if (seo.breadcrumb?.length) setJsonLd("seo-breadcrumb-jsonld", breadcrumbSchema(seo.breadcrumb));
    else removeJsonLd("seo-breadcrumb-jsonld");
  }, [location.pathname]);

  return null;
};

