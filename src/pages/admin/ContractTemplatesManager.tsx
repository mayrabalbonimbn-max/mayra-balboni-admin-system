import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Clipboard, Eye, FileText, Loader2, RefreshCw, RotateCcw, Save, ScrollText } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type TemplateType = "SERVICE_CONTRACT" | "SERVICE_CONTRACT_MINOR" | "PORTFOLIO_SESSION_CONTRACT";

type ContractTemplate = {
  id: number;
  type: TemplateType;
  name: string;
  content: string;
  version: number;
  isActive: boolean;
  updatedAt: string;
  updatedBy: number | null;
};

type Placeholder = {
  key: string;
  name: string;
  description: string;
};

type Validation = {
  unknownPlaceholders: string[];
  brokenPlaceholders: string[];
  isEmpty: boolean;
};

const templateOptions: Array<{ type: TemplateType; label: string; description: string }> = [
  {
    type: "SERVICE_CONTRACT",
    label: "Prestação de Serviços Fotográficos",
    description: "Contrato usado nos ensaios pagos e no fluxo do Formulário 2.",
  },
  {
    type: "SERVICE_CONTRACT_MINOR",
    label: "Prestação de Serviços — Menor de Idade",
    description: "Contrato usado quando o Formulário 2 informa menor fotografado e responsável legal.",
  },
  {
    type: "PORTFOLIO_SESSION_CONTRACT",
    label: "Ensaio de Portfólio",
    description: "Autorização de uso de imagem e condições do Ensaio de Portfólio.",
  },
];

const formatDate = (value?: string | null) => {
  if (!value) return "Nunca";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Nunca";
  return date.toLocaleString("pt-BR");
};

const emptyValidation: Validation = { unknownPlaceholders: [], brokenPlaceholders: [], isEmpty: false };

