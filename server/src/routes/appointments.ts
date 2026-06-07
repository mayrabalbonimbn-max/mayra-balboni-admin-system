import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { blockAppointmentConfirmation, canConfirmAppointment, recordActivityEvent } from '../services/workflow.js';
import { createAutomationTaskIfEnabled } from '../services/automation.js';
import { isPortfolioSessionContract } from '../services/portfolioSession.js';
import { notifyAppointmentDate } from '../services/emailNotifications.js';
import { ensureAppointmentPdf } from '../services/documents.js';
import { consumeGoogleCalendarWarning, listGoogleCalendarAdminBlocks, syncConfirmedAppointmentToGoogleCalendar } from '../services/googleCalendar.js';
import {
  defaultEndFor,
  displayAvailabilityReason,
  generateAvailabilityBlocks,
  generateAvailabilitySlots,
  getAvailabilityContext,
  hasAppointmentConflict,
  hasScheduleConflict,
  isAvailabilityType,
  markInternalAvailabilityReason,
  normalizeRange,
  parseDateInput,
  saoPauloDateKey,
  timeToMinutes,
} from '../services/scheduling.js';

const router = express.Router();

const allowedAppointmentStatuses = ['TENTATIVE', 'CONFIRMED', 'BLOCKED', 'CANCELLED', 'DONE'] as const;
type AppointmentStatusValue = (typeof allowedAppointmentStatuses)[number];

const parseAppointmentStatus = (value: any): AppointmentStatusValue | undefined => {
  if (!value || typeof value !== 'string') return;
  const upper = value.toUpperCase();
  if ((allowedAppointmentStatuses as readonly string[]).includes(upper)) return upper as AppointmentStatusValue;
  return;
};

const publicAppointmentInclude = {
  lead: { select: { id: true, name: true, email: true, phone: true, status: true } },
  client: { select: { id: true, name: true, email: true, phone: true } },
};

const appointmentOrigin = (appointment: any) => {
  if (appointment.status === 'BLOCKED') return 'admin_block';
  const notes = String(appointment.notes || '').toLowerCase();
  if (notes.includes('portal do cliente')) return 'cliente';
  return 'admin_manual';
};

