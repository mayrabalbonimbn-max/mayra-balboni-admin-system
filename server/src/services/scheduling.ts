import { hasGoogleCalendarConflict, listGoogleCalendarBusyBlocks } from './googleCalendar.js';

type PrismaLike = any;

export const blockingAppointmentStatuses = ['TENTATIVE', 'CONFIRMED', 'BLOCKED'] as const;

export const defaultSlotHours = [10, 12, 15, 17, 19, 20];
export const defaultSlotDurationMinutes = 120;
const SAO_PAULO_UTC_OFFSET_HOURS = 3;

export type AvailabilityType = 'available' | 'blocked';

export type AvailabilityRuleRow = {
  id: number;
  weekday: number;
  startTime: string;
  endTime: string;
  type: AvailabilityType;
  isRecurring: boolean;
  label: string | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type AvailabilityOverrideRow = {
  id: number;
  date: Date | string;
  startTime: string;
  endTime: string;
  type: AvailabilityType;
  reason: string | null;
  createdByAdmin: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

const INTERNAL_AVAILABILITY_PREFIX = '[internal] ';

export const markInternalAvailabilityReason = (reason: string | null | undefined) => {
  const text = String(reason || '').trim();
  return text.startsWith(INTERNAL_AVAILABILITY_PREFIX) ? text : `${INTERNAL_AVAILABILITY_PREFIX}${text}`.trim();
};

export const isInternalAvailabilityOverride = (override: Pick<AvailabilityOverrideRow, 'type' | 'reason'>) =>
  override.type === 'available' && String(override.reason || '').trim().startsWith(INTERNAL_AVAILABILITY_PREFIX);

export const displayAvailabilityReason = (reason: string | null | undefined) =>
  String(reason || '').trim().replace(INTERNAL_AVAILABILITY_PREFIX, '').trim() || null;

export type AvailabilityBlock = {
  id: string;
  startAt: string;
  endAt: string;
  date: string;
  type: 'blocked';
  source: 'default_rule' | 'rule' | 'override' | 'google_calendar';
  label: string;
  reason: string | null;
};

export const parseDateInput = (value: any): Date | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
};

export const normalizeRange = (startValue: any, endValue: any, fallbackDays = 60) => {
  const start = parseDateInput(startValue) ?? new Date();
  start.setHours(0, 0, 0, 0);
  const end = parseDateInput(endValue) ?? new Date(start.getTime() + fallbackDays * 24 * 60 * 60 * 1000);
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

export const defaultEndFor = (start: Date, end: Date | null, allDay = false) => {
  if (end) return end;
  if (allDay) {
    const next = new Date(start);
    next.setHours(23, 59, 59, 999);
    return next;
  }
  return new Date(start.getTime() + defaultSlotDurationMinutes * 60 * 1000);
};

export const rangesOverlap = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) =>
  aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();

export const timeToMinutes = (value: string) => {
  const [hourRaw, minuteRaw = '0'] = String(value || '').split(':');
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return Math.max(0, Math.min(24 * 60, hour * 60 + minute));
};

export const isAvailabilityType = (value: any): value is AvailabilityType => value === 'available' || value === 'blocked';

const pad = (value: number) => String(value).padStart(2, '0');

const dateKeyFromParts = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

export const saoPauloDateKey = (date: Date | string) => {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};

const parseDateKey = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return { year, month, day };
};

export const addDateKeyDays = (dateKey: string, days: number) => {
  const { year, month, day } = parseDateKey(dateKey);
  const next = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0, 0));
  return dateKeyFromParts(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
};

const dateKeyWeekday = (dateKey: string) => {
  const { year, month, day } = parseDateKey(dateKey);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0)).getUTCDay();
};

const isDefaultWorkingWeekday = (weekday: number) => weekday >= 1 && weekday <= 4;

export const dateTimeInSaoPaulo = (dateKey: string, time: string) => {
  const { year, month, day } = parseDateKey(dateKey);
  const minutes = timeToMinutes(time) ?? 0;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return new Date(Date.UTC(year, month - 1, day, hour + SAO_PAULO_UTC_OFFSET_HOURS, minute, 0, 0));
};

