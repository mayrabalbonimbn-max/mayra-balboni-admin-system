import { FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2 } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatCpf, formatPhone, formatRg } from "@/lib/masks";

const PORTFOLIO_INCLUDED_PHOTOS = 5;
const PORTFOLIO_EXTRA_PHOTO_PRICE_CENTS = 3000;
const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type FormState = {
  fullName: string;
  cpf: string;
  rg: string;
  birthDate: string;
  nationality: string;
  maritalStatus: string;
  profession: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  whatsapp: string;
  email: string;
  instagram: string;
  serviceType: string;
  availability: string;
  desiredTime: string;
  location: string;
  observations: string;
  witnessName: string;
  witnessCpf: string;
  witnessEmail: string;
  witnessWhatsapp: string;
};

const initialState: FormState = {
  fullName: "",
  cpf: "",
  rg: "",
  birthDate: "",
  nationality: "",
  maritalStatus: "",
  profession: "",
  zipCode: "",
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  whatsapp: "",
  email: "",
  instagram: "",
  serviceType: "",
  availability: "",
  desiredTime: "",
  location: "",
  observations: "",
  witnessName: "",
  witnessCpf: "",
  witnessEmail: "",
  witnessWhatsapp: "",
};

const portfolioConsentItems = [
  { key: "truthfulData", label: "Confirmo que os dados informados são verdadeiros." },
  { key: "privacyAccepted", label: "Aceito a Política de Privacidade." },
  { key: "dataTreatmentAccepted", label: "Autorizo o tratamento dos meus dados para elaboração e execução do contrato." },
  { key: "portfolioSessionAware", label: "Estou ciente de que este é um Ensaio de Portfólio." },
  { key: "noCacheAware", label: "Estou ciente de que não há cachê ou remuneração financeira." },
  { key: "includedPhotosAware", label: "Estou ciente de que receberei a quantidade de fotos editadas prevista no contrato." },
  { key: "extrasAware", label: "Estou ciente de que fotos extras são opcionais e cobradas à parte." },
  { key: "imageUseAuthorization", label: "Autorizo o uso de imagem conforme as condições do contrato." },
  { key: "privateGalleryAware", label: "Estou ciente de que a seleção será feita por galeria privada." },
  { key: "noPreviewDownloadAware", label: "Estou ciente de que previews/provas da galeria não podem ser baixados, editados, printados ou publicados sem autorização." },
  { key: "contractReviewAware", label: "Estou ciente de que o contrato será revisado pela Mayra antes da assinatura." },
  { key: "portfolioSessionTermsAccepted", label: "Aceito as condições do Ensaio de Portfólio." },
] as const;

type PortfolioConsentKey = (typeof portfolioConsentItems)[number]["key"];

const initialPortfolioConsents = portfolioConsentItems.reduce((acc, item) => {
  acc[item.key] = false;
  return acc;
}, {} as Record<PortfolioConsentKey, boolean>);

const requiredFormFields: Array<keyof FormState> = [
  "fullName",
  "cpf",
  "rg",
  "birthDate",
  "nationality",
  "maritalStatus",
  "profession",
  "whatsapp",
  "email",
  "instagram",
  "zipCode",
  "street",
  "number",
  "neighborhood",
  "city",
  "state",
  "serviceType",
  "availability",
  "desiredTime",
  "location",
  "witnessName",
  "witnessCpf",
  "witnessEmail",
  "witnessWhatsapp",
];

const sectionClass = "rounded-lg border border-white/10 bg-white/[0.035] p-5 shadow-[0_18px_70px_rgba(0,0,0,.28)]";
const fieldClass = "h-11 rounded-2xl border-white/10 bg-black/30 text-white placeholder:text-white/30 focus-visible:ring-[#f4c7d7]/35 focus-visible:ring-offset-[#050505]";
const textareaClass = "rounded-2xl border-white/10 bg-black/30 text-white placeholder:text-white/30 focus-visible:ring-[#f4c7d7]/35 focus-visible:ring-offset-[#050505]";
const requiredMark = <span className="text-[#f4c7d7]">*</span>;