const ContractTemplatesManager = () => {
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [placeholders, setPlaceholders] = useState<Placeholder[]>([]);
  const [selectedType, setSelectedType] = useState<TemplateType>("SERVICE_CONTRACT");
  const [content, setContent] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [validation, setValidation] = useState<Validation>(emptyValidation);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.type === selectedType) ?? null,
    [templates, selectedType],
  );

  const groupedPlaceholders = useMemo(() => {
    const groups = new Map<string, Placeholder[]>();
    placeholders.forEach((placeholder) => {
      const group = placeholder.key.split(".")[0] || "geral";
      groups.set(group, [...(groups.get(group) ?? []), placeholder]);
    });
    return [...groups.entries()];
  }, [placeholders]);

  const selectedOption = templateOptions.find((option) => option.type === selectedType) ?? templateOptions[0];
  const hasWarnings = validation.unknownPlaceholders.length > 0 || validation.brokenPlaceholders.length > 0 || unresolved.length > 0;

  const load = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/admin/contract-templates");
      const nextTemplates = res.data.templates ?? [];
      setTemplates(nextTemplates);
      setPlaceholders(res.data.placeholders ?? []);
      const active = nextTemplates.find((template: ContractTemplate) => template.type === selectedType)
        ?? nextTemplates.find((template: ContractTemplate) => template.type === "SERVICE_CONTRACT")
        ?? nextTemplates[0];
      if (active) {
        setSelectedType(active.type);
        setContent(active.content);
      }
    } catch (error: any) {
      console.error("Error loading contract templates:", error);
      toast.error(error?.response?.data?.message || "Erro ao carregar modelos de contrato.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedTemplate) {
      setContent(selectedTemplate.content);
      setPreviewHtml("");
      setValidation(emptyValidation);
      setUnresolved([]);
    }
  }, [selectedTemplate]);

  const selectTemplate = (type: TemplateType) => {
    const template = templates.find((item) => item.type === type);
    setSelectedType(type);
    if (template) setContent(template.content);
  };

  const copyPlaceholder = async (key: string) => {
    const value = `{{${key}}}`;
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Placeholder copiado.");
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };

  const preview = async () => {
    setIsPreviewing(true);
    try {
      const res = await api.post(`/admin/contract-templates/${selectedType}/preview`, { content });
      setPreviewHtml(res.data.html ?? "");
      setValidation(res.data.validation ?? emptyValidation);
      setUnresolved(res.data.unresolvedPlaceholders ?? []);
      if ((res.data.unresolvedPlaceholders ?? []).length) toast.warning("Preview gerado com placeholders sem resolver.");
      else toast.success("Preview gerado com dados de exemplo.");
    } catch (error: any) {
      console.error("Error previewing contract template:", error);
      toast.error(error?.response?.data?.message || "Erro ao gerar preview.");
    } finally {
      setIsPreviewing(false);
    }
  };

  const save = async () => {
    setIsSaving(true);
    try {
      const res = await api.put(`/admin/contract-templates/${selectedType}`, { content });
      const template = res.data.template as ContractTemplate;
      setTemplates((current) => current.map((item) => (item.type === template.type ? template : item)));
      setContent(template.content);
      setValidation(res.data.validation ?? emptyValidation);
      if (res.data.validation?.unknownPlaceholders?.length) toast.warning(res.data.message || "Modelo salvo com avisos.");
      else toast.success("Modelo salvo.");
    } catch (error: any) {
      console.error("Error saving contract template:", error);
      setValidation(error?.response?.data?.validation ?? validation);
      toast.error(error?.response?.data?.message || "Erro ao salvar modelo.");
    } finally {
      setIsSaving(false);
    }
  };

  const resetDefault = async () => {
    if (!window.confirm("Restaurar o modelo padrão? Esta ação afeta apenas novos contratos gerados depois do salvamento.")) return;
    setIsResetting(true);
    try {
      const res = await api.post(`/admin/contract-templates/${selectedType}/reset-default`);
      const template = res.data.template as ContractTemplate;
      setTemplates((current) => current.map((item) => (item.type === template.type ? template : item)));
      setContent(template.content);
      setValidation(res.data.validation ?? emptyValidation);
      setPreviewHtml("");
      toast.success("Modelo padrão restaurado.");
    } catch (error: any) {
      console.error("Error resetting contract template:", error);
      toast.error(error?.response?.data?.message || "Erro ao restaurar padrão.");
    } finally {
      setIsResetting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center">
        <Loader2 className="animate-spin text-white/25" size={32} />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="space-y-8 pb-24">
      <header className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="admin-kicker">Motor Legal</p>
          <h1 className="mt-2 text-3xl font-black uppercase italic text-white md:text-4xl">Modelos de Contrato</h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-white/45">
            Edite os textos usados na geração de novos contratos. Contratos já criados continuam com o conteúdo salvo no próprio contrato.
          </p>
        </div>
        <Button onClick={load} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
          <RefreshCw size={16} className="mr-2" />
          Atualizar
        </Button>
      </header>

      <section className="grid gap-3 lg:grid-cols-3">
        {templateOptions.map((option) => {
          const template = templates.find((item) => item.type === option.type);
          const active = selectedType === option.type;
          return (
            <button
              key={option.type}
              type="button"
              onClick={() => selectTemplate(option.type)}
              className={`rounded-[28px] border p-5 text-left transition ${
                active ? "border-[#f4c7d7]/35 bg-[#f4c7d7]/10" : "border-white/8 bg-white/[0.03] hover:border-white/16"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Badge className="rounded-full border border-white/10 bg-white/5 text-white/55">v{template?.version ?? 1}</Badge>
                  <h2 className="mt-4 text-xl font-black uppercase italic text-white">{option.label}</h2>
                  <p className="mt-2 text-sm leading-6 text-white/45">{option.description}</p>
                </div>
                <ScrollText className={active ? "text-[#f4c7d7]" : "text-white/25"} size={24} />
              </div>
            </button>
          );
        })}
      </section>

      {hasWarnings ? (
        <section className="rounded-[24px] border border-amber-300/18 bg-amber-300/[0.06] p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 text-amber-100" size={18} />
            <div>
              <h2 className="text-sm font-black uppercase tracking-[0.18em] text-amber-50">Avisos do modelo</h2>
              <div className="mt-3 space-y-2 text-sm leading-6 text-amber-50/75">
                {validation.brokenPlaceholders.map((item) => <p key={item}>{item}</p>)}
                {validation.unknownPlaceholders.length ? <p>Placeholders não reconhecidos: {validation.unknownPlaceholders.join(", ")}</p> : null}
                {unresolved.length ? <p>Sem resolver no preview: {unresolved.join(", ")}</p> : null}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <div className="rounded-[28px] border border-white/8 bg-[#090909] p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.26em] text-white/28">Editor</p>
                <h2 className="mt-2 text-xl font-black uppercase italic text-white">{selectedOption.label}</h2>
                <p className="mt-1 text-xs text-white/35">Última atualização: {formatDate(selectedTemplate?.updatedAt)} · versão {selectedTemplate?.version ?? 1}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={preview} disabled={isPreviewing} variant="outline" className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                  {isPreviewing ? <Loader2 className="mr-2 animate-spin" size={15} /> : <Eye className="mr-2" size={15} />}
                  Pré-visualizar
                </Button>
                <Button onClick={resetDefault} disabled={isResetting} variant="outline" className="h-10 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                  {isResetting ? <Loader2 className="mr-2 animate-spin" size={15} /> : <RotateCcw className="mr-2" size={15} />}
                  Restaurar padrão
                </Button>
                <Button onClick={save} disabled={isSaving || !content.trim()} className="h-10 rounded-2xl bg-[#f4c7d7] text-black hover:bg-white">
                  {isSaving ? <Loader2 className="mr-2 animate-spin" size={15} /> : <Save className="mr-2" size={15} />}
                  Salvar
                </Button>
              </div>
            </div>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              spellCheck={false}
              className="mt-5 min-h-[620px] w-full resize-y rounded-[22px] border border-white/10 bg-black/40 p-5 font-mono text-[12px] leading-6 text-white/78 outline-none transition placeholder:text-white/25 focus:border-[#f4c7d7]/35"
              placeholder="Digite o modelo do contrato..."
            />
          </div>

          <div className="rounded-[28px] border border-white/8 bg-white/[0.03] p-5">
            <div className="mb-4 flex items-center gap-3">
              <FileText size={18} className="text-[#f4c7d7]" />
              <h2 className="text-sm font-black uppercase tracking-[0.18em] text-white">Preview com dados de exemplo</h2>
            </div>
            {previewHtml ? (
              <iframe title="Preview do contrato" srcDoc={previewHtml} className="h-[720px] w-full rounded-[20px] border border-white/10 bg-white" />
            ) : (
              <div className="flex h-[320px] items-center justify-center rounded-[20px] border border-white/8 bg-black/25 px-6 text-center text-sm leading-6 text-white/35">
                Clique em “Pré-visualizar com dados de exemplo” para renderizar sem usar dados reais.
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-28 xl:h-fit">
          <div className="rounded-[28px] border border-white/8 bg-[#090909] p-5">
            <div className="flex items-center gap-3">
              <Clipboard size={18} className="text-[#f4c7d7]" />
              <h2 className="text-sm font-black uppercase tracking-[0.18em] text-white">Variáveis</h2>
            </div>
            <p className="mt-3 text-xs leading-5 text-white/38">Copie e cole no modelo. O sistema substitui na geração de novos contratos.</p>

            <div className="mt-5 max-h-[780px] space-y-5 overflow-y-auto pr-1 custom-scrollbar">
              {groupedPlaceholders.map(([group, items]) => (
                <div key={group}>
                  <p className="mb-2 text-[9px] font-black uppercase tracking-[0.22em] text-white/28">{group}</p>
                  <div className="space-y-2">
                    {items.map((placeholder) => (
                      <div key={placeholder.key} className="rounded-2xl border border-white/8 bg-black/24 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-black uppercase text-white/75">{placeholder.name}</p>
                            <p className="mt-1 break-all font-mono text-[11px] text-[#f4c7d7]">{`{{${placeholder.key}}}`}</p>
                            <p className="mt-2 text-[11px] leading-5 text-white/36">{placeholder.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyPlaceholder(placeholder.key)}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/55 transition hover:bg-white/10 hover:text-white"
                            title="Copiar placeholder"
                          >
                            <Clipboard size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </section>
    </motion.div>
  );
};

export default ContractTemplatesManager;
