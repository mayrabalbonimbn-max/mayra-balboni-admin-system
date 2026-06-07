import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
import About from "./pages/Infos.tsx";
import Contact from "./pages/Contato.tsx";
import ProjectsPage from "./pages/ProjectsPage.tsx";
import Project from "./pages/Project.tsx";
import BastidoresPage from "./pages/BastidoresPage.tsx";
import CategoriasPage from "./pages/CategoriasPage.tsx";
import NotFound from "./pages/NotFound.tsx";
import AdminLogin from "./pages/admin/Login.tsx";
import AdminOverview from "./pages/admin/Overview.tsx";
import AdminProjectsList from "./pages/admin/Dashboard.tsx";
import CategoryManager from "./pages/admin/CategoryManager.tsx";
import InfoManager from "./pages/admin/InfoManager.tsx";
import ContactManager from "./pages/admin/ContactManager.tsx";
import AdminGallery from "./pages/admin/AdminGallery.tsx";
import AdminProjectForm from "./pages/admin/ProjectForm.tsx";
import ProtectedRoute from "./components/admin/ProtectedRoute.tsx";
import AdminLayout from "./components/admin/AdminLayout.tsx";
import ContractsAdminLayout from "./components/contracts/ContractsAdminLayout.tsx";
import GalleriesAdminLayout from "./components/galleries/GalleriesAdminLayout.tsx";
import HeroConfigurator from "./pages/admin/HeroConfigurator.tsx";
import SettingsManager from "./pages/admin/SettingsManager.tsx";
import GoogleCalendarSettingsManager from "./pages/admin/GoogleCalendarSettingsManager.tsx";
import BackstageManager from "./pages/admin/BackstageManager.tsx";
import LeadsManager from "./pages/admin/LeadsManager.tsx";
import ClientsManager from "./pages/admin/ClientsManager.tsx";
import AgendaManager from "./pages/admin/AgendaManager.tsx";
import UsersManager from "./pages/admin/UsersManager.tsx";
import QuotesManager from "./pages/admin/QuotesManager.tsx";
import ContractsManager from "./pages/admin/ContractsManager.tsx";
import ContractTemplatesManager from "./pages/admin/ContractTemplatesManager.tsx";
import PaymentsManager from "./pages/admin/PaymentsManager.tsx";
import ClientGalleriesManager from "./pages/admin/ClientGalleriesManager.tsx";
import AutomationManager from "./pages/admin/AutomationManager.tsx";
import CommercialSettingsManager from "./pages/admin/CommercialSettingsManager.tsx";
import DocumentsManager from "./pages/admin/DocumentsManager.tsx";
import PortfolioSessionAdmin from "./pages/admin/PortfolioSessionAdmin.tsx";
import ScrollToTop from "./components/ScrollToTop";
import ClientPortal from "./pages/ClientPortal.tsx";
import GalleryAccess from "./pages/GalleryAccess.tsx";
import ContractSign from "./pages/ContractSign.tsx";
import ContractAccess from "./pages/ContractAccess.tsx";
import ContractsDashboard from "./pages/contracts/ContractsDashboard.tsx";
import GalleriesDashboard from "./pages/galleries/GalleriesDashboard.tsx";
import Formulario from "./pages/Formulario.tsx";
import ContractForm from "./pages/ContractForm.tsx";
import PortfolioSessionForm from "./pages/PortfolioSessionForm.tsx";
import ChatGPTButton from "./components/ChatGPTButton";
import CookieConsentBanner from "./components/CookieConsentBanner";
import { SeoManager } from "./components/Seo";
import { CookiePreferencesPage, CookiesPage, PrivacyPage, TermsPage } from "./pages/LegalPages.tsx";
import { getGalleryPortalPath } from "./lib/galleryLinks.ts";
import ServicesPage from "./pages/ServicesPage.tsx";

const queryClient = new QueryClient();