const PortfolioSessionForm = () => {
  const [form, setForm] = useState<FormState>(initialState);
  const [consents, setConsents] = useState<Record<PortfolioConsentKey, boolean>>(initialPortfolioConsents);
  const [missingFields, setMissingFields] = useState<Set<string>>(new Set());
  const [showConsentErrors, setShowConsentErrors] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    document.title = "Ensaio de Portfólio | Mayra Balboni";
    if (window.location.hostname === "portfolio.mayrabalboni.com.br") {
      let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement("meta");
        meta.name = "robots";
        document.head.appendChild(meta);
      }
      meta.content = "noindex,nofollow,noarchive";
    }
  }, []);

  const allConsentsChecked = useMemo(() => Object.values(consents).every(Boolean), [consents]);

  const setField = (field: keyof FormState, value: string) => {
    const maskedValue =
      field === "cpf" || field === "witnessCpf"
        ? formatCpf(value)
        : field === "rg"
          ? formatRg(value)
          : field === "whatsapp" || field === "witnessWhatsapp"
            ? formatPhone(value)
            : value;
    setForm((current) => ({ ...current, [field]: maskedValue }));
    if (value.trim()) {
      setMissingFields((current) => {
        if (!current.has(field)) return current;
        const next = new Set(current);
        next.delete(field);
        return next;
      });
    }
  };

  const fieldClassFor = (field: keyof FormState) =>
    `${fieldClass} ${missingFields.has(field) ? "border-[#f4c7d7] bg-[#f4c7d7]/10 ring-2 ring-[#f4c7d7]/45" : ""}`;

  const toggleConsent = (key: PortfolioConsentKey, checked: boolean) => {
    setConsents((current) => ({ ...current, [key]: checked }));
    if (checked) setShowConsentErrors(false);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextMissing = new Set(requiredFormFields.filter((field) => !form[field].trim()));
    setMissingFields(nextMissing);
    if (!allConsentsChecked) {
      setShowConsentErrors(true);
    }
    if (nextMissing.size || !allConsentsChecked) {
      toast.error("Preencha os campos obrigatórios marcados com *.");
      return;
    }
    setLoading(true);
    try {
      await api.post("/contracts/portfolio-session", {
        personalData: {
          fullName: form.fullName,
          cpf: form.cpf,
          rg: form.rg,
          birthDate: form.birthDate,
          nationality: form.nationality,
          maritalStatus: form.maritalStatus,
          profession: form.profession,
        },
        addressData: {
          zipCode: form.zipCode,
          street: form.street,
          number: form.number,
          complement: form.complement,
          neighborhood: form.neighborhood,
          city: form.city,
          state: form.state,
        },
        contactData: {
          whatsapp: form.whatsapp,
          email: form.email,
          instagram: form.instagram,
        },
        serviceData: {
          serviceType: form.serviceType,
          availability: form.availability,
          desiredTime: form.desiredTime,
          location: form.location,
          observations: form.observations,
        },
        witnessData: {
          fullName: form.witnessName,
          cpf: form.witnessCpf,
          email: form.witnessEmail,
          whatsapp: form.witnessWhatsapp,
        },
        consents,
      });
      setSent(true);
      toast.success("Solicitação enviada para revisão.");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível enviar o formulário.");
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <main className="min-h-dvh bg-[#050505] px-5 py-10 text-white">
        <section className="mx-auto flex min-h-[70dvh] max-w-2xl flex-col items-center justify-center text-center">
          <CheckCircle2 className="mb-6 h-12 w-12 text-[#f4c7d7]" />
          <p className="text-xs font-black uppercase tracking-[0.22em] text-[#f4c7d7]">Mayra Balboni</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight md:text-5xl">Solicitação recebida</h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-white/55">
            Dados recebidos. A Mayra irá revisar as informações e preparar o contrato de Ensaio de Portfólio.
          </p>
          <Button asChild className="mt-8 rounded-full bg-white px-8 text-black hover:bg-white/90">
            <a href="https://www.mayrabalboni.com.br/">Voltar ao site</a>
          </Button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-[#050505] px-4 py-8 text-white md:px-8">
      <form onSubmit={handleSubmit} className="mx-auto max-w-5xl" noValidate>
        <header className="mb-8">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-[#f4c7d7]">Mayra Balboni</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight md:text-5xl">Ensaio de Portfólio</h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-white/55">
            Uma experiência fotográfica colaborativa com autorização de uso de imagem, fotos inclusas e opção de fotos extras.
          </p>
          <Button asChild className="mt-6 rounded-full bg-white px-8 text-black hover:bg-white/90">
            <a href="#portfolio-session-form">Preencher formulário</a>
          </Button>
        </header>

        <div id="portfolio-session-form" className="space-y-5 scroll-mt-8">
          <section className={sectionClass}>
            <h2 className="text-base font-black">Dados pessoais</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input className={fieldClassFor("fullName")} placeholder="Nome completo *" value={form.fullName} onChange={(e) => setField("fullName", e.target.value)} />
              <Input className={fieldClassFor("cpf")} inputMode="numeric" maxLength={14} placeholder="CPF *" value={form.cpf} onChange={(e) => setField("cpf", e.target.value)} />
              <Input className={fieldClassFor("rg")} inputMode="text" maxLength={12} placeholder="RG *" value={form.rg} onChange={(e) => setField("rg", e.target.value)} />
              <label className="space-y-1">
                <span className="block text-xs font-bold text-white/55">Data de nascimento {requiredMark}</span>
                <Input className={fieldClassFor("birthDate")} type="date" aria-label="Data de nascimento *" value={form.birthDate} onChange={(e) => setField("birthDate", e.target.value)} />
              </label>
              <Input className={fieldClassFor("nationality")} placeholder="Nacionalidade *" value={form.nationality} onChange={(e) => setField("nationality", e.target.value)} />
              <Input className={fieldClassFor("maritalStatus")} placeholder="Estado civil *" value={form.maritalStatus} onChange={(e) => setField("maritalStatus", e.target.value)} />
              <Input className={fieldClassFor("profession")} placeholder="Profissão *" value={form.profession} onChange={(e) => setField("profession", e.target.value)} />
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className="text-base font-black">Contato</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input className={fieldClassFor("whatsapp")} inputMode="numeric" maxLength={15} placeholder="WhatsApp *" value={form.whatsapp} onChange={(e) => setField("whatsapp", e.target.value)} />
              <Input className={fieldClassFor("email")} type="email" placeholder="E-mail *" value={form.email} onChange={(e) => setField("email", e.target.value)} />
              <Input className={fieldClassFor("instagram")} placeholder="Instagram *" value={form.instagram} onChange={(e) => setField("instagram", e.target.value)} />
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className="text-base font-black">Endereço</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input className={fieldClassFor("zipCode")} placeholder="CEP *" value={form.zipCode} onChange={(e) => setField("zipCode", e.target.value)} />
              <Input className={fieldClassFor("street")} placeholder="Rua *" value={form.street} onChange={(e) => setField("street", e.target.value)} />
              <Input className={fieldClassFor("number")} placeholder="Número *" value={form.number} onChange={(e) => setField("number", e.target.value)} />
              <Input className={fieldClass} placeholder="Complemento" value={form.complement} onChange={(e) => setField("complement", e.target.value)} />
              <Input className={fieldClassFor("neighborhood")} placeholder="Bairro *" value={form.neighborhood} onChange={(e) => setField("neighborhood", e.target.value)} />
              <Input className={fieldClassFor("city")} placeholder="Cidade *" value={form.city} onChange={(e) => setField("city", e.target.value)} />
              <Input className={fieldClassFor("state")} placeholder="Estado *" maxLength={2} value={form.state} onChange={(e) => setField("state", e.target.value.toUpperCase())} />
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className="text-base font-black">Ensaio</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input className={fieldClassFor("serviceType")} placeholder="Tipo de ensaio *" value={form.serviceType} onChange={(e) => setField("serviceType", e.target.value)} />
              <Input className={fieldClassFor("availability")} placeholder="Disponibilidade de datas *" value={form.availability} onChange={(e) => setField("availability", e.target.value)} />
              <Input className={fieldClassFor("desiredTime")} placeholder="Horário desejado *" value={form.desiredTime} onChange={(e) => setField("desiredTime", e.target.value)} />
              <Input className={fieldClassFor("location")} placeholder="Local combinado *" value={form.location} onChange={(e) => setField("location", e.target.value)} />
            </div>
            <div className="mt-4 rounded-2xl border border-[#f4c7d7]/20 bg-[#f4c7d7]/10 p-4">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#f4c7d7]">Condições do ensaio</p>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-white/70">
                <li>{PORTFOLIO_INCLUDED_PHOTOS} fotos editadas inclusas</li>
                <li>Fotos extras opcionais: {money(PORTFOLIO_EXTRA_PHOTO_PRICE_CENTS)} por foto</li>
                <li>A seleção será feita em galeria privada</li>
                <li>Previews/provas não são liberados para download/publicação</li>
              </ul>
            </div>
            <Textarea className={`mt-3 ${textareaClass}`} placeholder="Observações sobre o ensaio" value={form.observations} onChange={(e) => setField("observations", e.target.value)} />
          </section>

          <section className={sectionClass}>
            <h2 className="text-base font-black">Testemunha da modelo</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input className={fieldClassFor("witnessName")} placeholder="Nome completo da testemunha *" value={form.witnessName} onChange={(e) => setField("witnessName", e.target.value)} />
              <Input className={fieldClassFor("witnessCpf")} inputMode="numeric" maxLength={14} placeholder="CPF da testemunha *" value={form.witnessCpf} onChange={(e) => setField("witnessCpf", e.target.value)} />
              <Input className={fieldClassFor("witnessEmail")} type="email" placeholder="E-mail da testemunha *" value={form.witnessEmail} onChange={(e) => setField("witnessEmail", e.target.value)} />
              <Input className={fieldClassFor("witnessWhatsapp")} inputMode="numeric" maxLength={15} placeholder="WhatsApp da testemunha *" value={form.witnessWhatsapp} onChange={(e) => setField("witnessWhatsapp", e.target.value)} />
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className="text-base font-black">Aceites obrigatórios</h2>
            <div className="mt-4 space-y-3">
              {portfolioConsentItems.map(({ key, label }) => (
                <label key={key} className={`flex gap-3 rounded-2xl border bg-black/25 p-3 text-sm leading-6 text-white/72 ${showConsentErrors && !consents[key] ? "border-[#f4c7d7] ring-2 ring-[#f4c7d7]/35" : "border-white/10"}`}>
                  <Checkbox
                    className="mt-1 border-white/30 data-[state=checked]:border-[#f4c7d7] data-[state=checked]:bg-[#f4c7d7] data-[state=checked]:text-black"
                    checked={consents[key]}
                    onCheckedChange={(checked) => toggleConsent(key, Boolean(checked))}
                  />
                  <span>{label} {requiredMark}</span>
                </label>
              ))}
            </div>
          </section>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-6 text-white/45">
            Ao enviar, os dados serão encaminhados para revisão. Pagamento, galeria e agenda não são confirmados automaticamente.
          </p>
          <Button type="submit" disabled={loading} className="min-h-12 rounded-full bg-[#f4c7d7] px-8 text-[#170d11] hover:bg-[#ffd9e6]">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Enviar para revisão
          </Button>
        </div>
      </form>
    </main>
  );
};

export default PortfolioSessionForm;