const appointmentWorkflowDetails = async (appointment: any) => {
  const OR = [];
  if (typeof appointment.leadId === 'number') OR.push({ leadId: appointment.leadId });
  if (typeof appointment.clientId === 'number') OR.push({ clientId: appointment.clientId });
  if (!OR.length) return { origin: appointmentOrigin(appointment), contract: null, payment: null };

  const contracts = await prisma.contract.findMany({
    where: { OR } as any,
    include: { payments: { orderBy: { createdAt: 'desc' } }, quote: { include: { lead: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 20,
  } as any);
  const contract =
    (contracts ?? []).find((item: any) => item.signedAt && (isPortfolioSessionContract(item) || (item.payments ?? []).some((payment: any) => payment.status === 'PAID'))) ??
    (contracts ?? []).find((item: any) => isPortfolioSessionContract(item)) ??
    (contracts ?? [])[0] ??
    null;
  const paidPayment = (contract?.payments ?? []).find((payment: any) => payment.status === 'PAID') ?? null;
  const latestPayment = paidPayment ?? (contract?.payments ?? [])[0] ?? null;
  const portfolioSession = isPortfolioSessionContract(contract);
  return {
    origin: appointmentOrigin(appointment),
    contract: contract
      ? {
          id: contract.id,
          status: contract.status,
          signedAt: contract.signedAt,
          quoteId: contract.quoteId,
          contractType: portfolioSession ? 'PORTFOLIO_SESSION_CONTRACT' : null,
          paymentNotApplicable: portfolioSession,
        }
      : null,
    payment: latestPayment
      ? {
          id: latestPayment.id,
          status: latestPayment.status,
          amountCents: latestPayment.amountCents,
          paidAt: latestPayment.paidAt,
        }
      : null,
  };
};

const attachPublicRelations = async (appointment: any) => {
  if (!appointment) return null;
  const [lead, client] = await Promise.all([
    typeof appointment.leadId === 'number'
      ? prisma.lead.findUnique({
          where: { id: appointment.leadId },
          select: { id: true, name: true, email: true, phone: true, status: true },
        } as any)
      : null,
    typeof appointment.clientId === 'number'
      ? prisma.client.findUnique({
          where: { id: appointment.clientId },
          select: { id: true, name: true, email: true, phone: true },
        } as any)
      : null,
  ]);
  return { ...appointment, lead, client };
};

const serializeAppointment = async (appointment: any) => ({
  ...appointment,
  workflow: await appointmentWorkflowDetails(appointment),
});

const fetchAppointmentRaw = async (id: number) => {
  const rows = await prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "Appointment"
      WHERE id = $1
      LIMIT 1
    `,
    id,
  );
  return rows[0] ?? null;
};

const fetchAppointmentWithRelations = async (id: number) => attachPublicRelations(await fetchAppointmentRaw(id));

const cleanTime = (value: any) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{2}:\d{2}$/.test(trimmed) && trimmed !== '24:00') return null;
  return timeToMinutes(trimmed) === null ? null : trimmed;
};

const cleanDateKey = (value: any) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
};

const validateAvailabilityPayload = (body: any, recurring: boolean) => {
  const startTime = cleanTime(body?.startTime);
  const endTime = cleanTime(body?.endTime);
  const type = body?.type;
  if (!startTime || !endTime) return { error: 'Informe startTime e endTime no formato HH:mm.' };
  const startMinutes = timeToMinutes(startTime);
  const endMinutes = timeToMinutes(endTime);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return { error: 'Horário final deve ser maior que o inicial.' };
  if (!isAvailabilityType(type)) return { error: 'type deve ser available ou blocked.' };
  const clientVisible = body?.clientVisible !== false && body?.publiclyAvailable !== false && body?.internalOnly !== true;
  if (recurring) {
    const weekday = Number(body?.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return { error: 'weekday deve ser 0 a 6.' };
    return { weekday, startTime, endTime, type, label: typeof body?.label === 'string' ? body.label.trim() || null : null, clientVisible };
  }
  const date = cleanDateKey(body?.date);
  if (!date) return { error: 'Informe date no formato YYYY-MM-DD.' };
  const reasonText = typeof body?.reason === 'string' ? body.reason.trim() || null : null;
  return {
    date,
    startTime,
    endTime,
    type,
    reason: type === 'available' && !clientVisible ? markInternalAvailabilityReason(reasonText) : reasonText,
    clientVisible,
  };
};

const scheduleConflictMessage = async (start: Date, end: Date, excludeId?: number | null) => {
  if (await hasAppointmentConflict(prisma, start, end, excludeId)) {
    return 'Este horário conflita com uma reserva, confirmação ou bloqueio interno da agenda.';
  }
  const googleConflict = await hasScheduleConflict(prisma, start, end, excludeId);
  if (googleConflict) return 'Este horário conflita com Google Calendar ou outro bloqueio externo.';
  return null;
};

router.get('/availability-rules', authenticateToken, async (_req, res) => {
  try {
    const rules = await prisma.$queryRawUnsafe(
      `SELECT * FROM "AvailabilityRule" ORDER BY weekday ASC, "startTime" ASC, id ASC`,
    );
    res.json({ rules });
  } catch (error) {
    console.error('List availability rules error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/availability-rules', authenticateToken, async (req, res) => {
  const parsed = validateAvailabilityPayload(req.body, true);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        INSERT INTO "AvailabilityRule" (weekday, "startTime", "endTime", type, "isRecurring", label, "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, TRUE, $5, NOW(), NOW())
        RETURNING *
      `,
      parsed.weekday,
      parsed.startTime,
      parsed.endTime,
      parsed.type,
      parsed.label,
    );
    await recordActivityEvent(prisma, {
      type: parsed.type === 'available' ? 'AVAILABILITY_RULE_AVAILABLE_CREATED' : 'AVAILABILITY_RULE_BLOCKED_CREATED',
      data: { ruleId: rows[0].id, weekday: parsed.weekday, startTime: parsed.startTime, endTime: parsed.endTime, type: parsed.type },
    });
    res.json({ rule: rows[0] });
  } catch (error) {
    console.error('Create availability rule error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/availability-rules/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const parsed = validateAvailabilityPayload(req.body, true);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        UPDATE "AvailabilityRule"
        SET weekday = $1, "startTime" = $2, "endTime" = $3, type = $4, label = $5, "updatedAt" = NOW()
        WHERE id = $6
        RETURNING *
      `,
      parsed.weekday,
      parsed.startTime,
      parsed.endTime,
      parsed.type,
      parsed.label,
      id,
    );
    if (!rows[0]) return res.status(404).json({ message: 'Regra não encontrada.' });
    await recordActivityEvent(prisma, {
      type: 'AVAILABILITY_RULE_UPDATED',
      data: { ruleId: id, weekday: parsed.weekday, startTime: parsed.startTime, endTime: parsed.endTime, type: parsed.type },
    });
    res.json({ rule: rows[0] });
  } catch (error) {
    console.error('Update availability rule error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/availability-rules/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    await prisma.$executeRawUnsafe(`DELETE FROM "AvailabilityRule" WHERE id = $1`, id);
    await recordActivityEvent(prisma, { type: 'AVAILABILITY_RULE_REMOVED', data: { ruleId: id } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete availability rule error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/availability-overrides', authenticateToken, async (req, res) => {
  const { start, end } = normalizeRange(req.query.start, req.query.end, 45);
  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        SELECT *
        FROM "AvailabilityOverride"
        WHERE date >= $1::date AND date <= $2::date
        ORDER BY date ASC, "startTime" ASC, id ASC
      `,
      saoPauloDateKey(start),
      saoPauloDateKey(end),
    );
    res.json({ overrides: rows });
  } catch (error) {
    console.error('List availability overrides error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/availability-overrides', authenticateToken, async (req, res) => {
  const parsed = validateAvailabilityPayload(req.body, false);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        INSERT INTO "AvailabilityOverride" (date, "startTime", "endTime", type, reason, "createdByAdmin", "createdAt", "updatedAt")
        VALUES ($1::date, $2, $3, $4, $5, TRUE, NOW(), NOW())
        RETURNING *
      `,
      parsed.date,
      parsed.startTime,
      parsed.endTime,
      parsed.type,
      parsed.reason,
    );
    await recordActivityEvent(prisma, {
      type: parsed.type === 'available' ? 'AVAILABILITY_OVERRIDE_AVAILABLE_CREATED' : 'AVAILABILITY_OVERRIDE_BLOCKED_CREATED',
      data: { overrideId: rows[0].id, date: parsed.date, startTime: parsed.startTime, endTime: parsed.endTime, type: parsed.type },
    });
    res.json({ override: rows[0] });
  } catch (error) {
    console.error('Create availability override error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/availability-overrides/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  const parsed = validateAvailabilityPayload(req.body, false);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        UPDATE "AvailabilityOverride"
        SET date = $1::date, "startTime" = $2, "endTime" = $3, type = $4, reason = $5, "updatedAt" = NOW()
        WHERE id = $6
        RETURNING *
      `,
      parsed.date,
      parsed.startTime,
      parsed.endTime,
      parsed.type,
      parsed.reason,
      id,
    );
    if (!rows[0]) return res.status(404).json({ message: 'Exceção não encontrada.' });
    await recordActivityEvent(prisma, {
      type: 'AVAILABILITY_OVERRIDE_UPDATED',
      data: { overrideId: id, date: parsed.date, startTime: parsed.startTime, endTime: parsed.endTime, type: parsed.type },
    });
    res.json({ override: rows[0] });
  } catch (error) {
    console.error('Update availability override error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/availability-overrides/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    await prisma.$executeRawUnsafe(`DELETE FROM "AvailabilityOverride" WHERE id = $1`, id);
    await recordActivityEvent(prisma, { type: 'AVAILABILITY_OVERRIDE_REMOVED', data: { overrideId: id } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete availability override error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/', authenticateToken, async (req, res) => {
  const { start, end } = normalizeRange(req.query.start ?? req.query.from, req.query.end ?? req.query.to, 45);
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';
  consumeGoogleCalendarWarning();

  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        SELECT *
        FROM "Appointment"
        WHERE "startAt" <= $2
          AND ("endAt" IS NULL OR "endAt" >= $1)
          ${includeArchived ? '' : `AND status <> 'CANCELLED'::"AppointmentStatus"`}
        ORDER BY "startAt" ASC
        LIMIT 500
      `,
      start,
      end,
    );
    const appointments = await Promise.all(rows.map(attachPublicRelations));
    const [availability, availabilityContext] = await Promise.all([
      generateAvailabilitySlots(prisma, start, end, { includeInternalOverrides: true }),
      getAvailabilityContext(prisma, start, end),
    ]);
    const localUnavailable = generateAvailabilityBlocks(start, end, availabilityContext.rules, availabilityContext.overrides);
    let googleUnavailable: any[] = [];
    try {
      googleUnavailable = await listGoogleCalendarAdminBlocks(prisma, start, end);
    } catch (googleError) {
      console.warn('Google Calendar warning while listing appointments:', { message: googleError instanceof Error ? googleError.message : 'unknown_error' });
    }
    const unavailable = [...localUnavailable, ...googleUnavailable];
    const googleWarning = consumeGoogleCalendarWarning();

    res.json({
      appointments: await Promise.all(appointments.map(serializeAppointment)),
      availability,
      unavailable,
      availabilityRules: availabilityContext.rules,
      availabilityOverrides: availabilityContext.overrides,
      warnings: googleWarning ? [{ source: 'google_calendar', message: googleWarning }] : [],
    });
  } catch (error) {
    console.error('List appointments error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, async (req, res) => {
  const { title, startAt, endAt, location, status, notes, leadId, clientId, allDay, reason } = req.body ?? {};

  const start = parseDateInput(startAt);
  if (!start) return res.status(400).json({ message: 'startAt inválido.' });

  const requestedStatus = parseAppointmentStatus(status) ?? 'TENTATIVE';
  const end = defaultEndFor(start, parseDateInput(endAt), Boolean(allDay));
  if (end && end.getTime() < start.getTime()) {
    return res.status(400).json({ message: 'endAt não pode ser menor que startAt.' });
  }

  const parsedLeadId = typeof leadId === 'number' ? leadId : null;
  const parsedClientId = typeof clientId === 'number' ? clientId : null;
  const appointmentTitle =
    typeof title === 'string' && title.trim()
      ? title.trim()
      : requestedStatus === 'BLOCKED'
        ? `Bloqueio${typeof reason === 'string' && reason.trim() ? ` - ${reason.trim()}` : ''}`
        : 'Reserva manual';

  try {
    if (['TENTATIVE', 'CONFIRMED', 'BLOCKED'].includes(requestedStatus)) {
      const conflictMessage = await scheduleConflictMessage(start, end);
      if (conflictMessage) return res.status(409).json({ message: conflictMessage });
    }

    const appointment = await prisma.$transaction(async (tx: any) => {
      const noteText = [typeof reason === 'string' && reason.trim() ? `Motivo: ${reason.trim()}` : '', typeof notes === 'string' && notes.trim() ? notes.trim() : '']
        .filter(Boolean)
        .join('\n') || null;
      const created =
        requestedStatus === 'BLOCKED'
          ? (
              await tx.$queryRawUnsafe(
                `
                  INSERT INTO "Appointment" (title, "startAt", "endAt", location, status, notes, "leadId", "clientId", "createdAt", "updatedAt")
                  VALUES ($1, $2, $3, $4, $5::"AppointmentStatus", $6, $7, $8, NOW(), NOW())
                  RETURNING *
                `,
                appointmentTitle,
                start,
                end,
                typeof location === 'string' && location.trim() ? location.trim() : null,
                requestedStatus,
                noteText,
                parsedLeadId,
                parsedClientId,
              )
            )[0]
          : await tx.appointment.create({
              data: {
                title: appointmentTitle,
                startAt: start,
                endAt: end,
                location: typeof location === 'string' && location.trim() ? location.trim() : null,
                status: requestedStatus === 'CONFIRMED' ? 'TENTATIVE' : requestedStatus,
                notes: noteText,
                leadId: parsedLeadId,
                clientId: parsedClientId,
              },
              include: publicAppointmentInclude,
            });

      await recordActivityEvent(tx, {
        type:
          requestedStatus === 'BLOCKED'
            ? 'APPOINTMENT_BLOCKED_BY_ADMIN'
            : 'APPOINTMENT_TENTATIVE_CREATED_BY_ADMIN',
        leadId: created.leadId ?? null,
        clientId: created.clientId ?? null,
        data: {
          appointmentId: created.id,
          status: created.status,
          startAt: created.startAt,
          endAt: created.endAt,
          origin: requestedStatus === 'BLOCKED' ? 'admin_block' : 'admin_manual',
        },
      });

      if (requestedStatus === 'CONFIRMED') {
        const check = await canConfirmAppointment(tx, created);
        if (check.allowed) {
          const portfolioSession = isPortfolioSessionContract(check.contract);
          const confirmed = await tx.appointment.update({
            where: { id: created.id },
            data: { status: 'CONFIRMED' },
            include: publicAppointmentInclude,
          });
          await recordActivityEvent(tx, {
            type: portfolioSession ? 'PORTFOLIO_SESSION_APPOINTMENT_CONFIRMED' : 'APPOINTMENT_CONFIRMED_BY_WORKFLOW',
            leadId: confirmed.leadId ?? null,
            clientId: confirmed.clientId ?? null,
            data: {
              appointmentId: confirmed.id,
              contractId: check.contract?.id ?? null,
              trigger: 'appointment_create',
              paymentRequirement: portfolioSession ? 'NOT_APPLICABLE' : 'PAID',
              confirmationRule: portfolioSession ? 'SIGNED_CONTRACT_ONLY' : 'SIGNED_CONTRACT_AND_PAID_PAYMENT',
            },
          });
          return confirmed;
        }

        await blockAppointmentConfirmation(tx, created, check.reason, { trigger: 'appointment_create' });
      }

      return created;
    });

    try {
      if (appointment.status !== 'BLOCKED' && appointment.status !== 'CANCELLED') {
        await createAutomationTaskIfEnabled(prisma, 'APPOINTMENT_REMINDER_TASKS', {
            kind: 'REMINDER',
            dueAt: start,
            title: `Confirmar agendamento: ${appointment.title}`,
            body: `Enviar mensagem de confirmação para ${appointment.lead?.name || appointment.client?.name}`,
            leadId: parsedLeadId,
            clientId: parsedClientId,
            metadata: { appointmentId: appointment.id, reminder: 'same_time' },
        });
        await createAutomationTaskIfEnabled(prisma, 'APPOINTMENT_REMINDER_TASKS', {
            kind: 'REMINDER',
            dueAt: new Date(start.getTime() - 24 * 60 * 60 * 1000),
            title: `Lembrete de 24h: ${appointment.title}`,
            body: `Lembrar ${appointment.lead?.name || appointment.client?.name} do compromisso amanhã`,
            leadId: parsedLeadId,
            clientId: parsedClientId,
            metadata: { appointmentId: appointment.id, reminder: '24h_before' },
        });
      }
    } catch (e) {
      console.error('Error creating automation tasks for appointment:', e);
    }

    let fullAppointment = await fetchAppointmentWithRelations(appointment.id);
    if ((fullAppointment ?? appointment).status === 'TENTATIVE' || (fullAppointment ?? appointment).status === 'CONFIRMED') {
      await ensureAppointmentPdf(prisma, fullAppointment ?? appointment, (fullAppointment ?? appointment).status === 'CONFIRMED');
    }
    await notifyAppointmentDate(prisma, fullAppointment ?? appointment);
    if ((fullAppointment ?? appointment).status === 'CONFIRMED') {
      await syncConfirmedAppointmentToGoogleCalendar(prisma, fullAppointment ?? appointment);
      fullAppointment = await fetchAppointmentWithRelations(appointment.id);
    }
    res.json({ appointment: await serializeAppointment(fullAppointment ?? (await attachPublicRelations(appointment))) });
  } catch (error) {
    console.error('Create appointment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { title, startAt, endAt, location, status, notes, leadId, clientId } = req.body ?? {};

  const start = startAt !== undefined ? parseDateInput(startAt) : null;
  if (startAt !== undefined && !start) return res.status(400).json({ message: 'startAt inválido.' });

  const end = endAt !== undefined ? parseDateInput(endAt) : null;
  if (endAt !== undefined && endAt !== null && !end) return res.status(400).json({ message: 'endAt inválido.' });

  if (start && end && end.getTime() < start.getTime()) {
    return res.status(400).json({ message: 'endAt não pode ser menor que startAt.' });
  }

  try {
    const requestedStatus = parseAppointmentStatus(status);
    const existingForConflict = await fetchAppointmentRaw(id);
    if (!existingForConflict) return res.status(404).json({ message: 'Agendamento não encontrado.' });
    const nextStart = start ?? existingForConflict.startAt;
    const nextEnd = endAt !== undefined ? defaultEndFor(nextStart, end, false) : defaultEndFor(nextStart, existingForConflict.endAt, false);
    const nextStatus = requestedStatus ?? existingForConflict.status;
    if (['TENTATIVE', 'CONFIRMED', 'BLOCKED'].includes(nextStatus)) {
      const conflictMessage = await scheduleConflictMessage(nextStart, nextEnd, id);
      if (conflictMessage) return res.status(409).json({ message: conflictMessage });
    }

    if (requestedStatus === 'CONFIRMED') {
      const candidate = {
        ...existingForConflict,
        ...(leadId !== undefined ? { leadId: typeof leadId === 'number' ? leadId : null } : {}),
        ...(clientId !== undefined ? { clientId: typeof clientId === 'number' ? clientId : null } : {}),
      };
      const check = await canConfirmAppointment(prisma, candidate);
      if (!check.allowed) {
        await blockAppointmentConfirmation(prisma, candidate, check.reason, { trigger: 'appointment_patch' });
        return res.status(409).json({
          message: 'Esta data só pode ser confirmada após contrato assinado e pagamento confirmado.',
          reason: check.reason,
        });
      }
    }

    const appointment =
      nextStatus === 'BLOCKED' || existingForConflict.status === 'BLOCKED'
        ? (
            await prisma.$queryRawUnsafe(
              `
                UPDATE "Appointment"
                SET title = $1,
                    "startAt" = $2,
                    "endAt" = $3,
                    location = $4,
                    status = $5::"AppointmentStatus",
                    notes = $6,
                    "leadId" = $7,
                    "clientId" = $8,
                    "updatedAt" = NOW()
                WHERE id = $9
                RETURNING *
              `,
              typeof title === 'string' ? title.trim() : existingForConflict.title,
              startAt !== undefined ? start : existingForConflict.startAt,
              endAt !== undefined ? end : existingForConflict.endAt,
              typeof location === 'string' ? location.trim() || null : existingForConflict.location,
              nextStatus,
              typeof notes === 'string' ? notes.trim() || null : existingForConflict.notes,
              leadId !== undefined ? (typeof leadId === 'number' ? leadId : null) : existingForConflict.leadId,
              clientId !== undefined ? (typeof clientId === 'number' ? clientId : null) : existingForConflict.clientId,
              id,
            )
          )[0]
        : await prisma.appointment.update({
            where: { id },
            data: {
              ...(typeof title === 'string' ? { title: title.trim() } : {}),
              ...(startAt !== undefined ? { startAt: start } : {}),
              ...(endAt !== undefined ? { endAt: end } : {}),
              ...(typeof location === 'string' ? { location: location.trim() || null } : {}),
              ...(status ? { status: requestedStatus ?? undefined } : {}),
              ...(typeof notes === 'string' ? { notes: notes.trim() || null } : {}),
              ...(leadId !== undefined ? { leadId: typeof leadId === 'number' ? leadId : null } : {}),
              ...(clientId !== undefined ? { clientId: typeof clientId === 'number' ? clientId : null } : {}),
            },
            include: publicAppointmentInclude,
          });

    if (appointment.status === 'CANCELLED') {
      await recordActivityEvent(prisma, {
        type: 'APPOINTMENT_CANCELLED',
        leadId: appointment.leadId ?? null,
        clientId: appointment.clientId ?? null,
        data: { appointmentId: appointment.id, startAt: appointment.startAt },
      });
    }

    let fullAppointment = await fetchAppointmentWithRelations(appointment.id);
    if (appointment.status === 'TENTATIVE' || appointment.status === 'CONFIRMED') {
      await ensureAppointmentPdf(prisma, fullAppointment ?? appointment, appointment.status === 'CONFIRMED');
      await notifyAppointmentDate(prisma, fullAppointment ?? appointment);
    }
    if (appointment.status === 'CONFIRMED') {
      await syncConfirmedAppointmentToGoogleCalendar(prisma, fullAppointment ?? appointment);
      fullAppointment = await fetchAppointmentWithRelations(appointment.id);
    }
    res.json({ appointment: await serializeAppointment(fullAppointment ?? (await attachPublicRelations(appointment))) });
  } catch (error) {
    console.error('Update appointment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/cancel', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const existing = await fetchAppointmentRaw(id);
    if (!existing) return res.status(404).json({ message: 'Agendamento não encontrado.' });
    const appointment = await prisma.appointment.update({
      where: { id },
      data: { status: 'CANCELLED', notes: typeof req.body?.reason === 'string' && req.body.reason.trim() ? `${existing.notes || ''}\nCancelado: ${req.body.reason.trim()}`.trim() : existing.notes },
      include: publicAppointmentInclude,
    } as any);
    await recordActivityEvent(prisma, {
      type: 'APPOINTMENT_CANCELLED',
      leadId: appointment.leadId ?? null,
      clientId: appointment.clientId ?? null,
      data: { appointmentId: appointment.id, previousStatus: existing.status, startAt: appointment.startAt },
    });
    res.json({ appointment: await serializeAppointment(appointment) });
  } catch (error) {
    console.error('Cancel appointment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const appointment = await fetchAppointmentRaw(id);
    if (!appointment) return res.status(404).json({ message: 'Agendamento não encontrado.' });
    if (appointment.status === 'CONFIRMED' || appointment.status === 'DONE') {
      return res.status(409).json({ message: 'Agendamento confirmado/concluído deve ser cancelado, não excluído.' });
    }
    if (appointment.status !== 'BLOCKED' && req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    await prisma.$executeRawUnsafe(`DELETE FROM "Appointment" WHERE id = $1`, id);
    await recordActivityEvent(prisma, {
      type: appointment.status === 'BLOCKED' ? 'APPOINTMENT_BLOCK_REMOVED' : 'APPOINTMENT_CANCELLED',
      leadId: appointment.leadId ?? null,
      clientId: appointment.clientId ?? null,
      data: { appointmentId: appointment.id, status: appointment.status, startAt: appointment.startAt },
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete appointment error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