const isContractFormHost = () =>
  typeof window !== "undefined" && window.location.hostname === "formulario.mayrabalboni.com.br";

const isGalleryHost = () =>
  typeof window !== "undefined" && window.location.hostname === "galeria.mayrabalboni.com.br";

const isContractHost = () =>
  typeof window !== "undefined" && window.location.hostname === "contrato.mayrabalboni.com.br";

const isAdminHost = () =>
  typeof window !== "undefined" && window.location.hostname === "admin.mayrabalboni.com.br";

const isPortfolioSessionHost = () =>
  typeof window !== "undefined" && window.location.hostname === "portfolio.mayrabalboni.com.br";

const ContractMainDomainEntry = () => {
  const { token } = useParams();

  if (
    token &&
    typeof window !== "undefined" &&
    ["mayrabalboni.com.br", "www.mayrabalboni.com.br"].includes(window.location.hostname)
  ) {
    window.location.replace(`https://contrato.mayrabalboni.com.br/${encodeURIComponent(token)}${window.location.search}`);
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 text-center text-white">
        <p className="text-sm text-white/45">Abrindo área de contratos...</p>
      </div>
    );
  }

  return <ContractSign />;
};

const GalleryMainDomainEntry = ({ mode = "root" }: { mode?: "root" | "selection" | "final" }) => {
  const { token } = useParams();

  if (
    token &&
    typeof window !== "undefined" &&
    ["mayrabalboni.com.br", "www.mayrabalboni.com.br"].includes(window.location.hostname)
  ) {
    window.location.replace(`https://galeria.mayrabalboni.com.br${getGalleryPortalPath(token, mode)}${window.location.search}`);
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 text-center text-white">
        <p className="text-sm text-white/45">Abrindo galeria privada...</p>
      </div>
    );
  }

  return <ClientPortal />;
};

