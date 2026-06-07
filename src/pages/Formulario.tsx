import { FormEvent, KeyboardEvent, ReactNode, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, MousePointer2, Smartphone, X } from "lucide-react";
import api from "@/lib/api";
import LegalLinks from "@/components/LegalLinks";
import { formatPhone } from "@/lib/masks";

const MAYRA_WHATSAPP = "5511998172513";

const initialForm = {
  nome: "",
  email: "",
  whatsapp: "",
  tipoEnsaio: "",
  comoQuerSeEnxergar: "",
  expectativa: "",
  insegurancas: "",
  quantidadeFotos: "",
  fezEnsaioAntes: "",
  referencias: "",
  quando: "",
  investimento: "",
  objetivo: "",
  estilo: "",
  local: "",
  companhia: "",
  observacoes: "",
  consentimento: false,
  aceitePrivacidade: false,
  autorizacaoContato: false,
  tratamentoOrcamento: false,
};

type FormState = typeof initialForm;
type FieldKey = keyof FormState;
type WhatsappMessageMeta = {
  leadId?: number | null;
  submittedAt?: string | null;
  adminLink?: string | null;
  suggestedPackage?: string | null;
  estimatedBudget?: string | null;
};
type Step = {
  key: FieldKey;
  label: string;
  type: "text" | "email" | "tel" | "textarea" | "choice" | "checkbox";
  options?: string[];
  required?: boolean;
  placeholder?: string;
  help?: string;
  section: string;
};

const steps: Step[] = [
  { key: "nome", label: "Qual seu nome?", type: "text", required: true, placeholder: "Nome e sobrenome", section: "Dados pessoais" },
  { key: "email", label: "Qual seu melhor e-mail?", type: "email", required: true, placeholder: "E-mail para retorno", section: "Dados pessoais" },
  { key: "whatsapp", label: "Qual seu WhatsApp?", type: "tel", required: true, placeholder: "DDD + número", section: "Dados pessoais" },
  { key: "tipoEnsaio", label: "Qual tipo de ensaio você procura?", type: "choice", required: true, section: "Sobre o ensaio", options: ["Editorial", "Retrato", "Branding / Marca pessoal", "Externo / Street", "Estúdio", "Outro"] },
  { key: "comoQuerSeEnxergar", label: "Como você quer se enxergar nesse ensaio?", type: "textarea", required: true, placeholder: "Conte com suas palavras", section: "Sobre o ensaio" },
  { key: "expectativa", label: "Qual a sua expectativa para esta sessão?", type: "textarea", required: true, placeholder: "Pode ser uma frase curta", section: "Sobre o ensaio" },
  { key: "insegurancas", label: "Existe alguma insegurança ou ponto que você gostaria que eu cuidasse com mais atenção?", type: "textarea", required: true, placeholder: "Conte apenas o que se sentir confortável", section: "Sobre o ensaio" },
  { key: "quantidadeFotos", label: "Quantas fotos você imagina receber?", type: "choice", required: true, section: "Sobre o ensaio", options: ["15 fotos", "20 fotos", "25 fotos", "30 fotos", "40 fotos", "50+ fotos", "Ainda não sei"] },
  { key: "fezEnsaioAntes", label: "Você já fez ensaio antes?", type: "choice", required: true, section: "Detalhes finais", options: ["Sim", "Não"] },
  { key: "referencias", label: "Você tem referências?", type: "textarea", required: true, placeholder: "Links, perfis ou uma descrição", help: "Pode ser Pinterest, Instagram, editorial, mood, estilo ou uma descrição.", section: "Detalhes finais" },
  { key: "quando", label: "Quando você gostaria de fazer o ensaio?", type: "text", required: true, placeholder: "Mês, período ou data aproximada", section: "Detalhes finais" },
  { key: "investimento", label: "Como você prefere alinhar o escopo do ensaio?", type: "choice", required: true, section: "Detalhes finais", options: ["Prefiro conversar antes de definir", "Quero algo mais enxuto", "Quero uma experiência completa", "Tenho uma ideia e explico no WhatsApp", "Ainda não sei"] },
  { key: "objetivo", label: "Qual o objetivo principal do ensaio?", type: "choice", required: true, section: "Detalhes finais", options: ["Uso pessoal", "Portfólio", "Marca pessoal", "Redes sociais", "Campanha / marca", "Presente", "Outro"] },
  { key: "estilo", label: "Qual estilo mais combina com o que você quer?", type: "choice", required: true, section: "Detalhes finais", options: ["Naturais e leves", "Editorial e impactante", "Elegante e sofisticado", "Sensual sutil", "Urbano / street", "Criativo / conceitual", "Ainda não sei"] },
  { key: "local", label: "Onde você imagina esse ensaio?", type: "choice", required: true, section: "Detalhes finais", options: ["Estúdio", "Externo", "Ainda não sei", "Quero sugestão da Mayra"] },
  { key: "companhia", label: "Você vai sozinha ou acompanhada?", type: "choice", required: true, section: "Detalhes finais", options: ["Sozinha", "Com parceiro(a)", "Com amiga/amigo", "Com equipe/marca", "Outro"] },
  { key: "observacoes", label: "Quer me contar algo antes de conversarmos?", type: "textarea", required: false, placeholder: "Qualquer detalhe importante", section: "Final" },
  { key: "consentimento", label: "Consentimento", type: "checkbox", required: true, section: "Final" },
];