export const getBlockingAppointments = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  excludeId?: number | null,
) => {
  return prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "Appointment"
      WHERE status::text IN ('TENTATIVE', 'CONFIRMED', 'BLOCKED')
        AND "startAt" < $2
        AND ("endAt" IS NULL OR "endAt" > $1)
        AND ($3::int IS NULL OR id <> $3::int)
      ORDER BY "startAt" ASC
    `,
    start,
    end,
    excludeId ?? null,
  );
};

export const listAvailabilityRules = (prisma: PrismaLike) =>
  prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "AvailabilityRule"
      ORDER BY weekday ASC, "startTime" ASC, id ASC
    `,
  );

export const listAvailabilityOverrides = (prisma: PrismaLike, start: Date, end: Date) =>
  prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "AvailabilityOverride"
      WHERE date >= $1::date AND date <= $2::date
      ORDER BY date ASC, "startTime" ASC, id ASC
    `,
    saoPauloDateKey(start),
    saoPauloDateKey(end),
  );

const rowOverlapsSlot = (row: { startTime: string; endTime: string }, slotStartMinutes: number, slotEndMinutes: number) => {
  const rowStart = timeToMinutes(row.startTime);
  const rowEnd = timeToMinutes(row.endTime);
  if (rowStart === null || rowEnd === null) return false;
  return slotStartMinutes < rowEnd && rowStart < slotEndMinutes;
};

const rowToRange = (dateKey: string, row: { startTime: string; endTime: string }) => ({
  startAt: dateTimeInSaoPaulo(dateKey, row.startTime),
  endAt: dateTimeInSaoPaulo(dateKey, row.endTime),
});

const isDefaultRule = (row: AvailabilityRuleRow) =>
  row.type === 'blocked' && (
    (row.weekday >= 1 && row.weekday <= 4 && row.startTime === '00:00' && row.endTime === '15:00') ||
    (row.startTime === '22:00' && row.endTime === '24:00')
  );

const getRulesForDay = (rules: AvailabilityRuleRow[], weekday: number) => rules.filter((rule) => rule.weekday === weekday && rule.isRecurring);
export const availabilityOverrideDateKey = (overrideDate: Date | string) => {
  if (typeof overrideDate === 'string') return overrideDate.slice(0, 10);
  return overrideDate.toISOString().slice(0, 10);
};
const getOverridesForDay = (overrides: AvailabilityOverrideRow[], dateKey: string) =>
  overrides.filter((override) => availabilityOverrideDateKey(override.date) === dateKey);

const availableOverrideOrRuleOverlaps = (
  rules: AvailabilityRuleRow[],
  overrides: AvailabilityOverrideRow[],
  slotStartMinutes: number,
  slotEndMinutes: number,
) =>
  [...rules.filter((rule) => rule.type === 'available'), ...overrides.filter((override) => override.type === 'available')]
    .some((row) => rowOverlapsSlot(row, slotStartMinutes, slotEndMinutes));

const blockedOverrideOverlaps = (overrides: AvailabilityOverrideRow[], slotStartMinutes: number, slotEndMinutes: number) =>
  overrides.some((override) => override.type === 'blocked' && rowOverlapsSlot(override, slotStartMinutes, slotEndMinutes));

const recurringBlockOverlaps = (rules: AvailabilityRuleRow[], slotStartMinutes: number, slotEndMinutes: number) =>
  rules.some((rule) => rule.type === 'blocked' && rowOverlapsSlot(rule, slotStartMinutes, slotEndMinutes));

export const getAvailabilityContext = async (prisma: PrismaLike, start: Date, end: Date) => {
  const [rules, overrides] = await Promise.all([
    listAvailabilityRules(prisma),
    listAvailabilityOverrides(prisma, start, end),
  ]);
  return { rules: rules as AvailabilityRuleRow[], overrides: overrides as AvailabilityOverrideRow[] };
};

export const isTimeAvailable = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  excludeAppointmentId?: number | null,
) => {
  if (start.getTime() <= Date.now()) return false;
  const appointmentConflict = await hasAppointmentConflict(prisma, start, end, excludeAppointmentId);
  if (appointmentConflict) return false;
  const googleConflict = await hasGoogleCalendarConflict(prisma, start, end);
  if (googleConflict) return false;

  const { rules, overrides } = await getAvailabilityContext(prisma, start, end);
  const dateKey = saoPauloDateKey(start);
  const weekday = dateKeyWeekday(dateKey);
  const dayRules = getRulesForDay(rules, weekday);
  const dayOverrides = getOverridesForDay(overrides, dateKey);
  const slotStartMinutes = timeToMinutes(new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(start)) ?? 0;
  const slotEndMinutes = slotStartMinutes + Math.round((end.getTime() - start.getTime()) / 60000);

  if (blockedOverrideOverlaps(dayOverrides, slotStartMinutes, slotEndMinutes)) return false;
  if (availableOverrideOrRuleOverlaps(dayRules, dayOverrides, slotStartMinutes, slotEndMinutes)) return true;
  if (!isDefaultWorkingWeekday(weekday)) return false;
  return !recurringBlockOverlaps(dayRules, slotStartMinutes, slotEndMinutes);
};

export const hasAppointmentConflict = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  excludeId?: number | null,
) => {
  const candidates = await getBlockingAppointments(prisma, start, end, excludeId);
  return candidates.some((appointment: any) => {
    const candidateEnd = appointment.endAt ? new Date(appointment.endAt) : defaultEndFor(new Date(appointment.startAt), null);
    return rangesOverlap(start, end, new Date(appointment.startAt), candidateEnd);
  });
};

export const hasScheduleConflict = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  excludeId?: number | null,
) => {
  if (await hasAppointmentConflict(prisma, start, end, excludeId)) return true;
  return hasGoogleCalendarConflict(prisma, start, end);
};

export const generateAvailabilityBlocks = (
  start: Date,
  end: Date,
  rules: AvailabilityRuleRow[],
  overrides: AvailabilityOverrideRow[],
) => {
  const blocks: AvailabilityBlock[] = [];
  let dateKey = saoPauloDateKey(start);
  const endKey = saoPauloDateKey(end);

  while (dateKey <= endKey) {
    const weekday = dateKeyWeekday(dateKey);
    const dayRules = getRulesForDay(rules, weekday);
    const dayOverrides = getOverridesForDay(overrides, dateKey);
    const availableRows = [...dayRules.filter((rule) => rule.type === 'available'), ...dayOverrides.filter((override) => override.type === 'available')];

    if (!isDefaultWorkingWeekday(weekday) && !availableRows.length) {
      const range = rowToRange(dateKey, { startTime: '00:00', endTime: '24:00' });
      blocks.push({
        id: `default-weekend-${dateKey}`,
        startAt: range.startAt.toISOString(),
        endAt: range.endAt.toISOString(),
        date: dateKey,
        type: 'blocked',
        source: 'default_rule',
        label: 'Fora da disponibilidade padrao',
        reason: 'Atendimento padrao de segunda a quinta',
      });
    }

    for (const rule of dayRules.filter((item) => item.type === 'blocked')) {
      const startMinutes = timeToMinutes(rule.startTime) ?? 0;
      const endMinutes = timeToMinutes(rule.endTime) ?? 0;
      if (availableRows.some((row) => rowOverlapsSlot(row, startMinutes, endMinutes))) continue;
      const range = rowToRange(dateKey, rule);
      blocks.push({
        id: `rule-${rule.id}-${dateKey}`,
        startAt: range.startAt.toISOString(),
        endAt: range.endAt.toISOString(),
        date: dateKey,
        type: 'blocked',
        source: isDefaultRule(rule) ? 'default_rule' : 'rule',
        label: rule.label || 'Bloqueio recorrente',
        reason: rule.label || null,
      });
    }

    for (const override of dayOverrides.filter((item) => item.type === 'blocked')) {
      const range = rowToRange(dateKey, override);
      blocks.push({
        id: `override-${override.id}`,
        startAt: range.startAt.toISOString(),
        endAt: range.endAt.toISOString(),
        date: dateKey,
        type: 'blocked',
        source: 'override',
        label: displayAvailabilityReason(override.reason) || 'Bloqueio manual',
        reason: displayAvailabilityReason(override.reason),
      });
    }

    dateKey = addDateKeyDays(dateKey, 1);
  }

  return blocks;
};

export const generateAvailabilitySlots = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  options: { excludeAppointmentId?: number | null; includeInternalOverrides?: boolean } = {},
) => {
  const now = new Date();
  const [blocking, context] = await Promise.all([
    getBlockingAppointments(prisma, start, end, options.excludeAppointmentId ?? null),
    getAvailabilityContext(prisma, start, end),
  ]);
  const googleBusy = await listGoogleCalendarBusyBlocks(prisma, start, end);
  const { rules, overrides } = context;

  const slots: Array<{ startAt: string; endAt: string; date: string; label: string }> = [];
  const seenSlots = new Set<string>();
  let dateKey = saoPauloDateKey(start);
  const endKey = saoPauloDateKey(end);

  while (dateKey <= endKey) {
    const weekday = dateKeyWeekday(dateKey);
    const dayRules = getRulesForDay(rules, weekday);
    const dayOverrides = getOverridesForDay(overrides, dateKey);
    const visibleDayOverrides = options.includeInternalOverrides ? dayOverrides : dayOverrides.filter((override) => !isInternalAvailabilityOverride(override));
    const dayCandidateMinutes = new Set(defaultSlotHours.map((hour) => hour * 60));
    for (const row of [...dayRules, ...visibleDayOverrides].filter((item) => item.type === 'available')) {
      const minutes = timeToMinutes(row.startTime);
      if (minutes !== null) dayCandidateMinutes.add(minutes);
    }

    const pushAvailableSlot = (slotStart: Date, slotEnd: Date) => {
      const key = slotStart.toISOString();
      if (seenSlots.has(key)) return;
      seenSlots.add(key);
      slots.push({
        startAt: slotStart.toISOString(),
        endAt: slotEnd.toISOString(),
        date: dateKey,
        label: slotStart.toLocaleString('pt-BR', {
          weekday: 'short',
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'America/Sao_Paulo',
        }),
      });
    };

    const hasBlockingAppointment = (slotStart: Date, slotEnd: Date) =>
      blocking.some((appointment: any) => {
        const appointmentStart = new Date(appointment.startAt);
        const appointmentEnd = appointment.endAt ? new Date(appointment.endAt) : defaultEndFor(appointmentStart, null);
        return rangesOverlap(slotStart, slotEnd, appointmentStart, appointmentEnd);
      });

    const hasGoogleBusyBlock = (slotStart: Date, slotEnd: Date) =>
      googleBusy.some((block) =>
        rangesOverlap(slotStart, slotEnd, new Date(block.startAt), new Date(block.endAt)),
      );

    for (const override of visibleDayOverrides.filter((item) => item.type === 'available')) {
      const overrideStartMinutes = timeToMinutes(override.startTime);
      const overrideEndMinutes = timeToMinutes(override.endTime);
      if (overrideStartMinutes === null || overrideEndMinutes === null || overrideEndMinutes <= overrideStartMinutes) continue;
      const manualRange = rowToRange(dateKey, override);
      if (manualRange.startAt.getTime() <= now.getTime()) continue;
      if (manualRange.startAt.getTime() < start.getTime() || manualRange.startAt.getTime() > end.getTime()) continue;
      if (hasBlockingAppointment(manualRange.startAt, manualRange.endAt)) continue;
      if (hasGoogleBusyBlock(manualRange.startAt, manualRange.endAt)) continue;
      if (blockedOverrideOverlaps(visibleDayOverrides, overrideStartMinutes, overrideEndMinutes)) continue;
      pushAvailableSlot(manualRange.startAt, manualRange.endAt);
    }

    for (const startMinutes of Array.from(dayCandidateMinutes).sort((a, b) => a - b)) {
      const slotEndMinutes = startMinutes + defaultSlotDurationMinutes;
      if (slotEndMinutes > 22 * 60) continue;
      const slotStart = dateTimeInSaoPaulo(dateKey, `${pad(Math.floor(startMinutes / 60))}:${pad(startMinutes % 60)}`);
      const slotEnd = new Date(slotStart.getTime() + defaultSlotDurationMinutes * 60 * 1000);
      if (slotStart.getTime() <= now.getTime()) continue;
      if (slotStart.getTime() < start.getTime() || slotStart.getTime() > end.getTime()) continue;

      if (hasBlockingAppointment(slotStart, slotEnd)) continue;
      if (hasGoogleBusyBlock(slotStart, slotEnd)) continue;

      if (blockedOverrideOverlaps(visibleDayOverrides, startMinutes, slotEndMinutes)) continue;
      const hasAvailableException = availableOverrideOrRuleOverlaps(dayRules, visibleDayOverrides, startMinutes, slotEndMinutes);
      if (!hasAvailableException && !isDefaultWorkingWeekday(weekday)) continue;
      if (!hasAvailableException && recurringBlockOverlaps(dayRules, startMinutes, slotEndMinutes)) continue;

      pushAvailableSlot(slotStart, slotEnd);
    }
    dateKey = addDateKeyDays(dateKey, 1);
  }

  return slots;
};