const AppRoutes = () => {
  if (isContractHost()) {
    return (
      <Routes>
        <Route path="/" element={<ContractAccess />} />
        <Route path="/login" element={<AdminLogin />} />
        <Route path="/cliente" element={<ContractAccess />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/admin" element={<ContractsAdminLayout><ContractsDashboard /></ContractsAdminLayout>} />
          <Route path="/dashboard" element={<ContractsAdminLayout><ContractsDashboard /></ContractsAdminLayout>} />
          <Route path="/admin/contracts" element={<ContractsAdminLayout><ContractsDashboard /></ContractsAdminLayout>} />
          <Route path="/admin/contracts/:id" element={<ContractsAdminLayout><ContractsDashboard /></ContractsAdminLayout>} />
          <Route path="/admin/documents" element={<ContractsAdminLayout><ContractsDashboard view="documents" /></ContractsAdminLayout>} />
          <Route path="/admin/settings" element={<ContractsAdminLayout><ContractsDashboard view="settings" /></ContractsAdminLayout>} />
        </Route>
        <Route path="/status/:token" element={<ContractSign />} />
        <Route path="/contrato/:token" element={<ContractSign />} />
        <Route path="/:token" element={<ContractSign />} />
        <Route path="*" element={<ContractAccess />} />
      </Routes>
    );
  }

  if (isAdminHost()) {
    return (
      <Routes>
        <Route path="/" element={<Navigate to="/admin/login" replace />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/admin" element={<AdminLayout><AdminOverview /></AdminLayout>} />
          <Route path="/admin/projects" element={<AdminLayout><AdminProjectsList /></AdminLayout>} />
          <Route path="/admin/categories" element={<AdminLayout><CategoryManager /></AdminLayout>} />
          <Route path="/admin/gallery" element={<AdminLayout><AdminGallery /></AdminLayout>} />
          <Route path="/admin/hero" element={<AdminLayout><HeroConfigurator /></AdminLayout>} />
          <Route path="/admin/backstage" element={<AdminLayout><BackstageManager /></AdminLayout>} />
          <Route path="/admin/infos" element={<AdminLayout><InfoManager /></AdminLayout>} />
          <Route path="/admin/contact" element={<AdminLayout><ContactManager /></AdminLayout>} />
          <Route path="/admin/settings" element={<AdminLayout><SettingsManager /></AdminLayout>} />
          <Route path="/admin/settings/google-calendar" element={<AdminLayout><GoogleCalendarSettingsManager /></AdminLayout>} />
          <Route path="/admin/leads" element={<AdminLayout><LeadsManager /></AdminLayout>} />
          <Route path="/admin/quotes" element={<AdminLayout><QuotesManager /></AdminLayout>} />
          <Route path="/admin/contracts" element={<AdminLayout><ContractsManager /></AdminLayout>} />
          <Route path="/admin/contracts/:id" element={<AdminLayout><ContractsManager /></AdminLayout>} />
          <Route path="/admin/contract-templates" element={<AdminLayout><ContractTemplatesManager /></AdminLayout>} />
          <Route path="/admin/portfolio-sessions" element={<AdminLayout><PortfolioSessionAdmin /></AdminLayout>} />
          <Route path="/admin/portfolio" element={<AdminLayout><PortfolioSessionAdmin /></AdminLayout>} />
          <Route path="/admin/documents" element={<AdminLayout><DocumentsManager /></AdminLayout>} />
          <Route path="/admin/payments" element={<AdminLayout><PaymentsManager /></AdminLayout>} />
          <Route path="/admin/client-galleries" element={<AdminLayout><ClientGalleriesManager /></AdminLayout>} />
          <Route path="/admin/galleries" element={<AdminLayout><ClientGalleriesManager /></AdminLayout>} />
          <Route path="/admin/clients" element={<AdminLayout><ClientsManager /></AdminLayout>} />
          <Route path="/admin/agenda" element={<AdminLayout><AgendaManager /></AdminLayout>} />
          <Route path="/admin/automation" element={<AdminLayout><AutomationManager /></AdminLayout>} />
          <Route path="/admin/commercial" element={<AdminLayout><CommercialSettingsManager /></AdminLayout>} />
          <Route path="/admin/users" element={<AdminLayout><UsersManager /></AdminLayout>} />
          <Route path="/admin/projects/new" element={<AdminLayout><AdminProjectForm /></AdminLayout>} />
          <Route path="/admin/projects/:id/edit" element={<AdminLayout><AdminProjectForm /></AdminLayout>} />
        </Route>
        <Route path="*" element={<Navigate to="/admin/login" replace />} />
      </Routes>
    );
  }

  if (isGalleryHost()) {
    return (
      <Routes>
        <Route path="/" element={<GalleryAccess />} />
        <Route path="/cliente" element={<GalleryAccess />} />
        <Route path="/login" element={<AdminLogin />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/admin" element={<GalleriesAdminLayout><GalleriesDashboard /></GalleriesAdminLayout>} />
          <Route path="/dashboard" element={<GalleriesAdminLayout><GalleriesDashboard /></GalleriesAdminLayout>} />
          <Route path="/admin/galleries" element={<GalleriesAdminLayout><GalleriesDashboard /></GalleriesAdminLayout>} />
          <Route path="/admin/galleries/:id" element={<GalleriesAdminLayout><GalleriesDashboard /></GalleriesAdminLayout>} />
          <Route path="/admin/final" element={<GalleriesAdminLayout><GalleriesDashboard view="final" /></GalleriesAdminLayout>} />
          <Route path="/admin/extras" element={<GalleriesAdminLayout><GalleriesDashboard view="extras" /></GalleriesAdminLayout>} />
          <Route path="/admin/downloads" element={<GalleriesAdminLayout><GalleriesDashboard view="downloads" /></GalleriesAdminLayout>} />
          <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
        </Route>
        <Route path="/privacidade" element={<PrivacyPage />} />
        <Route path="/termos" element={<TermsPage />} />
        <Route path="/cookies" element={<CookiesPage />} />
        <Route path="/preferencias-de-cookies" element={<CookiePreferencesPage />} />
        <Route path="/:token" element={<ClientPortal />} />
        <Route path="/escolha/:token" element={<ClientPortal />} />
        <Route path="/entrega/:token" element={<ClientPortal />} />
        <Route path="*" element={<GalleryAccess />} />
      </Routes>
    );
  }

  if (isPortfolioSessionHost()) {
    return (
      <Routes>
        <Route path="/" element={<PortfolioSessionForm />} />
        <Route path="/formulario" element={<PortfolioSessionForm />} />
        <Route path="/status/:token" element={<ContractSign />} />
        <Route path="/privacidade" element={<PrivacyPage />} />
        <Route path="/termos" element={<TermsPage />} />
        <Route path="/cookies" element={<CookiesPage />} />
        <Route path="/preferencias-de-cookies" element={<CookiePreferencesPage />} />
        <Route path="*" element={<Navigate to="/formulario" replace />} />
      </Routes>
    );
  }

  if (isContractFormHost()) {
    return (
      <Routes>
        <Route path="/privacidade" element={<PrivacyPage />} />
        <Route path="/termos" element={<TermsPage />} />
        <Route path="/cookies" element={<CookiesPage />} />
        <Route path="/preferencias-de-cookies" element={<CookiePreferencesPage />} />
        <Route path="/" element={<ContractForm standalone />} />
        <Route path="/sucesso" element={<ContractForm standalone />} />
        <Route path="/formulario" element={<ContractForm standalone />} />
        <Route path="/formulario/sucesso" element={<ContractForm standalone />} />
        <Route path="/formulario-portfolio" element={<PortfolioSessionForm />} />
        <Route path="/ensaio-portfolio" element={<PortfolioSessionForm />} />
        <Route path="/contrato/formulario/:token" element={<ContractForm />} />
        <Route path="/contrato/formulario/:token/sucesso" element={<ContractForm />} />
        <Route path="/formulario/:token" element={<ContractForm standalone />} />
        <Route path="/formulario/:token/sucesso" element={<ContractForm standalone />} />
        <Route path="/:token" element={<ContractForm standalone />} />
        <Route path="/:token/sucesso" element={<ContractForm standalone />} />
        <Route path="*" element={<ContractForm standalone />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Index />} />
      <Route path="/projetos" element={<ProjectsPage />} />
      <Route path="/portfolio" element={<ProjectsPage />} />
      <Route path="/ensaios" element={<ServicesPage mode="ensaios" />} />
      <Route path="/servicos" element={<ServicesPage />} />
      <Route path="/categorias" element={<CategoriasPage />} />
      <Route path="/infos" element={<About />} />
      <Route path="/contato" element={<Contact />} />
      <Route path="/privacidade" element={<PrivacyPage />} />
      <Route path="/termos" element={<TermsPage />} />
      <Route path="/cookies" element={<CookiesPage />} />
      <Route path="/preferencias-de-cookies" element={<CookiePreferencesPage />} />
      <Route path="/contato/formulario" element={<Formulario />} />
      <Route path="/formulario/sucesso" element={<ContractForm standalone />} />
      <Route path="/formulario/:token" element={<ContractForm standalone />} />
      <Route path="/formulario/:token/sucesso" element={<ContractForm standalone />} />
      <Route path="/formulario" element={<ContractForm standalone />} />
      <Route path="/formulario-portfolio" element={<PortfolioSessionForm />} />
      <Route path="/ensaio-portfolio" element={<PortfolioSessionForm />} />
      <Route path="/bastidores" element={<BastidoresPage />} />
      <Route path="/project/:slug" element={<Project />} />
      <Route path="/cliente/:token" element={<ClientPortal />} />
      <Route path="/galeria" element={<GalleryAccess />} />
      <Route path="/galeria/login" element={<GalleryAccess />} />
      <Route path="/galeria/:token" element={<GalleryMainDomainEntry />} />
      <Route path="/galeria/escolha/:token" element={<GalleryMainDomainEntry mode="selection" />} />
      <Route path="/galeria/entrega/:token" element={<GalleryMainDomainEntry mode="final" />} />
      <Route path="/contrato/formulario/:token" element={<ContractForm />} />
      <Route path="/contrato/formulario/:token/sucesso" element={<ContractForm />} />
      <Route path="/contrato/:token" element={<ContractMainDomainEntry />} />
      
      {/* Admin Routes */}
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/admin" element={<AdminLayout><AdminOverview /></AdminLayout>} />
        <Route path="/admin/projects" element={<AdminLayout><AdminProjectsList /></AdminLayout>} />
        <Route path="/admin/categories" element={<AdminLayout><CategoryManager /></AdminLayout>} />
        <Route path="/admin/gallery" element={<AdminLayout><AdminGallery /></AdminLayout>} />
        <Route path="/admin/hero" element={<AdminLayout><HeroConfigurator /></AdminLayout>} />
        <Route path="/admin/backstage" element={<AdminLayout><BackstageManager /></AdminLayout>} />
        <Route path="/admin/infos" element={<AdminLayout><InfoManager /></AdminLayout>} />
        <Route path="/admin/contact" element={<AdminLayout><ContactManager /></AdminLayout>} />
        <Route path="/admin/settings" element={<AdminLayout><SettingsManager /></AdminLayout>} />
        <Route path="/admin/settings/google-calendar" element={<AdminLayout><GoogleCalendarSettingsManager /></AdminLayout>} />
        <Route path="/admin/leads" element={<AdminLayout><LeadsManager /></AdminLayout>} />
        <Route path="/admin/quotes" element={<AdminLayout><QuotesManager /></AdminLayout>} />
        <Route path="/admin/contracts" element={<AdminLayout><ContractsManager /></AdminLayout>} />
        <Route path="/admin/contracts/:id" element={<AdminLayout><ContractsManager /></AdminLayout>} />
        <Route path="/admin/contract-templates" element={<AdminLayout><ContractTemplatesManager /></AdminLayout>} />
        <Route path="/admin/portfolio-sessions" element={<AdminLayout><PortfolioSessionAdmin /></AdminLayout>} />
        <Route path="/admin/portfolio" element={<AdminLayout><PortfolioSessionAdmin /></AdminLayout>} />
        <Route path="/admin/documents" element={<AdminLayout><DocumentsManager /></AdminLayout>} />
        <Route path="/admin/payments" element={<AdminLayout><PaymentsManager /></AdminLayout>} />
        <Route path="/admin/client-galleries" element={<AdminLayout><ClientGalleriesManager /></AdminLayout>} />
        <Route path="/admin/galleries" element={<AdminLayout><ClientGalleriesManager /></AdminLayout>} />
        <Route path="/admin/clients" element={<AdminLayout><ClientsManager /></AdminLayout>} />
        <Route path="/admin/agenda" element={<AdminLayout><AgendaManager /></AdminLayout>} />
        <Route path="/admin/automation" element={<AdminLayout><AutomationManager /></AdminLayout>} />
        <Route path="/admin/commercial" element={<AdminLayout><CommercialSettingsManager /></AdminLayout>} />
        <Route path="/admin/users" element={<AdminLayout><UsersManager /></AdminLayout>} />
        <Route path="/admin/projects/new" element={<AdminLayout><AdminProjectForm /></AdminLayout>} />
        <Route path="/admin/projects/:id/edit" element={<AdminLayout><AdminProjectForm /></AdminLayout>} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter
        future={{
          v7_startTransition: true,
          v7_relativeSplatPath: true,
        }}
      >
        <ScrollToTop />
        <SeoManager />
        <ChatGPTButton />
        <AppRoutes />
        <CookieConsentBanner />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
