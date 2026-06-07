import { Children, type Dispatch, type ReactNode, type SetStateAction, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Ban, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, ListChecks, Loader2, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { AdminRecordActions } from "@/components/admin/AdminRecordActions";

type CalendarView = "month" | "week" | "day" | "list";
type AppointmentStatus = "TENTATIVE" | "CONFIRMED" | "BLOCKED" | "CANCELLED" | "DONE";

interface Appointment {
  id: number;
  title: string;
  startAt: string;
  endAt: string | null;
  location: string | null;
  status: AppointmentStatus;
  notes: string | null;
  googleCalendarId?: string | null;
  googleCalendarEventId?: string | null;
  googleCalendarSyncedAt?: string | null;
  googleCalendarSyncStatus?: "SYNCED" | "PENDING" | "FAILED" | string | null;
  googleCalendarLastError?: string | null;
  leadId: number | null;
  clientId: number | null;
  lead?: { id: number; name: string; email?: string | null; phone?: string | null; status?: string };
  client?: { id: number; name: string; email?: string | null; phone?: string | null };
  workflow?: {
    origin: string;
    contract: { id: number; status: string; signedAt: string | null; quoteId: number; contractType?: string | null; paymentNotApplicable?: boolean } | null;
    payment: { id: number; status: string; amountCents: number; paidAt: string | null } | null;
  };
}

interface AvailabilitySlot {
  startAt: string;
  endAt: string;
  date: string;
  label: string;
}

interface AvailabilityBlock {
  id: string;
  startAt: string;
  endAt: string;
  date: string;
  type: "blocked";
  source: "default_rule" | "rule" | "override" | "google_calendar";
  label: string;
  reason: string | null;
  eventId?: string | null;
  sourceLabel?: string;
  statusLabel?: string;
}

interface AvailabilityRule {
  id: number;
  weekday: number;
  startTime: string;
  endTime: string;
  type: "available" | "blocked";
  isRecurring: boolean;
  label: string | null;
}

interface AvailabilityOverride {
  id: number;
  date: string;
  startTime: string;
  endTime: string;
  type: "available" | "blocked";
  reason: string | null;
}

const internalAvailabilityPrefix = "[internal] ";
const isInternalAvailability = (override: AvailabilityOverride) => override.type === "available" && String(override.reason || "").startsWith(internalAvailabilityPrefix);
const displayAvailabilityReason = (reason: string | null | undefined) => String(reason || "").replace(internalAvailabilityPrefix, "").trim();

const viewLabels: Record<CalendarView, string> = {
  month: "Mês",
  week: "Semana",
  day: "Dia",
  list: "Lista",
};

const statusLabel: Record<AppointmentStatus, string> = {
  TENTATIVE: "Pré-reservado",
  CONFIRMED: "Confirmado",
  BLOCKED: "Bloqueado",
  CANCELLED: "Cancelado",
  DONE: "Concluído",
};

const statusClass: Record<AppointmentStatus, string> = {
  TENTATIVE: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  CONFIRMED: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
  BLOCKED: "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#ffd6e4]",
  CANCELLED: "border-white/8 bg-white/[0.035] text-white/35",
  DONE: "border-sky-300/20 bg-sky-300/10 text-sky-100",
};

const blockClass: Record<AvailabilityBlock["source"], string> = {
  default_rule: "border-white/[0.05] bg-white/[0.035] text-white/30",
  rule: "border-slate-300/15 bg-slate-300/10 text-slate-100/70",
  override: "border-[#f4c7d7]/25 bg-[#f4c7d7]/10 text-[#ffd6e4]",
  google_calendar: "border-sky-300/20 bg-sky-300/10 text-sky-100",
};

const weekdayLabels = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const pad = (value: number) => String(value).padStart(2, "0");
const toInputValue = (value: Date | string | null | undefined) => {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
};

const startOfDay = (date: Date) => {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
};

const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const startOfWeek = (date: Date) => {
  const next = startOfDay(date);
  const day = next.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  next.setDate(next.getDate() + diff);
  return next;
};

const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

const rangeFor = (anchor: Date, view: CalendarView) => {
  if (view === "month") {
    const start = startOfWeek(startOfMonth(anchor));
    const end = addDays(start, 41);
    end.setHours(23, 59, 59, 999);
    return { start, end, days: Array.from({ length: 42 }, (_, index) => addDays(start, index)) };
  }
  if (view === "week") {
    const start = startOfWeek(anchor);
    const end = addDays(start, 6);
    end.setHours(23, 59, 59, 999);
    return { start, end, days: Array.from({ length: 7 }, (_, index) => addDays(start, index)) };
  }
  if (view === "list") {
    const start = startOfDay(anchor);
    const end = addDays(start, 29);
    end.setHours(23, 59, 59, 999);
    return { start, end, days: Array.from({ length: 30 }, (_, index) => addDays(start, index)) };
  }
  const start = startOfDay(anchor);
  const end = startOfDay(anchor);
  end.setHours(23, 59, 59, 999);
  return { start, end, days: [start] };
};

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dateKey = (value: Date | string) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = typeof value === "string" ? new Date(value) : value;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const formatDay = (date: Date) => date.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
const formatTime = (value: string) => new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const formatRangeTitle = (start: Date, end: Date, view: CalendarView) => {
  if (view === "month") return startOfMonth(addDays(start, 10)).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  if (view === "day") return start.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  if (view === "list") return `Próximos horários · ${start.toLocaleDateString("pt-BR")} - ${end.toLocaleDateString("pt-BR")}`;
  return `${start.toLocaleDateString("pt-BR")} - ${end.toLocaleDateString("pt-BR")}`;
};
const formatFullDate = (date: Date) => date.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
const formatMonthBadge = (date: Date) => date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
const sortByStartAt = <T extends { startAt: string }>(items: T[]) => [...items].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
const dayHasRelevantContent = (
  day: Date,
  eventsByDay: Map<string, Appointment[]>,
  slotsByDay: Map<string, AvailabilitySlot[]>,
  blocksByDay: Map<string, AvailabilityBlock[]>,
) => {
  const key = dateKey(day);
  return Boolean(
    (eventsByDay.get(key) ?? []).length ||
    (slotsByDay.get(key) ?? []).length ||
    (blocksByDay.get(key) ?? []).some((block) => block.source !== "default_rule"),
  );
};
const cleanBlockTitle = (value: string | null | undefined) => {
  const text = String(value || "").trim();
  if (!text) return "";
  return text.replace(/^Bloqueio\s*[-—]\s*/i, "").replace(/^Motivo:\s*/i, "").trim();
};
const appointmentPersonName = (event: Appointment) => event.client?.name || event.lead?.name || "Cliente não informado";
const eventDisplayTitle = (event: Appointment) => {
  if (event.status === "BLOCKED") return `Bloqueio — ${cleanBlockTitle(event.title) || cleanBlockTitle(event.notes) || "Bloqueio manual"}`;
  if (event.status === "TENTATIVE") return `Pré-reserva — ${appointmentPersonName(event)}`;
  if (event.status === "CONFIRMED" || event.status === "DONE") return `Confirmado — ${appointmentPersonName(event)}`;
  if (event.status === "CANCELLED") return `Cancelado — ${appointmentPersonName(event)}`;
  return `${statusLabel[event.status]} — ${appointmentPersonName(event)}`;
};
const blockDisplayTitle = (block: AvailabilityBlock) => {
  if (block.source === "google_calendar") return block.label || "Ocupado no Google Calendar";
  if (block.source === "default_rule") return "Bloqueado — Fora da disponibilidade";
  if (block.source === "rule") return `Bloqueio — ${cleanBlockTitle(block.label) || "Bloqueio recorrente"}`;
  return `Bloqueio — ${cleanBlockTitle(block.reason) || cleanBlockTitle(block.label) || "Bloqueio manual"}`;
};
const blockSourceLabel = (block: AvailabilityBlock) => {
  if (block.source === "google_calendar") return block.sourceLabel || "Google Calendar";
  if (block.source === "default_rule") return "Sistema";
  if (block.source === "rule") return "Bloqueado";
  return "Site";
};
const visibleDateLabel = (date: Date) => `${pad(date.getDate())} ${formatMonthBadge(date)}`;

const initialDraft = {
  title: "",
  startAt: "",
  endAt: "",
  allDay: false,
  location: "",
  status: "TENTATIVE" as AppointmentStatus,
  reason: "",
  notes: "",
  linkType: "client" as "lead" | "client",
  linkId: "",
};

const initialAvailabilityDraft = {
  id: null as number | null,
  kind: "override" as "rule" | "override",
  weekday: "3",
  date: dateKey(new Date()),
  startTime: "10:00",
  endTime: "12:00",
  type: "available" as "available" | "blocked",
  clientVisible: true,
  label: "",
  reason: "",
};

const AgendaManager = () => {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [unavailable, setUnavailable] = useState<AvailabilityBlock[]>([]);
  const [availabilityRules, setAvailabilityRules] = useState<AvailabilityRule[]>([]);
  const [availabilityOverrides, setAvailabilityOverrides] = useState<AvailabilityOverride[]>([]);
  const [googleWarning, setGoogleWarning] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>("month");
  const [anchor, setAnchor] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(startOfDay(new Date()));
  const [isLoading, setIsLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialogMode, setDialogMode] = useState<"block" | "reservation" | null>(null);
  const [details, setDetails] = useState<Appointment | null>(null);
  const [draft, setDraft] = useState(initialDraft);
  const [availabilityDialogOpen, setAvailabilityDialogOpen] = useState(false);
  const [availabilityDraft, setAvailabilityDraft] = useState(initialAvailabilityDraft);
  const [isSaving, setIsSaving] = useState(false);

  const range = useMemo(() => rangeFor(anchor, view), [anchor, view]);
  const today = useMemo(() => startOfDay(new Date()), []);
  const eventsByDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appointment of appointments) {
      const key = dateKey(appointment.startAt);
      map.set(key, [...(map.get(key) ?? []), appointment]);
    }
    for (const [key, value] of map.entries()) map.set(key, sortByStartAt(value));
    return map;
  }, [appointments]);
  const slotsByDay = useMemo(() => {
    const map = new Map<string, AvailabilitySlot[]>();
    for (const slot of availability) map.set(slot.date, [...(map.get(slot.date) ?? []), slot]);
    for (const [key, value] of map.entries()) map.set(key, sortByStartAt(value));
    return map;
  }, [availability]);
  const blocksByDay = useMemo(() => {
    const map = new Map<string, AvailabilityBlock[]>();
    for (const block of unavailable) map.set(block.date, [...(map.get(block.date) ?? []), block]);
    for (const [key, value] of map.entries()) map.set(key, sortByStartAt(value));
    return map;
  }, [unavailable]);
  const selectedDayData = useMemo(() => {
    const key = dateKey(selectedDay);
    return {
      events: eventsByDay.get(key) ?? [],
      slots: slotsByDay.get(key) ?? [],
      blocks: blocksByDay.get(key) ?? [],
    };
  }, [blocksByDay, eventsByDay, selectedDay, slotsByDay]);

  const selectDay = (day: Date) => {
    const next = startOfDay(day);
    setSelectedDay(next);
    setAnchor(next);
  };

  useEffect(() => {
    const selectedInRange = selectedDay.getTime() >= range.start.getTime() && selectedDay.getTime() <= range.end.getTime();
    if (!selectedInRange) {
      setSelectedDay(startOfDay(anchor));
    }
  }, [anchor, range.end, range.start, selectedDay]);

  useEffect(() => {
    if (view !== "list" || isLoading) return;
    if (dayHasRelevantContent(selectedDay, eventsByDay, slotsByDay, blocksByDay)) return;
    const firstRelevantDay = range.days.find((day) => dayHasRelevantContent(day, eventsByDay, slotsByDay, blocksByDay));
    if (firstRelevantDay && !sameDay(firstRelevantDay, selectedDay)) {
      setSelectedDay(startOfDay(firstRelevantDay));
    }
  }, [blocksByDay, eventsByDay, isLoading, range.days, selectedDay, slotsByDay, view]);

  const load = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/appointments", {
        params: { start: range.start.toISOString(), end: range.end.toISOString(), view },
      });
      setAppointments(res.data.appointments ?? []);
      setAvailability(res.data.availability ?? []);
      setUnavailable(res.data.unavailable ?? []);
      setAvailabilityRules(res.data.availabilityRules ?? []);
      setAvailabilityOverrides(res.data.availabilityOverrides ?? []);
      const warning = (res.data.warnings ?? []).find((item: any) => item?.source === "google_calendar")?.message ?? null;
      setGoogleWarning(warning);
      if (warning) toast.warning(warning);
    } catch (error) {
      console.error("Error fetching appointments:", error);
      toast.error("Erro ao carregar agenda");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start.getTime(), range.end.getTime(), refreshKey, view]);

  const move = (direction: -1 | 1) => {
    setAnchor((current) => {
      const next = view === "month"
        ? new Date(current.getFullYear(), current.getMonth() + direction, 1)
        : view === "week"
          ? addDays(current, direction * 7)
          : view === "list"
            ? addDays(current, direction * 30)
            : addDays(current, direction);
      setSelectedDay(startOfDay(next));
      return next;
    });
  };

  const openCreate = (mode: "block" | "reservation", day?: Date) => {
    const base = day ? new Date(day) : new Date();
    base.setHours(mode === "block" ? 9 : 14, 0, 0, 0);
    const end = new Date(base.getTime() + 2 * 60 * 60 * 1000);
    setDraft({
      ...initialDraft,
      title: mode === "block" ? "Bloqueio de agenda" : "Pré-reserva manual",
      startAt: toInputValue(base),
      endAt: toInputValue(end),
      status: mode === "block" ? "BLOCKED" : "TENTATIVE",
    });
    setDialogMode(mode);
  };

  const saveDraft = async () => {
    if (!draft.startAt) return toast.error("Informe data e horário inicial.");
    if (draft.status !== "BLOCKED") {
      const draftStartIso = new Date(draft.startAt).toISOString();
      const hasExistingSlot = availability.some((slot) => slot.startAt === draftStartIso);
      if (!hasExistingSlot && !window.confirm("Este horário não existe na disponibilidade. Deseja criar a reserva manual mesmo assim?")) return;
    }
    setIsSaving(true);
    try {
      const linkId = draft.linkId ? Number(draft.linkId) : null;
      if (draft.linkId && !Number.isFinite(linkId)) {
        toast.error("Informe um ID válido de cliente ou lead.");
        return;
      }
      const payload: any = {
        title: draft.title.trim() || (draft.status === "BLOCKED" ? "Bloqueio de agenda" : "Pré-reserva manual"),
        startAt: new Date(draft.startAt).toISOString(),
        endAt: draft.endAt ? new Date(draft.endAt).toISOString() : null,
        allDay: draft.allDay,
        location: draft.location.trim() || null,
        status: draft.status,
        reason: draft.reason.trim() || null,
        notes: draft.notes.trim() || null,
      };
      if (linkId) {
        if (draft.linkType === "lead") payload.leadId = linkId;
        if (draft.linkType === "client") payload.clientId = linkId;
      }
      await api.post("/appointments", payload);
      toast.success(draft.status === "BLOCKED" ? "Bloqueio criado" : "Pré-reserva criada");
      setDialogMode(null);
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      console.error("Error creating appointment:", error);
      toast.error(error?.response?.data?.message || "Erro ao salvar na agenda");
    } finally {
      setIsSaving(false);
    }
  };

  const updateStatus = async (appointment: Appointment, status: AppointmentStatus) => {
    try {
      const res = await api.patch(`/appointments/${appointment.id}`, { status });
      setAppointments((prev) => prev.map((item) => (item.id === appointment.id ? res.data.appointment : item)));
      setDetails(res.data.appointment);
      toast.success("Status atualizado");
    } catch (error: any) {
      console.error("Error updating appointment:", error);
      toast.error(error?.response?.data?.message || "Erro ao atualizar status");
    }
  };

  const removeAppointment = async (appointment: Appointment) => {
    try {
      await api.delete(`/appointments/${appointment.id}`, { data: { confirmation: "EXCLUIR" } });
      setAppointments((prev) => prev.filter((item) => item.id !== appointment.id));
      setDetails(null);
      toast.success(appointment.status === "BLOCKED" ? "Bloqueio removido" : "Item removido");
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      console.error("Error deleting appointment:", error);
      toast.error(error?.response?.data?.message || "Erro ao remover");
    }
  };

  const cancelAppointment = async (appointment: Appointment) => {
    try {
      const res = await api.post(`/appointments/${appointment.id}/cancel`);
      setAppointments((prev) => prev.map((item) => (item.id === appointment.id ? res.data.appointment : item)));
      setDetails(res.data.appointment);
      toast.success("Agendamento cancelado");
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Erro ao cancelar agendamento");
    }
  };

  const openAvailabilityDialog = (kind: "rule" | "override", preset?: Partial<typeof initialAvailabilityDraft>) => {
    setAvailabilityDraft({ ...initialAvailabilityDraft, kind, ...preset });
    setAvailabilityDialogOpen(true);
  };

  const editRule = (rule: AvailabilityRule) => {
    openAvailabilityDialog("rule", {
      id: rule.id,
      weekday: String(rule.weekday),
      startTime: rule.startTime,
      endTime: rule.endTime,
      type: rule.type,
      label: rule.label ?? "",
      reason: "",
    });
  };

  const editOverride = (override: AvailabilityOverride) => {
    openAvailabilityDialog("override", {
      id: override.id,
      date: dateKey(override.date),
      startTime: override.startTime,
      endTime: override.endTime,
      type: override.type,
      clientVisible: !isInternalAvailability(override),
      reason: displayAvailabilityReason(override.reason),
      label: "",
    });
  };

  const saveAvailability = async () => {
    setIsSaving(true);
    try {
      const isRule = availabilityDraft.kind === "rule";
      const payload = isRule
        ? {
            weekday: Number(availabilityDraft.weekday),
            startTime: availabilityDraft.startTime,
            endTime: availabilityDraft.endTime,
            type: availabilityDraft.type,
            label: availabilityDraft.label || null,
          }
        : {
            date: availabilityDraft.date,
            startTime: availabilityDraft.startTime,
            endTime: availabilityDraft.endTime,
            type: availabilityDraft.type,
            reason: availabilityDraft.reason || null,
            clientVisible: availabilityDraft.type === "available" ? availabilityDraft.clientVisible : false,
          };
      const base = isRule ? "/appointments/availability-rules" : "/appointments/availability-overrides";
      if (availabilityDraft.id) {
        await api.patch(`${base}/${availabilityDraft.id}`, payload);
      } else {
        await api.post(base, payload);
      }
      toast.success(isRule ? "Regra recorrente salva" : "Exceção salva");
      setAvailabilityDialogOpen(false);
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      console.error("Error saving availability:", error);
      toast.error(error?.response?.data?.message || "Erro ao salvar disponibilidade");
    } finally {
      setIsSaving(false);
    }
  };

  const removeAvailability = async (kind: "rule" | "override", id: number) => {
    try {
      await api.delete(kind === "rule" ? `/appointments/availability-rules/${id}` : `/appointments/availability-overrides/${id}`);
      toast.success(kind === "rule" ? "Regra removida" : "Exceção removida");
      setRefreshKey((key) => key + 1);
    } catch (error: any) {
      console.error("Error removing availability:", error);
      toast.error(error?.response?.data?.message || "Erro ao remover disponibilidade");
    }
  };

  const goToday = () => {
    const now = startOfDay(new Date());
    setAnchor(now);
    setSelectedDay(now);
  };

  const openAvailabilityForDay = (type: "available" | "blocked", day: Date) => {
    openAvailabilityDialog("override", {
      date: dateKey(day),
      type,
      startTime: type === "available" ? "14:00" : "00:00",
      endTime: type === "available" ? "16:00" : "24:00",
      clientVisible: type === "available",
      reason: type === "blocked" ? "Dia inteiro bloqueado" : "",
    });
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-[1800px] space-y-7 overflow-x-hidden pb-32">
      <section className="rounded-[28px] border border-white/[0.07] bg-[#070707] p-5 shadow-[0_30px_100px_rgba(0,0,0,0.34)] md:p-7">
        <div className="flex flex-col gap-6 2xl:flex-row 2xl:items-end 2xl:justify-between">
          <div className="min-w-0">
            <p className="admin-kicker">Calendário administrativo</p>
            <h2 className="mt-2 text-4xl font-black uppercase italic tracking-tight text-white md:text-5xl">Agenda</h2>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-white/42">
              Horários livres, pré-reservas, confirmações e bloqueios em uma leitura mensal mais limpa.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:flex 2xl:flex-wrap 2xl:justify-end">
            <Button onClick={() => openCreate("block")} className="h-12 rounded-2xl bg-[#f4c7d7] px-5 text-[10px] font-black uppercase tracking-[0.14em] text-[#170d11] hover:bg-[#ffd9e6]">
              <ShieldAlert size={15} className="mr-2" />
              Novo bloqueio
            </Button>
            <Button onClick={() => openAvailabilityForDay("available", selectedDay)} variant="outline" className="h-12 rounded-2xl border-emerald-300/20 bg-emerald-300/10 px-5 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100 hover:bg-emerald-300/15">
              <CalendarPlus size={15} className="mr-2" />
              Liberar horário
            </Button>
            <Button onClick={() => openAvailabilityForDay("blocked", selectedDay)} variant="outline" className="h-12 rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 px-5 text-[10px] font-black uppercase tracking-[0.14em] text-[#ffd6e4] hover:bg-[#f4c7d7]/15">
              <Ban size={15} className="mr-2" />
              Bloquear dia inteiro
            </Button>
            <Button onClick={() => openAvailabilityDialog("rule", { type: "blocked", startTime: "09:00", endTime: "12:00" })} variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/[0.04] px-5 text-[10px] font-black uppercase tracking-[0.14em] text-white hover:bg-white/10">
              Bloqueio recorrente
            </Button>
            <Button onClick={() => openCreate("reservation", selectedDay)} className="h-12 rounded-2xl bg-white px-5 text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
              <Plus size={15} className="mr-2" />
              Nova reserva manual
            </Button>
            <Button onClick={() => setRefreshKey((key) => key + 1)} variant="outline" className="h-12 rounded-2xl border-white/10 bg-white/[0.04] px-5 text-white hover:bg-white/10">
              <RefreshCw size={15} className="mr-2" />
              Atualizar
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-[28px] border border-white/[0.07] bg-[#080808] p-4 md:p-6">
        <div className="flex flex-col gap-5 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Button onClick={goToday} variant="outline" className="h-11 rounded-2xl border-white/10 bg-white/[0.04] px-5 text-white hover:bg-white/10">
              Hoje
            </Button>
            <div className="flex overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
              <Button onClick={() => move(-1)} variant="ghost" className="h-11 rounded-none px-4 text-white hover:bg-white/10" aria-label="Período anterior">
                <ChevronLeft size={16} />
              </Button>
              <Button onClick={() => move(1)} variant="ghost" className="h-11 rounded-none border-l border-white/10 px-4 text-white hover:bg-white/10" aria-label="Próximo período">
                <ChevronRight size={16} />
              </Button>
            </div>
            <h3 className="min-w-0 flex-1 basis-full text-xl font-black uppercase italic leading-tight text-white sm:basis-auto md:text-2xl">{formatRangeTitle(range.start, range.end, view)}</h3>
          </div>

          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between 2xl:justify-end">
            <ViewSwitcher value={view} onChange={(nextView) => setView(nextView)} />
            <Legend />
          </div>
        </div>
        <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-white/28">
          {availability.length} livres · {appointments.length} eventos · {unavailable.length} indisponibilidades
        </p>
        {googleWarning ? (
          <p className="mt-3 rounded-2xl border border-amber-300/15 bg-amber-300/10 px-3 py-2 text-xs leading-5 text-amber-100/75">
            {googleWarning}
          </p>
        ) : null}
      </section>

      <div className="grid gap-7 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="overflow-hidden rounded-[30px] border border-white/[0.07] bg-[#050505] shadow-[0_30px_120px_rgba(0,0,0,0.36)]">
          {isLoading ? (
            <div className="flex h-[620px] items-center justify-center">
              <Loader2 className="animate-spin text-white/20" size={34} />
            </div>
          ) : view === "list" ? (
            <AgendaListView
              days={range.days}
              eventsByDay={eventsByDay}
              slotsByDay={slotsByDay}
              blocksByDay={blocksByDay}
              onSelectDay={selectDay}
              onCreate={openCreate}
              onEventClick={setDetails}
            />
          ) : (
            <CalendarBoard
              view={view}
              days={range.days}
              anchor={anchor}
              today={today}
              selectedDay={selectedDay}
              eventsByDay={eventsByDay}
              slotsByDay={slotsByDay}
              blocksByDay={blocksByDay}
              onSelectDay={selectDay}
              onCreate={openCreate}
              onEventClick={setDetails}
            />
          )}
        </section>

        <AgendaDayPanel
          day={selectedDay}
          events={selectedDayData.events}
          slots={selectedDayData.slots}
          blocks={selectedDayData.blocks}
          onCreate={openCreate}
          onAvailability={openAvailabilityForDay}
          onEventClick={setDetails}
        />
      </div>

      <CreateDialog mode={dialogMode} draft={draft} setDraft={setDraft} onClose={() => setDialogMode(null)} onSave={saveDraft} isSaving={isSaving} />
      <DetailsDialog appointment={details} onClose={() => setDetails(null)} onStatus={updateStatus} onCancel={cancelAppointment} onRemove={removeAppointment} />
      <AvailabilityDialog
        open={availabilityDialogOpen}
        draft={availabilityDraft}
        setDraft={setAvailabilityDraft}
        rules={availabilityRules}
        overrides={availabilityOverrides}
        onClose={() => setAvailabilityDialogOpen(false)}
        onSave={saveAvailability}
        onEditRule={editRule}
        onEditOverride={editOverride}
        onRemove={removeAvailability}
        isSaving={isSaving}
      />
    </motion.div>
  );
};

const ViewSwitcher = ({ value, onChange }: { value: CalendarView; onChange: (view: CalendarView) => void }) => (
  <div className="grid w-full grid-cols-4 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035] p-1 sm:w-auto sm:min-w-[360px]">
    {(Object.keys(viewLabels) as CalendarView[]).map((key) => (
      <button
        key={key}
        type="button"
        onClick={() => onChange(key)}
        className={`h-10 rounded-xl px-3 text-[10px] font-black uppercase tracking-[0.14em] transition ${
          value === key ? "bg-white text-black" : "text-white/46 hover:bg-white/[0.07] hover:text-white"
        }`}
      >
        {viewLabels[key]}
      </button>
    ))}
  </div>
);

const CalendarBoard = ({
  view,
  days,
  anchor,
  today,
  selectedDay,
  eventsByDay,
  slotsByDay,
  blocksByDay,
  onSelectDay,
  onCreate,
  onEventClick,
}: {
  view: Exclude<CalendarView, "list">;
  days: Date[];
  anchor: Date;
  today: Date;
  selectedDay: Date;
  eventsByDay: Map<string, Appointment[]>;
  slotsByDay: Map<string, AvailabilitySlot[]>;
  blocksByDay: Map<string, AvailabilityBlock[]>;
  onSelectDay: (day: Date) => void;
  onCreate: (mode: "block" | "reservation", day?: Date) => void;
  onEventClick: (event: Appointment) => void;
}) => (
  <div>
    {view !== "day" ? (
      <div className="hidden grid-cols-7 border-b border-white/[0.07] bg-white/[0.025] md:grid">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((label) => (
          <div key={label} className="px-4 py-4 text-center text-[10px] font-black uppercase tracking-[0.18em] text-white/34">
            {label}
          </div>
        ))}
      </div>
    ) : null}
    <div className={`grid ${view === "day" ? "grid-cols-1" : "grid-cols-1 md:grid-cols-7"}`}>
      {days.map((day) => {
        const key = dateKey(day);
        return (
          <CalendarDayCell
            key={key}
            view={view}
            day={day}
            isToday={sameDay(day, today)}
            isSelected={sameDay(day, selectedDay)}
            isOutsideMonth={view === "month" && day.getMonth() !== anchor.getMonth()}
            events={eventsByDay.get(key) ?? []}
            slots={slotsByDay.get(key) ?? []}
            blocks={blocksByDay.get(key) ?? []}
            onSelect={() => onSelectDay(day)}
            onCreate={onCreate}
            onEventClick={onEventClick}
          />
        );
      })}
    </div>
  </div>
);