const cleanWhatsappValue = (value: unknown) => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || ["undefined", "null", "[object Object]"].includes(trimmed)) return "";
  return trimmed;
};

const yesNo = (value: boolean) => (value ? "Sim" : "Não");

const formatSubmittedAt = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const buildSection = (title: string, rows: Array<[string, unknown]>) => {
  const lines = rows
    .map(([label, value]) => [label, cleanWhatsappValue(value)] as const)
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`);

  return lines.length ? [title, ...lines].join("\n") : "";
};

const buildWhatsappMessage = (form: FormState, meta: WhatsappMessageMeta = {}) => {
  const adminLink = cleanWhatsappValue(meta.adminLink) || `https://admin.mayrabalboni.com.br/admin/leads${meta.leadId ? `?leadId=${meta.leadId}` : ""}`;
  const sections = [
    [
      "Nova consulta recebida pelo site",
      "",
      `Código/Lead: ${meta.leadId ? `#${meta.leadId}` : "gerado no admin"}`,
      formatSubmittedAt(meta.submittedAt) ? `Data/hora do envio: ${formatSubmittedAt(meta.submittedAt)}` : "",
      `Link para abrir no admin: ${adminLink}`,
    ].filter(Boolean).join("\n"),
    buildSection("Cliente", [
      ["Nome", form.nome],
      ["E-mail", form.email],
      ["WhatsApp", form.whatsapp],
    ]),
    buildSection("Ensaio", [
      ["Tipo", form.tipoEnsaio],
      ["Objetivo", form.objetivo],
      ["Como quer se enxergar", form.comoQuerSeEnxergar],
      ["Expectativa", form.expectativa],
      ["Inseguranças/cuidados", form.insegurancas],
      ["Local desejado", form.local],
      ["Data desejada/disponibilidade", form.quando],
      ["Já fez ensaio antes", form.fezEnsaioAntes],
      ["Estilo", form.estilo],
      ["Vai sozinha/acompanhada", form.companhia],
      ["Referências/ideias", form.referencias],
    ]),
    buildSection("Preferências", [
      ["Pacote sugerido", meta.suggestedPackage],
      ["Orçamento estimado", meta.estimatedBudget],
      ["Escopo/investimento", form.investimento],
      ["Fotos desejadas", form.quantidadeFotos],
    ]),
    buildSection("Observações", [["Mensagem", form.observacoes]]),
    buildSection("Aceites", [
      ["Privacidade", yesNo(form.aceitePrivacidade)],
      ["Contato", yesNo(form.autorizacaoContato)],
      ["Tratamento para orçamento/atendimento", yesNo(form.tratamentoOrcamento)],
    ]),
    ["Dados completos também salvos no painel administrativo.", "", "Abrir no admin:", adminLink].join("\n"),
  ].filter(Boolean);

  return sections.join("\n\n");
};

