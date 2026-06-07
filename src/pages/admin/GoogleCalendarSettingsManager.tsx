import { useEffect, useState } from "react";
import { CalendarCheck, Loader2, Plug, Power, RefreshCw, TestTube2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

type GoogleCalendarSelection = {
  calendarId: string;
  summary: string;
  accessRole: "owner" | "writer" | "reader" | "freeBusyReader" | string;
  primary: boolean;
  blockAvailability: boolean;
  showInAdmin: boolean;
  createEventsTarget: boolean;
  lastSeenAt: string | null;
};

type GoogleCalendarStatus = {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  multiEnabled: boolean;
  calendarId: string;
  connectedAt: string | null;
  disconnectedAt: string | null;
  lastReadAt: string | null;
  lastWriteAt: string | null;
  lastError: string | null;
  scopes: string[];
  calendars?: GoogleCalendarSelection[];
};

const formatDateTime = (value: string | null) => value ? new Date(value).toLocaleString("pt-BR") : "Nunca";

const GoogleCalendarSettingsManager = () => {
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null);
  const [calendars, setCalendars] = useState<GoogleCalendarSelection[]>([]);
  const [busyCount, setBusyCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);

  const load = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/google-calendar/status");
      setStatus(res.data.status ?? null);
      setCalendars(res.data.status?.calendars ?? []);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao carregar status do Google Calendar");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const connect = async () => {
    setIsWorking(true);
    try {
      const res = await api.get("/google-calendar/connect");
      if (res.data.authUrl) window.location.href = res.data.authUrl;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao iniciar conexão");
    } finally {
      setIsWorking(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Desconectar Google Calendar deste admin?")) return;
    setIsWorking(true);
    try {
      const res = await api.post("/google-calendar/disconnect");
      setStatus(res.data.status ?? null);
      setCalendars(res.data.status?.calendars ?? []);
      toast.success("Google Calendar desconectado");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao desconectar");
    } finally {
      setIsWorking(false);
    }
  };

  const testRead = async () => {
    setIsWorking(true);
    try {
      const res = await api.post("/google-calendar/test-read", {});
      setBusyCount((res.data.busy ?? []).length);
      toast.success("Leitura de disponibilidade testada");
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao testar leitura");
    } finally {
      setIsWorking(false);
    }
  };

  const refreshCalendars = async () => {
    setIsWorking(true);
    try {
      const res = await api.post("/google-calendar/calendars/refresh");
      setCalendars(res.data.calendars ?? []);
      toast.success("Calendários atualizados");
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao atualizar calendários");
    } finally {
      setIsWorking(false);
    }
  };

  const updateCalendar = async (calendar: GoogleCalendarSelection, payload: Partial<Pick<GoogleCalendarSelection, "blockAvailability" | "showInAdmin" | "createEventsTarget">>) => {
    setIsWorking(true);
    try {
      const res = await api.patch(`/google-calendar/calendars/${encodeURIComponent(calendar.calendarId)}`, payload);
      setCalendars(res.data.calendars ?? []);
      toast.success("Calendário salvo");
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao salvar calendário");
    } finally {
      setIsWorking(false);
    }
  };

  const testEvent = async () => {
    const confirmation = window.prompt("Para criar um evento real de teste, digite CRIAR_EVENTO_TESTE");
    if (confirmation !== "CRIAR_EVENTO_TESTE") return;
    setIsWorking(true);
    try {
      const res = await api.post("/google-calendar/test-event", { confirmation });
      toast.success(`Evento de teste criado: ${res.data.event?.eventId || "OK"}`);
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao criar evento de teste");
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6 pb-32">
      <section className="rounded-[28px] border border-white/[0.07] bg-[#070707] p-5 shadow-[0_30px_100px_rgba(0,0,0,0.34)] md:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <p className="admin-kicker">Configurações</p>
            <h2 className="mt-2 text-4xl font-black uppercase italic tracking-tight text-white">Google Calendar</h2>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-white/42">
              Integração inicial para bloquear horários ocupados do Google e criar evento quando um appointment for confirmado.
            </p>
          </div>
          <Button onClick={load} disabled={isLoading || isWorking} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/[0.04] text-white hover:bg-white/10">
            {isLoading ? <Loader2 className="mr-2 animate-spin" size={15} /> : <RefreshCw size={15} className="mr-2" />}
            Atualizar
          </Button>
        </div>
      </section>

      {isLoading ? (
        <div className="flex min-h-[360px] items-center justify-center rounded-[28px] border border-white/[0.07] bg-[#080808]">
          <Loader2 className="animate-spin text-white/22" size={34} />
        </div>
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-3">
            <StatusCard label="Integração" value={status?.enabled ? "Habilitada" : "Desabilitada"} tone={status?.enabled ? "ok" : "warn"} />
            <StatusCard label="Env vars" value={status?.configured ? "Configuradas" : "Incompletas"} tone={status?.configured ? "ok" : "warn"} />
            <StatusCard label="Conexão" value={status?.connected ? "Conectada" : "Desconectada"} tone={status?.connected ? "ok" : "warn"} />
          </section>

          <section className="rounded-[28px] border border-white/[0.07] bg-[#080808] p-5">
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
              <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="rounded-full border border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#ffd6e4]">{status?.calendarId || "primary"}</Badge>
              <Badge className={`rounded-full border ${status?.multiEnabled ? "border-amber-300/20 bg-amber-300/10 text-amber-100" : "border-white/10 bg-white/[0.04] text-white/55"}`}>
                Múltiplos calendários: {status?.multiEnabled ? "experimental" : "desativado"}
              </Badge>
              {status?.lastError ? <Badge className="rounded-full border border-amber-300/20 bg-amber-300/10 text-amber-100">Sync pendente</Badge> : null}
                </div>
                <div className="mt-5 grid gap-3 md:grid-cols-2">
                  <Info label="Conectado em" value={formatDateTime(status?.connectedAt ?? null)} />
                  <Info label="Última leitura" value={formatDateTime(status?.lastReadAt ?? null)} />
                  <Info label="Última escrita" value={formatDateTime(status?.lastWriteAt ?? null)} />
                  <Info label="Último erro" value={status?.lastError || "Sem erro registrado"} />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 xl:w-72 xl:grid-cols-1">
                <Button onClick={connect} disabled={isWorking || !status?.enabled || !status?.configured} className="h-11 rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
                  {isWorking ? <Loader2 className="mr-2 animate-spin" size={15} /> : <Plug size={15} className="mr-2" />}
                  Conectar
                </Button>
                <Button onClick={disconnect} disabled={isWorking || !status?.connected} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/[0.04] text-[10px] font-black uppercase tracking-[0.14em] text-white hover:bg-white/10">
                  <Power size={15} className="mr-2" />
                  Desconectar
                </Button>
                <Button onClick={testRead} disabled={isWorking || !status?.connected} variant="outline" className="h-11 rounded-2xl border-emerald-300/20 bg-emerald-300/10 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100 hover:bg-emerald-300/15">
                  <CalendarCheck size={15} className="mr-2" />
                  Testar leitura
                </Button>
                <Button onClick={testEvent} disabled={isWorking || !status?.connected} variant="outline" className="h-11 rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[10px] font-black uppercase tracking-[0.14em] text-[#ffd6e4] hover:bg-[#f4c7d7]/15">
                  <TestTube2 size={15} className="mr-2" />
                  Evento teste
                </Button>
              </div>
            </div>
          </section>

          <section className="rounded-[28px] border border-white/[0.07] bg-[#080808] p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Calendários disponíveis</p>
                <p className="mt-2 text-sm leading-6 text-white/42">
                  Múltiplos calendários são experimentais. Com a flag desligada, a agenda usa apenas o calendário primary de forma estável.
                </p>
              </div>
              <Button onClick={refreshCalendars} disabled={isWorking || !status?.connected || !status?.multiEnabled} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/[0.04] text-[10px] font-black uppercase tracking-[0.14em] text-white hover:bg-white/10">
                {isWorking ? <Loader2 className="mr-2 animate-spin" size={15} /> : <RefreshCw size={15} className="mr-2" />}
                Atualizar calendários
              </Button>
            </div>

            {!status?.multiEnabled ? (
              <p className="mt-4 rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2 text-sm leading-6 text-white/45">
                Recurso experimental desativado. Para testar calendários compartilhados, configure GOOGLE_CALENDAR_MULTI_ENABLED=true no backend.
              </p>
            ) : null}

            <div className="mt-5 space-y-3">
              {calendars.length ? calendars.map((calendar) => (
                <CalendarRow
                  key={calendar.calendarId}
                  calendar={calendar}
                  disabled={isWorking || !status?.multiEnabled}
                  onChange={(payload) => updateCalendar(calendar, payload)}
                />
              )) : (
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-sm leading-6 text-white/45">
                  Nenhum calendário sincronizado ainda. Clique em Atualizar calendários após conectar o Google Calendar.
                </div>
              )}
            </div>
          </section>

          <section className="rounded-[28px] border border-white/[0.07] bg-[#080808] p-5">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Escopos solicitados</p>
            <div className="mt-4 grid gap-2">
              {(status?.scopes ?? []).map((scope) => (
                <code key={scope} className="overflow-x-auto rounded-2xl border border-white/8 bg-black/25 px-3 py-2 text-xs text-white/58">{scope}</code>
              ))}
            </div>
            {busyCount !== null ? (
              <p className="mt-4 rounded-2xl border border-emerald-300/14 bg-emerald-300/[0.065] px-3 py-2 text-sm text-emerald-100/80">
                Teste de leitura encontrou {busyCount} bloqueio(s) ocupado(s) nos próximos dias.
              </p>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
};

const StatusCard = ({ label, value, tone }: { label: string; value: string; tone: "ok" | "warn" }) => (
  <div className={`rounded-[24px] border p-4 ${tone === "ok" ? "border-emerald-300/14 bg-emerald-300/[0.065]" : "border-amber-300/15 bg-amber-300/10"}`}>
    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/34">{label}</p>
    <p className="mt-2 text-lg font-black text-white">{value}</p>
  </div>
);

const CalendarRow = ({
  calendar,
  disabled,
  onChange,
}: {
  calendar: GoogleCalendarSelection;
  disabled: boolean;
  onChange: (payload: Partial<Pick<GoogleCalendarSelection, "blockAvailability" | "showInAdmin" | "createEventsTarget">>) => void;
}) => {
  const canCreateEvents = calendar.accessRole === "owner" || calendar.accessRole === "writer";
  return (
    <div className="rounded-[22px] border border-white/8 bg-black/20 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 truncate text-base font-black text-white">{calendar.summary || "Sem nome"}</p>
            {calendar.primary ? <Badge className="rounded-full border border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#ffd6e4]">primary</Badge> : null}
            <Badge className="rounded-full border border-white/10 bg-white/[0.04] text-white/55">{calendar.accessRole}</Badge>
          </div>
          <p className="mt-2 truncate text-[11px] text-white/28">{calendar.calendarId}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <CalendarCheckbox
          checked={calendar.blockAvailability}
          disabled={disabled}
          label="Bloquear disponibilidade no site"
          onCheckedChange={(checked) => onChange({ blockAvailability: checked })}
        />
        <CalendarCheckbox
          checked={calendar.showInAdmin}
          disabled={disabled}
          label="Mostrar no admin"
          onCheckedChange={(checked) => onChange({ showInAdmin: checked })}
        />
        <CalendarCheckbox
          checked={calendar.createEventsTarget}
          disabled={disabled || !canCreateEvents}
          label="Criar eventos confirmados aqui"
          onCheckedChange={(checked) => onChange({ createEventsTarget: checked })}
        />
      </div>
      {!canCreateEvents ? (
        <p className="mt-3 text-xs text-white/30">Este calendário não permite criação de eventos com a permissão atual.</p>
      ) : null}
    </div>
  );
};

const CalendarCheckbox = ({
  checked,
  disabled,
  label,
  onCheckedChange,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onCheckedChange: (checked: boolean) => void;
}) => (
  <label className={`flex min-h-12 items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2 text-sm text-white/68 ${disabled ? "opacity-50" : ""}`}>
    <Checkbox
      checked={checked}
      disabled={disabled}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      className="border-white/25 data-[state=checked]:border-[#f4c7d7] data-[state=checked]:bg-[#f4c7d7] data-[state=checked]:text-[#170d11]"
    />
    <span className="leading-5">{label}</span>
  </label>
);

const Info = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{label}</p>
    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/68">{value}</p>
  </div>
);

export default GoogleCalendarSettingsManager;