const CalendarDayCell = ({
  view,
  day,
  isToday,
  isSelected,
  isOutsideMonth,
  events,
  slots,
  blocks,
  onSelect,
  onCreate,
  onEventClick,
}: {
  view: Exclude<CalendarView, "list">;
  day: Date;
  isToday: boolean;
  isSelected: boolean;
  isOutsideMonth: boolean;
  events: Appointment[];
  slots: AvailabilitySlot[];
  blocks: AvailabilityBlock[];
  onSelect: () => void;
  onCreate: (mode: "block" | "reservation", day?: Date) => void;
  onEventClick: (event: Appointment) => void;
}) => {
  const manualBlocks = blocks.filter((block) => block.source !== "default_rule");
  const defaultBlocks = blocks.filter((block) => block.source === "default_rule");
  const compactLimit = view === "month" ? 3 : 8;
  const showDefaultOnly = events.length === 0 && slots.length === 0 && manualBlocks.length === 0 && defaultBlocks.length > 0;
  const firstDefaultBlock = defaultBlocks[0];
  const items: (
    | { kind: "event"; key: string; event: Appointment }
    | { kind: "block"; key: string; block: AvailabilityBlock }
    | { kind: "slot"; key: string; slot: AvailabilitySlot }
  )[] = [
    ...events.map((event) => ({ kind: "event" as const, key: `event-${event.id}`, event })),
    ...manualBlocks.map((block) => ({ kind: "block" as const, key: `block-${block.id}`, block })),
    ...slots.map((slot) => ({ kind: "slot" as const, key: `slot-${slot.startAt}`, slot })),
  ];
  if (showDefaultOnly && firstDefaultBlock) items.push({ kind: "block", key: `default-${firstDefaultBlock.id}`, block: firstDefaultBlock });
  const visible = items.slice(0, compactLimit);
  const remaining = Math.max(0, items.length - visible.length);
  const cellHeight = view === "month" ? "min-h-[190px]" : "min-h-[560px]";
  const cellPadding = view === "month" ? "p-3.5 lg:p-4" : "p-4 md:p-6";

  return (
    <section
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onSelect();
      }}
      className={`${cellHeight} ${cellPadding} border-b border-r border-white/[0.055] text-left outline-none transition ${
        isSelected ? "bg-[#f3bfd0]/[0.075] ring-1 ring-inset ring-[#f3bfd0]/35" : isToday ? "bg-white/[0.055]" : "bg-white/[0.018]"
      } ${isOutsideMonth ? "opacity-45" : ""} hover:bg-white/[0.04]`}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-black ${isToday ? "bg-white text-black" : "text-white"}`}>
            {day.getDate()}
          </div>
          <p className="mt-1 text-[9px] font-black uppercase tracking-[0.14em] text-white/28 md:hidden">{formatDay(day)}</p>
        </div>
        <div className="shrink-0 text-right">
          {view === "month" && isOutsideMonth ? <p className="text-[9px] font-black uppercase tracking-[0.12em] text-white/24">{formatMonthBadge(day)}</p> : null}
          {slots.length ? <p className="rounded-full border border-emerald-300/15 bg-emerald-300/10 px-2.5 py-1 text-[9px] font-black text-emerald-100">{slots.length} livres</p> : null}
        </div>
      </div>

      <div className="space-y-2">
        {visible.map((item) => {
          if (item.kind === "event") {
            return <CalendarEventPill key={item.key} event={item.event} onClick={() => onEventClick(item.event)} />;
          }
          if (item.kind === "slot") {
            return <CalendarSlotPill key={item.key} slot={item.slot} onClick={() => onCreate("reservation", new Date(item.slot.startAt))} />;
          }
          return <CalendarBlockPill key={item.key} block={item.block} />;
        })}
        {remaining ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-[10px] font-black text-white/46">
            + {remaining} {remaining === 1 ? "evento" : "eventos"}
          </div>
        ) : null}
      </div>
    </section>
  );
};

const CalendarEventPill = ({ event, onClick }: { event: Appointment; onClick: () => void }) => (
  <button
    type="button"
    title={eventDisplayTitle(event)}
    onClick={(clickEvent) => {
      clickEvent.stopPropagation();
      onClick();
    }}
    className={`grid min-h-[58px] w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-xl border px-3 py-2.5 text-left transition hover:scale-[1.01] ${statusClass[event.status]}`}
  >
    <span className="row-span-2 shrink-0 pt-0.5 text-[10px] font-black leading-4">{formatTime(event.startAt)}</span>
    <span className="min-w-0 whitespace-normal break-words text-[10px] font-black leading-4">{eventDisplayTitle(event)}</span>
    <span className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
      <span className="rounded-full border border-current/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] opacity-75">Site</span>
      <span className="rounded-full border border-current/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] opacity-75">{event.status === "TENTATIVE" ? "Pré" : statusLabel[event.status]}</span>
    </span>
  </button>
);

const CalendarSlotPill = ({ slot, onClick }: { slot: AvailabilitySlot; onClick: () => void }) => (
  <button
    type="button"
    title={`${formatTime(slot.startAt)} Disponível`}
    onClick={(clickEvent) => {
      clickEvent.stopPropagation();
      onClick();
    }}
    className="grid min-h-[58px] w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-xl border border-emerald-300/14 bg-emerald-300/[0.065] px-3 py-2.5 text-left text-emerald-100/85 transition hover:bg-emerald-300/12"
  >
    <Clock size={13} className="row-span-2 mt-0.5 shrink-0" />
    <span className="whitespace-normal break-words text-[10px] font-black leading-4">{formatTime(slot.startAt)} Disponível</span>
    <span className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
      <span className="rounded-full border border-current/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] opacity-75">Disponível</span>
    </span>
  </button>
);

const CalendarBlockPill = ({ block }: { block: AvailabilityBlock }) => (
  <div title={blockDisplayTitle(block)} className={`grid min-h-[58px] w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-xl border px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto] ${blockClass[block.source]}`}>
    <Ban size={13} className="row-span-2 mt-0.5 shrink-0" />
    <span className="min-w-0 whitespace-normal break-words text-[10px] font-black leading-4">
      {blockDisplayTitle(block)}
    </span>
    <span className="shrink-0 text-[9px] font-black leading-4 opacity-70">{formatTime(block.startAt)}</span>
    <span className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
      <span className="rounded-full border border-current/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] opacity-75">{blockSourceLabel(block)}</span>
      <span className="rounded-full border border-current/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] opacity-75">{block.statusLabel || "Bloqueado"}</span>
    </span>
  </div>
);

const AgendaListView = ({
  days,
  eventsByDay,
  slotsByDay,
  blocksByDay,
  onSelectDay,
  onCreate,
  onEventClick,
}: {
  days: Date[];
  eventsByDay: Map<string, Appointment[]>;
  slotsByDay: Map<string, AvailabilitySlot[]>;
  blocksByDay: Map<string, AvailabilityBlock[]>;
  onSelectDay: (day: Date) => void;
  onCreate: (mode: "block" | "reservation", day?: Date) => void;
  onEventClick: (event: Appointment) => void;
}) => {
  const rows = days
    .map((day) => {
      const key = dateKey(day);
      return { day, events: eventsByDay.get(key) ?? [], slots: slotsByDay.get(key) ?? [], blocks: blocksByDay.get(key) ?? [] };
    });

  return (
    <div className="divide-y divide-white/[0.06]">
      {rows.length ? rows.map((row) => (
        <section
          key={dateKey(row.day)}
          role="button"
          tabIndex={0}
          onClick={() => onSelectDay(row.day)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") onSelectDay(row.day);
          }}
          className="grid gap-5 p-5 outline-none transition hover:bg-white/[0.025] focus-visible:bg-white/[0.035] lg:grid-cols-[190px_minmax(0,1fr)] lg:p-7"
        >
          <button type="button" onClick={() => onSelectDay(row.day)} className="text-left">
            <p className="text-3xl font-black italic text-white">{visibleDateLabel(row.day)}</p>
            <p className="mt-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/32">{formatFullDate(row.day).split(",")[0]}</p>
          </button>
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {row.events.map((event) => <CalendarEventPill key={event.id} event={event} onClick={() => onEventClick(event)} />)}
            {row.slots.map((slot) => <CalendarSlotPill key={slot.startAt} slot={slot} onClick={() => onCreate("reservation", new Date(slot.startAt))} />)}
            {row.blocks.filter((block) => block.source !== "default_rule").map((block) => <CalendarBlockPill key={block.id} block={block} />)}
            {!row.events.length && !row.slots.length && !row.blocks.some((block) => block.source !== "default_rule") ? (
              <p className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3 text-sm text-white/34">Sem horários automáticos. Clique no dia para liberar horário ou criar reserva manual.</p>
            ) : null}
          </div>
        </section>
      )) : (
        <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
          <ListChecks className="text-white/18" size={38} />
          <p className="mt-4 text-sm font-black uppercase tracking-[0.16em] text-white/42">Nenhum item relevante no período.</p>
        </div>
      )}
    </div>
  );
};

const AgendaDayPanel = ({
  day,
  events,
  slots,
  blocks,
  onCreate,
  onAvailability,
  onEventClick,
}: {
  day: Date;
  events: Appointment[];
  slots: AvailabilitySlot[];
  blocks: AvailabilityBlock[];
  onCreate: (mode: "block" | "reservation", day?: Date) => void;
  onAvailability: (type: "available" | "blocked", day: Date) => void;
  onEventClick: (event: Appointment) => void;
}) => {
  const activeBlocks = blocks.filter((block) => block.source !== "default_rule");
  const defaultBlocks = blocks.filter((block) => block.source === "default_rule");
  const tentative = events.filter((event) => event.status === "TENTATIVE");
  const confirmed = events.filter((event) => event.status === "CONFIRMED" || event.status === "DONE");
  const otherEvents = events.filter((event) => !["TENTATIVE", "CONFIRMED", "DONE"].includes(event.status));
  const visibleEvents = [...tentative, ...confirmed, ...otherEvents];

  return (
    <aside className="rounded-[30px] border border-white/[0.07] bg-[#080808] p-4 shadow-[0_24px_90px_rgba(0,0,0,0.28)] md:p-5 2xl:sticky 2xl:top-5 2xl:self-start">
      <div className="rounded-[24px] border border-[#f3bfd0]/15 bg-[#f3bfd0]/[0.06] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-black">
            <CalendarDays size={19} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#f3bfd0]/80">Dia selecionado</p>
            <h3 className="mt-2 text-lg font-black uppercase italic leading-tight text-white md:text-xl 2xl:text-lg">{formatFullDate(day)}</h3>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <Metric value={String(slots.length)} label="livres" />
          <Metric value={String(tentative.length)} label="pré" />
          <Metric value={String(confirmed.length)} label="conf." />
        </div>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-3 2xl:grid-cols-1">
        <Button onClick={() => onAvailability("available", day)} variant="outline" className="h-11 rounded-2xl border-emerald-300/20 bg-emerald-300/10 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100 hover:bg-emerald-300/15">
          Liberar horário
        </Button>
        <Button onClick={() => onAvailability("blocked", day)} variant="outline" className="h-11 rounded-2xl border-[#f4c7d7]/20 bg-[#f4c7d7]/10 text-[10px] font-black uppercase tracking-[0.14em] text-[#ffd6e4] hover:bg-[#f4c7d7]/15">
          Bloquear horário
        </Button>
        <Button onClick={() => onCreate("reservation", day)} className="h-11 rounded-2xl bg-white text-[10px] font-black uppercase tracking-[0.14em] text-black hover:bg-white/90">
          Nova reserva manual
        </Button>
      </div>

      <PanelSection title="Horários disponíveis" empty="Nenhum horário livre neste dia.">
        {slots.length ? (
          <div className="grid max-h-[320px] gap-2.5 overflow-y-auto pr-1 custom-scrollbar md:grid-cols-2 2xl:max-h-[280px] 2xl:grid-cols-1">
            {slots.map((slot) => (
              <button key={slot.startAt} type="button" onClick={() => onCreate("reservation", new Date(slot.startAt))} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-300/14 bg-emerald-300/[0.065] px-4 py-3 text-left text-emerald-100 hover:bg-emerald-300/12">
                <span className="text-sm font-black">{formatTime(slot.startAt)} - {formatTime(slot.endAt)}</span>
                <span className="text-[9px] font-black uppercase tracking-[0.14em] opacity-70">Reservar</span>
              </button>
            ))}
          </div>
        ) : null}
      </PanelSection>

      <PanelSection title="Reservas e eventos" empty="Nenhuma reserva neste dia.">
        {visibleEvents.length ? (
          <div className="grid gap-2.5 md:grid-cols-2 2xl:grid-cols-1">
            {visibleEvents.map((event) => (
              <button key={event.id} type="button" title={eventDisplayTitle(event)} onClick={() => onEventClick(event)} className={`w-full rounded-2xl border px-4 py-3.5 text-left ${statusClass[event.status]}`}>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 whitespace-normal break-words text-sm font-black leading-5">{eventDisplayTitle(event)}</p>
                  <span className="shrink-0 text-[10px] font-black opacity-70">{formatTime(event.startAt)}</span>
                </div>
                <p className="mt-2 text-[10px] font-black uppercase tracking-[0.13em] opacity-70">Site · {event.status === "TENTATIVE" ? "Pré" : statusLabel[event.status]}</p>
              </button>
            ))}
          </div>
        ) : null}
      </PanelSection>

      <PanelSection title="Bloqueios e regras" empty="Sem bloqueio manual.">
        {activeBlocks.map((block) => <CalendarBlockPill key={block.id} block={block} />)}
        {!activeBlocks.length && defaultBlocks.length ? (
          defaultBlocks.map((block) => <CalendarBlockPill key={block.id} block={block} />)
        ) : null}
      </PanelSection>
    </aside>
  );
};

const PanelSection = ({ title, empty, children }: { title: string; empty: string; children: ReactNode }) => {
  const hasChildren = Children.toArray(children).length > 0;
  return (
    <section className="mt-5">
      <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/32">{title}</p>
      <div className="space-y-2">
        {hasChildren ? children : <p className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3 py-3 text-sm text-white/34">{empty}</p>}
      </div>
    </section>
  );
};

const Metric = ({ value, label }: { value: string; label: string }) => (
  <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-center">
    <p className="text-lg font-black text-white">{value}</p>
    <p className="text-[9px] font-black uppercase tracking-[0.15em] text-white/32">{label}</p>
  </div>
);

const Legend = () => (
  <div className="flex flex-wrap gap-2">
    <Badge className="rounded-full border border-emerald-300/14 bg-emerald-300/[0.065] text-emerald-100/80">Disponível</Badge>
    <Badge className={`rounded-full ${statusClass.TENTATIVE}`}>Pré-reserva</Badge>
    <Badge className={`rounded-full ${statusClass.CONFIRMED}`}>Confirmado</Badge>
    <Badge className={`rounded-full ${statusClass.BLOCKED}`}>Bloqueado</Badge>
    <Badge className={`rounded-full ${blockClass.google_calendar}`}>Google Calendar</Badge>
    <Badge className={`rounded-full ${statusClass.CANCELLED}`}>Cancelado</Badge>
  </div>
);

const CreateDialog = ({
  mode,
  draft,
  setDraft,
  onClose,
  onSave,
  isSaving,
}: {
  mode: "block" | "reservation" | null;
  draft: typeof initialDraft;
  setDraft: Dispatch<SetStateAction<typeof initialDraft>>;
  onClose: () => void;
  onSave: () => void;
  isSaving: boolean;
}) => (
  <Dialog open={Boolean(mode)} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-2xl rounded-[28px] border border-white/10 bg-[#090909] text-white">
      <DialogHeader>
        <DialogTitle>{mode === "block" ? "Novo bloqueio" : "Nova reserva manual"}</DialogTitle>
      </DialogHeader>
      <div className="grid gap-4">
        <Input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="Título" className="h-12 rounded-2xl border-white/10 bg-white/5" />
        <div className="grid gap-4 md:grid-cols-2">
          <Input type="datetime-local" value={draft.startAt} onChange={(e) => setDraft((d) => ({ ...d, startAt: e.target.value }))} className="h-12 rounded-2xl border-white/10 bg-white/5" />
          <Input type="datetime-local" value={draft.endAt} onChange={(e) => setDraft((d) => ({ ...d, endAt: e.target.value }))} className="h-12 rounded-2xl border-white/10 bg-white/5" />
        </div>
        {mode === "block" ? (
          <Input value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} placeholder="Motivo: viagem, descanso, compromisso..." className="h-12 rounded-2xl border-white/10 bg-white/5" />
        ) : (
          <>
            <Select value={draft.status} onValueChange={(value: AppointmentStatus) => setDraft((d) => ({ ...d, status: value }))}>
              <SelectTrigger className="h-12 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                <SelectItem value="TENTATIVE">Pré-reservado</SelectItem>
                <SelectItem value="CONFIRMED">Confirmado</SelectItem>
              </SelectContent>
            </Select>
            <div className="grid gap-4 md:grid-cols-2">
              <Select value={draft.linkType} onValueChange={(value: "lead" | "client") => setDraft((d) => ({ ...d, linkType: value }))}>
                <SelectTrigger className="h-12 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                  <SelectItem value="client">Cliente</SelectItem>
                  <SelectItem value="lead">Lead</SelectItem>
                </SelectContent>
              </Select>
              <Input value={draft.linkId} onChange={(e) => setDraft((d) => ({ ...d, linkId: e.target.value }))} placeholder="ID do cliente/lead" className="h-12 rounded-2xl border-white/10 bg-white/5" />
            </div>
          </>
        )}
        <Input value={draft.location} onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))} placeholder="Local, se houver" className="h-12 rounded-2xl border-white/10 bg-white/5" />
        <Textarea value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} placeholder="Observações internas" className="min-h-28 rounded-2xl border-white/10 bg-white/5" />
        <Button onClick={onSave} disabled={isSaving || !draft.startAt} className="h-12 rounded-2xl bg-white text-black hover:bg-white/90">
          {isSaving ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}
          Salvar
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);

const DetailsDialog = ({
  appointment,
  onClose,
  onStatus,
  onCancel,
  onRemove,
}: {
  appointment: Appointment | null;
  onClose: () => void;
  onStatus: (appointment: Appointment, status: AppointmentStatus) => void;
  onCancel: (appointment: Appointment) => void;
  onRemove: (appointment: Appointment) => void;
}) => (
  <Dialog open={Boolean(appointment)} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-xl rounded-[28px] border border-white/10 bg-[#090909] text-white">
      {appointment ? (
        <>
          <DialogHeader>
            <DialogTitle>{eventDisplayTitle(appointment)}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className={`rounded-2xl border p-4 ${statusClass[appointment.status]}`}>
              <p className="text-[10px] font-black uppercase tracking-[0.18em] opacity-70">{statusLabel[appointment.status]}</p>
              <p className="mt-2 text-sm font-black">{new Date(appointment.startAt).toLocaleString("pt-BR")}</p>
              <p className="mt-1 text-xs opacity-70">Origem: {appointment.workflow?.origin || "manual"}</p>
            </div>
            <Info label="Cliente" value={appointment.client ? `#${appointment.client.id} · ${appointment.client.name}` : appointment.lead ? `Lead #${appointment.lead.id} · ${appointment.lead.name}` : "Sem vínculo"} />
            <Info label="Contrato" value={appointment.workflow?.contract ? `#${appointment.workflow.contract.id} · ${appointment.workflow.contract.status} · ${appointment.workflow.contract.signedAt ? "assinado" : "não assinado"}` : "Sem contrato vinculado"} />
            <Info
              label="Pagamento"
              value={appointment.workflow?.contract?.paymentNotApplicable ? "Não aplicável a Ensaio de Portfólio" : appointment.workflow?.payment ? `#${appointment.workflow.payment.id} · ${appointment.workflow.payment.status}` : "Sem pagamento vinculado"}
            />
            <Info label="Local" value={appointment.location || "Não informado"} />
            <Info label="Observações" value={appointment.notes || "Sem observações"} />
            <Info
              label="Google Calendar"
              value={
                appointment.googleCalendarEventId
                  ? `Sincronizado · ${appointment.googleCalendarId || "primary"} · ${appointment.googleCalendarEventId}`
                  : appointment.googleCalendarSyncStatus === "PENDING"
                    ? `Data confirmada no site, mas ainda não sincronizada com Google Calendar.\n${appointment.googleCalendarLastError || ""}`.trim()
                    : "Sem evento Google vinculado"
              }
            />
            <div className="grid gap-3 md:grid-cols-2">
              <Select value={appointment.status} onValueChange={(value: AppointmentStatus) => onStatus(appointment, value)}>
                <SelectTrigger className="h-11 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                  <SelectItem value="TENTATIVE">Pré-reservado</SelectItem>
                  <SelectItem value="CONFIRMED">Confirmado</SelectItem>
                  <SelectItem value="BLOCKED">Bloqueado</SelectItem>
                  <SelectItem value="CANCELLED">Cancelado</SelectItem>
                  <SelectItem value="DONE">Concluído</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <AdminRecordActions
              actions={[
                {
                  label: "Cancelar",
                  title: "Cancelar agendamento?",
                  description: "O registro será mantido como cancelado para preservar o histórico da agenda.",
                  disabled: appointment.status === "CANCELLED" || appointment.status === "BLOCKED",
                  disabledReason: "Bloqueio manual pode ser removido; evento já cancelado não precisa nova ação.",
                  onConfirm: () => onCancel(appointment),
                },
                {
                  label: appointment.status === "BLOCKED" ? "Remover bloqueio" : "Excluir",
                  title: appointment.status === "BLOCKED" ? "Remover bloqueio manual?" : "Excluir agendamento?",
                  description: appointment.status === "BLOCKED" ? "O bloqueio manual será removido da agenda." : "Somente pré-reservas/tentativas podem ser excluídas. Confirmados devem ser cancelados.",
                  confirmText: appointment.status === "BLOCKED" ? undefined : "EXCLUIR",
                  tone: appointment.status === "BLOCKED" ? "default" : "danger",
                  disabled: appointment.status === "CONFIRMED" || appointment.status === "DONE",
                  disabledReason: "Agendamento confirmado/concluído deve ser cancelado, não excluído.",
                  onConfirm: () => onRemove(appointment),
                },
              ]}
            />
            <p className="rounded-2xl border border-amber-300/15 bg-amber-300/10 p-4 text-xs leading-6 text-amber-100/70">
              {appointment.workflow?.contract?.paymentNotApplicable
                ? "Confirmar exige contrato assinado. Pagamento contratual não se aplica a Ensaio de Portfólio."
                : "Confirmar exige contrato assinado e pagamento confirmado. O backend bloqueia qualquer tentativa fora da regra."}
            </p>
          </div>
        </>
      ) : null}
    </DialogContent>
  </Dialog>
);