const splitWhatsappMessage = (message: string, maxLength = 3500) => {
  if (message.length <= maxLength) return [message];
  const parts = message.split(/(\n{2,}|\n)/);
  const chunks: string[] = [];
  let current = "";

  for (const part of parts) {
    const next = `${current}${part}`;
    if (next.length <= maxLength) {
      current = next;
      continue;
    }
    if (current.trim()) chunks.push(current.trim());
    current = part.trimStart();
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.map((chunk, index) => `Parte ${index + 1}/${chunks.length}\n\n${chunk}`);
};

const getWhatsappMessage = (form: FormState, meta?: WhatsappMessageMeta) => splitWhatsappMessage(buildWhatsappMessage(form, meta)).join("\n\n");

const getWhatsappUrl = (form: FormState, meta?: WhatsappMessageMeta) => `https://wa.me/${MAYRA_WHATSAPP}?text=${encodeURIComponent(getWhatsappMessage(form, meta))}`;

const Formulario = () => {
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(initialForm);
  const [stepIndex, setStepIndex] = useState(0);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [whatsappLeadId, setWhatsappLeadId] = useState<number | null>(null);
  const [whatsappSubmittedAt, setWhatsappSubmittedAt] = useState<string | null>(null);
  const [whatsappAdminLink, setWhatsappAdminLink] = useState<string | null>(null);
  const [whatsappSuggestedPackage, setWhatsappSuggestedPackage] = useState<string | null>(null);
  const [whatsappEstimatedBudget, setWhatsappEstimatedBudget] = useState<string | null>(null);
  const current = steps[stepIndex];
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const progress = useMemo(() => Math.round(((stepIndex + 1) / steps.length) * 100), [stepIndex]);
  const currentValue = form[current.key];
  const hasRequiredConsents = form.aceitePrivacidade && form.autorizacaoContato && form.tratamentoOrcamento;
  const isCurrentValid = useMemo(() => {
    if (!current.required) return true;
    if (current.type === "checkbox") return hasRequiredConsents;
    return typeof currentValue === "string" && currentValue.trim().length > 0;
  }, [current.required, current.type, currentValue, hasRequiredConsents]);

  const update = (key: FieldKey, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: key === "whatsapp" && typeof value === "string" ? formatPhone(value) : value }));
    setError("");
  };

  const updateConsent = (key: "aceitePrivacidade" | "autorizacaoContato" | "tratamentoOrcamento", value: boolean) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      return {
        ...next,
        consentimento: next.aceitePrivacidade && next.autorizacaoContato && next.tratamentoOrcamento,
      };
    });
    setError("");
  };

  const goBack = () => {
    setError("");
    setStepIndex((index) => Math.max(0, index - 1));
  };

  const goNext = () => {
    if (!isCurrentValid) {
      setError(current.type === "checkbox" ? "Confirme o consentimento para continuar." : "Responda esta etapa para avançar.");
      return;
    }
    setError("");
    setStepIndex((index) => Math.min(steps.length - 1, index + 1));
  };

  const submit = async () => {
    if (!isCurrentValid) {
      setError("Confirme o consentimento para enviar.");
      return;
    }

    setIsSubmitting(true);
    setError("");
    try {
      const res = await api.post("/leads/formulario", {
        inquiry: { ...form, consentimento: hasRequiredConsents },
      });
      const leadId = Number(res.data?.lead?.id);
      const safeLeadId = Number.isFinite(leadId) ? leadId : null;
      const submittedAt = typeof res.data?.lead?.submittedAt === "string" ? res.data.lead.submittedAt : null;
      const adminLink = typeof res.data?.lead?.adminLink === "string" ? res.data.lead.adminLink : null;
      const suggestedPackage = typeof res.data?.recommendation?.packageName === "string" ? res.data.recommendation.packageName : null;
      const estimatedBudget = typeof res.data?.recommendation?.estimatedBudget === "string" ? res.data.recommendation.estimatedBudget : null;
      setWhatsappLeadId(safeLeadId);
      setWhatsappSubmittedAt(submittedAt);
      setWhatsappAdminLink(adminLink);
      setWhatsappSuggestedPackage(suggestedPackage);
      setWhatsappEstimatedBudget(estimatedBudget);
      setSent(true);
      window.setTimeout(() => {
        window.location.assign(getWhatsappUrl(form, { leadId: safeLeadId, submittedAt, adminLink, suggestedPackage, estimatedBudget }));
      }, 900);
    } catch (err: any) {
      setError(err?.response?.data?.message || "Não foi possível enviar a consulta agora.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleContinue = () => {
    if (stepIndex === steps.length - 1) {
      void submit();
      return;
    }
    goNext();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (current.type === "textarea") {
      event.preventDefault();
    }
    handleContinue();
  };

  if (sent) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 text-center text-white">
        <div className="max-w-xl">
          <CheckCircle2 className="mx-auto text-[#f4c7d7]" size={46} />
          <p className="mt-7 text-[10px] font-black uppercase tracking-[0.32em] text-white/35">Consulta recebida</p>
          <h1 className="mt-4 text-5xl font-black uppercase italic tracking-tight">Obrigada</h1>
          <p className="mt-5 text-sm leading-7 text-white/48">
            Suas respostas foram salvas para a Mayra analisar internamente. Você será encaminhada para o WhatsApp.
          </p>
          <a
            href={getWhatsappUrl(form, {
              leadId: whatsappLeadId,
              submittedAt: whatsappSubmittedAt,
              adminLink: whatsappAdminLink,
              suggestedPackage: whatsappSuggestedPackage,
              estimatedBudget: whatsappEstimatedBudget,
            })}
            className="mt-8 inline-flex h-12 items-center rounded-full bg-white px-6 text-[10px] font-black uppercase tracking-[0.2em] text-black"
          >
            Ir para o WhatsApp
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-[#050505] text-white" onKeyDown={handleKeyDown}>
      <div className="fixed inset-x-0 top-[var(--safe-area-top)] z-20 h-1 bg-white/8">
        <div className="h-full bg-white transition-all duration-500" style={{ width: `${progress}%` }} />
      </div>

      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-[#050505] via-[#050505]/92 to-transparent px-5 pb-5 pt-[calc(var(--safe-area-top)+1.25rem)] md:p-8">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.32em] text-white/32">{current.section}</p>
          <p className="mt-1 text-[10px] font-black uppercase tracking-[0.24em] text-white/22">
            {String(stepIndex + 1).padStart(2, "0")} / {steps.length}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/contato")}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.035] text-white/45 transition hover:bg-white/10 hover:text-white"
          aria-label="Fechar formulário"
        >
          <X size={20} />
        </button>
      </header>

      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          handleContinue();
        }}
        autoComplete="off"
        className="relative mx-auto flex min-h-dvh max-w-5xl flex-col justify-center px-5 pb-[calc(16rem+var(--safe-area-bottom))] pt-[calc(7rem+var(--safe-area-top))] sm:pb-[calc(14rem+var(--safe-area-bottom))] md:px-12 md:py-28"
      >
        <AnimatePresence mode="wait">
          <motion.section
            key={current.key}
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -18 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            <p className="mb-6 text-[10px] font-black uppercase tracking-[0.28em] text-[#f4c7d7]">Consulta de ensaio</p>
            <h1 className="max-w-4xl text-3xl font-black uppercase italic leading-[0.98] tracking-tight sm:text-4xl md:text-6xl lg:text-7xl">
              {current.label}
            </h1>
            {current.help ? <p className="mt-5 max-w-2xl text-sm leading-7 text-white/42">{current.help}</p> : null}

            <div className="mt-10 max-w-3xl">
              {current.type === "choice" ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {current.options?.map((option) => {
                    const selected = currentValue === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => update(current.key, option)}
                        className={`min-h-14 rounded-2xl border px-5 py-4 text-left text-[11px] font-black uppercase tracking-[0.16em] transition md:px-6 md:py-5 md:tracking-[0.22em] ${
                          selected ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.035] text-white/45 hover:border-white/28 hover:text-white"
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              ) : current.type === "textarea" ? (
                <textarea
                  ref={(node) => {
                    inputRef.current = node;
                  }}
                  autoFocus
                  value={String(currentValue)}
                  onChange={(event) => update(current.key, event.target.value)}
                  placeholder={current.placeholder}
                  autoComplete="off"
                  rows={3}
                  className="w-full resize-none border-0 border-b-2 border-white/12 bg-transparent px-0 py-5 text-[26px] font-bold text-white outline-none transition placeholder:text-white/18 focus:border-white md:text-4xl"
                />
              ) : current.type === "checkbox" ? (
                <div className="space-y-3">
                  <ConsentCheck
                    checked={form.aceitePrivacidade}
                    onChange={(value) => updateConsent("aceitePrivacidade", value)}
                  >
                    Li e aceito a{" "}
                    <Link to="/privacidade" className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
                      Política de Privacidade
                    </Link>
                    .
                  </ConsentCheck>
                  <ConsentCheck checked={form.autorizacaoContato} onChange={(value) => updateConsent("autorizacaoContato", value)}>
                    Autorizo contato por WhatsApp e/ou e-mail sobre esta consulta de ensaio.
                  </ConsentCheck>
                  <ConsentCheck checked={form.tratamentoOrcamento} onChange={(value) => updateConsent("tratamentoOrcamento", value)}>
                    Concordo que meus dados sejam usados para análise da proposta e preparação de um orçamento personalizado.
                  </ConsentCheck>
                </div>
              ) : (
                <input
                  ref={(node) => {
                    inputRef.current = node;
                  }}
                  autoFocus
                  type={current.type}
                  value={String(currentValue)}
                  onChange={(event) => update(current.key, event.target.value)}
                  placeholder={current.placeholder}
                  inputMode={current.type === "tel" ? "numeric" : undefined}
                  maxLength={current.type === "tel" ? 15 : undefined}
                  autoComplete="off"
                  className="w-full border-0 border-b-2 border-white/12 bg-transparent px-0 py-5 text-[26px] font-bold text-white outline-none transition placeholder:text-white/18 focus:border-white md:text-4xl"
                />
              )}
            </div>

            {error ? <p className="mt-6 text-sm font-bold text-[#f4c7d7]">{error}</p> : null}
          </motion.section>
        </AnimatePresence>
      </form>

      <footer className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-4 bg-gradient-to-t from-[#050505] via-[#050505]/94 to-transparent p-5 mobile-safe-bottom md:flex-row md:items-end md:justify-between md:p-8">
        <div className="hidden flex-wrap items-center gap-4 text-[10px] font-black uppercase tracking-[0.18em] text-white/26 sm:flex">
          <Smartphone size={14} />
          <span>responda para avançar</span>
          <span className="h-px w-6 bg-white/12" />
          <MousePointer2 size={14} />
          <span>enter para continuar</span>
        </div>

        <div className="grid grid-cols-[auto_1fr] items-center gap-3 md:flex md:justify-end">
          <button
            type="button"
            onClick={goBack}
            disabled={stepIndex === 0 || isSubmitting}
            className="inline-flex h-12 items-center justify-center gap-3 rounded-full border border-white/10 bg-white/[0.035] px-5 text-[10px] font-black uppercase tracking-[0.16em] text-white/42 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-0"
          >
            <ArrowLeft size={15} />
            Voltar
          </button>
          <button
            type="button"
            onClick={handleContinue}
            disabled={isSubmitting}
            className="inline-flex h-12 items-center justify-center rounded-full bg-white px-6 text-[10px] font-black uppercase tracking-[0.18em] text-black transition hover:bg-[#f4c7d7] disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="mr-3 animate-spin" size={16} /> : stepIndex === steps.length - 1 ? <Check className="mr-3" size={16} /> : null}
            {stepIndex === steps.length - 1 ? "Enviar" : "Continuar"}
            {stepIndex === steps.length - 1 ? null : <ArrowRight size={15} className="ml-3" />}
          </button>
        </div>

        <LegalLinks
          className="flex flex-wrap gap-3 md:absolute md:bottom-3 md:left-1/2 md:-translate-x-1/2"
          linkClassName="text-[8px] font-black uppercase tracking-[0.16em] text-white/18 transition hover:text-white/55"
        />
      </footer>
    </main>
  );
};

export default Formulario;

const ConsentCheck = ({ checked, onChange, children }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode }) => (
  <label className="flex cursor-pointer gap-4 rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-sm font-semibold leading-7 text-white/62">
    <input
      required
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      className="mt-1 h-5 w-5 accent-white"
    />
    <span>{children}</span>
  </label>
);
