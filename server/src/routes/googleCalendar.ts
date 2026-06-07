import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  buildGoogleCalendarAuthUrl,
  createGoogleCalendarTestEvent,
  disconnectGoogleCalendar,
  exchangeGoogleCalendarCode,
  getGoogleCalendarConfig,
  getGoogleCalendarStatus,
  getStoredGoogleCalendars,
  listGoogleCalendarBusyBlocks,
  refreshGoogleCalendarList,
  sanitizeGoogleCalendarError,
  updateGoogleCalendarSelection,
  validateGoogleOAuthState,
} from '../services/googleCalendar.js';
import { normalizeRange } from '../services/scheduling.js';

const router = express.Router();

const adminRedirectPath = (status: string) => `/admin/settings/google-calendar?googleCalendar=${encodeURIComponent(status)}`;

router.get('/status', authenticateToken, async (_req, res) => {
  try {
    const [status, calendars] = await Promise.all([
      getGoogleCalendarStatus(prisma),
      getStoredGoogleCalendars(prisma).catch(() => []),
    ]);
    res.json({ status: { ...status, calendars } });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.get('/calendars', authenticateToken, async (_req, res) => {
  try {
    res.json({ calendars: await getStoredGoogleCalendars(prisma) });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.post('/calendars/refresh', authenticateToken, async (_req, res) => {
  try {
    res.json({ calendars: await refreshGoogleCalendarList(prisma) });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.patch('/calendars/:calendarId', authenticateToken, async (req, res) => {
  const calendarId = typeof req.params.calendarId === 'string' ? req.params.calendarId : '';
  if (!calendarId) return res.status(400).json({ message: 'calendarId inválido.' });
  try {
    const payload = {
      ...(typeof req.body?.blockAvailability === 'boolean' ? { blockAvailability: req.body.blockAvailability } : {}),
      ...(typeof req.body?.showInAdmin === 'boolean' ? { showInAdmin: req.body.showInAdmin } : {}),
      ...(typeof req.body?.createEventsTarget === 'boolean' ? { createEventsTarget: req.body.createEventsTarget } : {}),
    };
    res.json({ calendars: await updateGoogleCalendarSelection(prisma, calendarId, payload) });
  } catch (error) {
    res.status(400).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.get('/connect', authenticateToken, async (_req, res) => {
  try {
    res.json({ authUrl: buildGoogleCalendarAuthUrl() });
  } catch (error) {
    const config = getGoogleCalendarConfig();
    res.status(config.enabled ? 400 : 409).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.get('/oauth/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (!code || !validateGoogleOAuthState(state)) {
    return res.redirect(adminRedirectPath('invalid_state'));
  }

  try {
    await exchangeGoogleCalendarCode(prisma, code);
    res.redirect(adminRedirectPath('connected'));
  } catch (error) {
    console.error('Google Calendar OAuth callback error:', { message: sanitizeGoogleCalendarError(error) });
    res.redirect(adminRedirectPath('error'));
  }
});

router.post('/disconnect', authenticateToken, async (_req, res) => {
  try {
    await disconnectGoogleCalendar(prisma);
    const [status, calendars] = await Promise.all([
      getGoogleCalendarStatus(prisma),
      getStoredGoogleCalendars(prisma).catch(() => []),
    ]);
    res.json({ ok: true, status: { ...status, calendars } });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.post('/test-read', authenticateToken, async (req, res) => {
  const { start, end } = normalizeRange(req.body?.start, req.body?.end, 14);
  try {
    const busy = await listGoogleCalendarBusyBlocks(prisma, start, end);
    res.json({ start: start.toISOString(), end: end.toISOString(), busy });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

router.post('/test-event', authenticateToken, async (req, res) => {
  if (req.body?.confirmation !== 'CRIAR_EVENTO_TESTE') {
    return res.status(400).json({ message: 'Confirme com CRIAR_EVENTO_TESTE para criar um evento real de teste.' });
  }

  try {
    const event = await createGoogleCalendarTestEvent(prisma);
    res.json({ event });
  } catch (error) {
    res.status(500).json({ message: sanitizeGoogleCalendarError(error) });
  }
});

export default router;