const AvailabilityDialog = ({
  open,
  draft,
  setDraft,
  rules,
  overrides,
  onClose,
  onSave,
  onEditRule,
  onEditOverride,
  onRemove,
  isSaving,
}: {
  open: boolean;
  draft: typeof initialAvailabilityDraft;
  setDraft: Dispatch<SetStateAction<typeof initialAvailabilityDraft>>;
  rules: AvailabilityRule[];
  overrides: AvailabilityOverride[];
  onClose: () => void;
  onSave: () => void;
  onEditRule: (rule: AvailabilityRule) => void;
  onEditOverride: (override: AvailabilityOverride) => void;
  onRemove: (kind: "rule" | "override", id: number) => void;
  isSaving: boolean;
}) => (
  <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
    <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto rounded-[28px] border border-white/10 bg-[#090909] text-white custom-scrollbar">
      <DialogHeader>
        <DialogTitle>Regras reais de disponibilidade</DialogTitle>
      </DialogHeader>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="rounded-[24px] border border-white/8 bg-white/[0.03] p-4">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">
            {draft.id ? "Editar" : "Criar"} {draft.kind === "rule" ? "regra recorrente" : "exceção de data"}
          </p>
          <div className="mt-4 grid gap-3">
            <Select value={draft.kind} onValueChange={(value: "rule" | "override") => setDraft((d) => ({ ...d, kind: value, id: null }))}>
              <SelectTrigger className="h-12 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                <SelectItem value="override">Exceção de data</SelectItem>
                <SelectItem value="rule">Regra recorrente</SelectItem>
              </SelectContent>
            </Select>

            {draft.kind === "rule" ? (
              <Select value={draft.weekday} onValueChange={(value) => setDraft((d) => ({ ...d, weekday: value }))}>
                <SelectTrigger className="h-12 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                  {weekdayLabels.map((label, index) => <SelectItem key={label} value={String(index)}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : (
              <Input type="date" value={draft.date} onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} className="h-12 rounded-2xl border-white/10 bg-white/5" />
            )}

            <div className="grid grid-cols-2 gap-3">
              <Input inputMode="numeric" placeholder="00:00" value={draft.startTime} onChange={(e) => setDraft((d) => ({ ...d, startTime: e.target.value }))} className="h-12 rounded-2xl border-white/10 bg-white/5" />
              <Input inputMode="numeric" placeholder="24:00" value={draft.endTime} onChange={(e) => setDraft((d) => ({ ...d, endTime: e.target.value }))} className="h-12 rounded-2xl border-white/10 bg-white/5" />
            </div>

            <Select value={draft.type} onValueChange={(value: "available" | "blocked") => setDraft((d) => ({ ...d, type: value }))}>
              <SelectTrigger className="h-12 rounded-2xl border-white/10 bg-white/5"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-2xl border border-white/10 bg-[#0c0c0c] text-white">
                <SelectItem value="available">Disponibilidade especial</SelectItem>
                <SelectItem value="blocked">Bloqueado</SelectItem>
              </SelectContent>
            </Select>

            {draft.kind === "override" && draft.type === "available" ? (
              <label className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-sm font-black text-white">Mostrar para cliente</span>
                  <span className="mt-1 block text-xs leading-5 text-white/42">Desligado mantém o horário visível só no admin.</span>
                </span>
                <Switch checked={draft.clientVisible} onCheckedChange={(checked) => setDraft((d) => ({ ...d, clientVisible: checked }))} />
              </label>
            ) : null}

            <Input
              value={draft.kind === "rule" ? draft.label : draft.reason}
              onChange={(e) => setDraft((d) => d.kind === "rule" ? { ...d, label: e.target.value } : { ...d, reason: e.target.value })}
              placeholder={draft.kind === "rule" ? "Label da regra recorrente" : "Motivo da exceção"}
              className="h-12 rounded-2xl border-white/10 bg-white/5"
            />

            <Button onClick={onSave} disabled={isSaving} className="h-12 rounded-2xl bg-white text-black hover:bg-white/90">
              {isSaving ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}
              Salvar disponibilidade
            </Button>
          </div>
        </section>

        <section className="grid gap-4">
          <div className="rounded-[24px] border border-white/8 bg-white/[0.03] p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Regras recorrentes</p>
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1 custom-scrollbar">
              {rules.map((rule) => (
                <AvailabilityRow
                  key={rule.id}
                  title={`${weekdayLabels[rule.weekday]} · ${rule.startTime}-${rule.endTime}`}
                  subtitle={`${rule.type === "available" ? "Disponível" : "Bloqueado"} · ${rule.label || "sem label"}`}
                  onEdit={() => onEditRule(rule)}
                  onRemove={() => onRemove("rule", rule.id)}
                />
              ))}
            </div>
          </div>

          <div className="rounded-[24px] border border-white/8 bg-white/[0.03] p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">Exceções do período</p>
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1 custom-scrollbar">
              {overrides.length ? overrides.map((override) => (
                <AvailabilityRow
                  key={override.id}
                  title={`${String(override.date).slice(0, 10)} · ${override.startTime}-${override.endTime}`}
                  subtitle={`${override.type === "available" ? "Disponibilidade especial" : "Bloqueado"} · ${isInternalAvailability(override) ? "só admin" : "cliente"} · ${displayAvailabilityReason(override.reason) || "sem motivo"}`}
                  onEdit={() => onEditOverride(override)}
                  onRemove={() => onRemove("override", override.id)}
                />
              )) : <p className="py-5 text-center text-sm text-white/30">Nenhuma exceção neste período.</p>}
            </div>
          </div>
        </section>
      </div>
    </DialogContent>
  </Dialog>
);

const AvailabilityRow = ({ title, subtitle, onEdit, onRemove }: { title: string; subtitle: string; onEdit: () => void; onRemove: () => void }) => (
  <div className="grid gap-3 rounded-2xl border border-white/8 bg-black/20 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
    <div className="min-w-0">
      <p className="truncate text-sm font-black text-white">{title}</p>
      <p className="mt-1 truncate text-xs text-white/40">{subtitle}</p>
    </div>
    <div className="flex gap-2">
      <Button type="button" onClick={onEdit} variant="outline" className="h-9 rounded-xl border-white/10 bg-white/5 px-3 text-white hover:bg-white/10">
        Editar
      </Button>
      <Button type="button" onClick={onRemove} variant="outline" className="h-9 rounded-xl border-red-400/20 bg-red-400/10 px-3 text-red-100 hover:bg-red-400/15">
        <Trash2 size={14} />
      </Button>
    </div>
  </div>
);

const Info = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/30">{label}</p>
    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/68">{value}</p>
  </div>
);

export default AgendaManager;
