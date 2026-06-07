import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Loader2, Plus, Save, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";

type CommercialPackage = {
  id: number;
  packageKey: string;
  name: string;
  serviceType: string;
  category: string;
  priceCents: number;
  installments: string | null;
  photosIncluded: number;
  duration: string;
  description: string;
  includes: string[];
  extras: string[];
  conditions: string[];
  recommendedFor: string | null;
  active: boolean;
  sortOrder: number;
};

const blankPackage = (): Partial<CommercialPackage> => ({
  packageKey: "",
  name: "",
  serviceType: "external",
  category: "Ensaio",
  priceCents: 0,
  installments: "",
  photosIncluded: 0,
  duration: "",
  description: "",
  includes: [],
  extras: [],
  conditions: [],
  recommendedFor: "",
  active: true,
  sortOrder: 99,
});

const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const lines = (items?: string[]) => (items ?? []).join("\n");
const fromLines = (value: string) => value.split("\n").map((item) => item.trim()).filter(Boolean);

const CommercialSettingsManager = () => {
  const [packages, setPackages] = useState<CommercialPackage[]>([]);
  const [settings, setSettings] = useState<any>({ extras: [], conditions: {} });
  const [editing, setEditing] = useState<Partial<CommercialPackage> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const load = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/commercial");
      setPackages(res.data.packages ?? []);
      setSettings(res.data.settings ?? { extras: [], conditions: {} });
    } catch (error: any) {
      console.error("Error loading commercial settings:", error);
      toast.error(error?.response?.data?.message || "Erro ao carregar configurações comerciais.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const savePackage = async () => {
    if (!editing?.packageKey || !editing?.name) return toast.error("Informe chave e nome do pacote.");
    setIsSaving(true);
    try {
      const payload = {
        ...editing,
        priceCents: Number(editing.priceCents || 0),
        photosIncluded: Number(editing.photosIncluded || 0),
        sortOrder: Number(editing.sortOrder || 0),
      };
      if (editing.id) await api.put(`/commercial/packages/${editing.id}`, payload);
      else await api.post("/commercial/packages", payload);
      toast.success("Pacote salvo.");
      setEditing(null);
      await load();
    } catch (error: any) {
      console.error("Error saving package:", error);
      toast.error(error?.response?.data?.message || "Erro ao salvar pacote.");
    } finally {
      setIsSaving(false);
    }
  };

  const archivePackage = async (pkg: CommercialPackage) => {
    setIsSaving(true);
    try {
      await api.delete(`/commercial/packages/${pkg.id}`);
      toast.success("Pacote desativado para novos orçamentos.");
      await load();
    } catch (error: any) {
      console.error("Error archiving package:", error);
      toast.error(error?.response?.data?.message || "Erro ao desativar pacote.");
    } finally {
      setIsSaving(false);
    }
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      await api.put("/commercial/settings", settings);
      toast.success("Condições comerciais salvas.");
      await load();
    } catch (error: any) {
      console.error("Error saving commercial settings:", error);
      toast.error(error?.response?.data?.message || "Erro ao salvar condições.");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="flex min-h-[420px] items-center justify-center"><Loader2 className="animate-spin text-white/25" size={32} /></div>;
  }

  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="space-y-8 pb-24">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="admin-kicker">Fase 10</p>
          <h1 className="mt-2 text-3xl font-black uppercase italic text-white md:text-4xl">Configurações comerciais</h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-white/45">
            Pacotes e condições usados em novos orçamentos. Orçamentos antigos preservam o snapshot comercial salvo na criação.
          </p>
        </div>
        <Button onClick={() => setEditing(blankPackage())} className="h-11 rounded-2xl bg-white text-black hover:bg-white/90">
          <Plus size={16} className="mr-2" />
          Novo pacote
        </Button>
      </header>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_430px]">
        <div className="space-y-3">
          {packages.map((pkg) => (
            <article key={pkg.id} className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <button type="button" onClick={() => setEditing(pkg)} className="min-w-0 flex-1 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={pkg.active ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-white/10 bg-white/5 text-white/35"}>
                      {pkg.active ? "Ativo" : "Inativo"}
                    </Badge>
                    <Badge className="border-white/10 bg-white/5 text-white/45">{pkg.category}</Badge>
                  </div>
                  <h2 className="mt-3 text-xl font-black uppercase italic text-white">{pkg.name}</h2>
                  <p className="mt-1 text-sm text-[#f4c7d7]">{money(pkg.priceCents)} · {pkg.photosIncluded} fotos · {pkg.duration}</p>
                  <p className="mt-3 text-sm leading-6 text-white/45">{pkg.description}</p>
                </button>
                <Button variant="outline" onClick={() => archivePackage(pkg)} disabled={isSaving || !pkg.active} className="h-11 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">
                  <Trash2 size={15} className="mr-2" />
                  Desativar
                </Button>
              </div>
            </article>
          ))}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-28 xl:h-fit">
          <div className="rounded-[26px] border border-white/8 bg-[#090909] p-5">
            <div className="flex items-center gap-3">
              <SlidersHorizontal size={18} className="text-[#f4c7d7]" />
              <h2 className="text-sm font-black uppercase tracking-[0.18em] text-white">Extras e condições</h2>
            </div>
            <div className="mt-5 space-y-4">
              {(settings.extras ?? []).map((extra: any, index: number) => (
                <div key={index} className="grid grid-cols-[1fr_110px] gap-2">
                  <Input value={extra.name} onChange={(event) => setSettings((s: any) => ({ ...s, extras: s.extras.map((e: any, i: number) => i === index ? { ...e, name: event.target.value } : e) }))} className="border-white/10 bg-white/5" />
                  <Input type="number" value={extra.priceCents} onChange={(event) => setSettings((s: any) => ({ ...s, extras: s.extras.map((e: any, i: number) => i === index ? { ...e, priceCents: Number(event.target.value) } : e) }))} className="border-white/10 bg-white/5" />
                </div>
              ))}
              <Input type="number" value={settings.conditions?.quoteValidityDays ?? 15} onChange={(event) => setSettings((s: any) => ({ ...s, conditions: { ...s.conditions, quoteValidityDays: Number(event.target.value) } }))} className="border-white/10 bg-white/5" placeholder="Validade do orçamento em dias" />
              <Textarea value={settings.conditions?.quoteBaseText ?? ""} onChange={(event) => setSettings((s: any) => ({ ...s, conditions: { ...s.conditions, quoteBaseText: event.target.value } }))} className="min-h-24 border-white/10 bg-white/5" placeholder="Texto-base de orçamento" />
              <Textarea value={settings.conditions?.contractBaseText ?? ""} onChange={(event) => setSettings((s: any) => ({ ...s, conditions: { ...s.conditions, contractBaseText: event.target.value } }))} className="min-h-24 border-white/10 bg-white/5" placeholder="Texto-base de contrato" />
              <Button onClick={saveSettings} disabled={isSaving} className="h-12 w-full rounded-2xl bg-white text-black hover:bg-white/90">
                {isSaving ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Save className="mr-2" size={16} />}
                Salvar condições
              </Button>
            </div>
          </div>
        </aside>
      </section>

      {editing ? (
        <section className="rounded-[30px] border border-[#f4c7d7]/20 bg-[#120d10] p-5 md:p-7">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Chave"><Input value={editing.packageKey ?? ""} onChange={(e) => setEditing({ ...editing, packageKey: e.target.value })} /></Field>
            <Field label="Nome"><Input value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Categoria"><Input value={editing.category ?? ""} onChange={(e) => setEditing({ ...editing, category: e.target.value })} /></Field>
            <Field label="Tipo"><Input value={editing.serviceType ?? ""} onChange={(e) => setEditing({ ...editing, serviceType: e.target.value })} /></Field>
            <Field label="Valor em centavos"><Input type="number" value={editing.priceCents ?? 0} onChange={(e) => setEditing({ ...editing, priceCents: Number(e.target.value) })} /></Field>
            <Field label="Fotos inclusas"><Input type="number" value={editing.photosIncluded ?? 0} onChange={(e) => setEditing({ ...editing, photosIncluded: Number(e.target.value) })} /></Field>
            <Field label="Duração"><Input value={editing.duration ?? ""} onChange={(e) => setEditing({ ...editing, duration: e.target.value })} /></Field>
            <Field label="Parcelamento"><Input value={editing.installments ?? ""} onChange={(e) => setEditing({ ...editing, installments: e.target.value })} /></Field>
          </div>
          <Field label="Descrição"><Textarea value={editing.description ?? ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
          <Field label="Inclusões, uma por linha"><Textarea value={lines(editing.includes)} onChange={(e) => setEditing({ ...editing, includes: fromLines(e.target.value) })} /></Field>
          <Field label="Condições, uma por linha"><Textarea value={lines(editing.conditions)} onChange={(e) => setEditing({ ...editing, conditions: fromLines(e.target.value) })} /></Field>
          <div className="mt-5 flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 p-4">
            <span className="text-sm font-bold text-white">Ativo para novos orçamentos</span>
            <Switch checked={editing.active !== false} onCheckedChange={(checked) => setEditing({ ...editing, active: checked })} />
          </div>
          <div className="mt-5 flex gap-3">
            <Button onClick={savePackage} disabled={isSaving} className="h-12 rounded-2xl bg-white px-8 text-black hover:bg-white/90">
              {isSaving ? <Loader2 className="mr-2 animate-spin" size={16} /> : <Save className="mr-2" size={16} />}
              Salvar pacote
            </Button>
            <Button variant="outline" onClick={() => setEditing(null)} className="h-12 rounded-2xl border-white/10 bg-white/5 text-white hover:bg-white/10">Cancelar</Button>
          </div>
        </section>
      ) : null}
    </motion.div>
  );
};

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="mt-4 block space-y-2">
    <span className="text-[10px] font-black uppercase tracking-[0.22em] text-white/35">{label}</span>
    {children}
  </label>
);

export default CommercialSettingsManager;
