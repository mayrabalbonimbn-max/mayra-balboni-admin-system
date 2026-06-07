import crypto from 'crypto';

type PrismaLike = any;

export type GoogleBusyBlock = {
  id: string;
  startAt: string;
  endAt: string;
  date: string;
  type: 'blocked';
  source: 'google_calendar';
  label: string;
  reason: string | null;
  eventId?: string | null;
  calendarId?: string | null;
  calendarSummary?: string | null;
  accessRole?: string | null;
  sourceLabel?: string;
  statusLabel?: string;
};

export type GoogleCalendarSelectionRow = {
  calendarId: string;
  summary: string;
  accessRole: string;
  primary: boolean;
  blockAvailability: boolean;
  showInAdmin: boolean;
  createEventsTarget: boolean;
  lastSeenAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_API_BASE = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.events',
];

const enabledValues = new Set(['1', 'true', 'yes', 'on']);

export const googleCalendarScopes = GOOGLE_SCOPES;
const GOOGLE_CALENDAR_UNAVAILABLE_WARNING = 'Google Calendar indisponível. Agenda interna carregada.';
let lastGoogleCalendarWarning: string | null = null;

const setGoogleCalendarWarning = (error?: any) => {
  lastGoogleCalendarWarning = GOOGLE_CALENDAR_UNAVAILABLE_WARNING;
  if (error) {
    console.warn('Google Calendar warning:', { message: sanitizeGoogleCalendarError(error) });
  }
};

export const consumeGoogleCalendarWarning = () => {
  const warning = lastGoogleCalendarWarning;
  lastGoogleCalendarWarning = null;
  return warning;
};

let storageEnsured = false;

const ensureGoogleCalendarStorage = async (prisma: PrismaLike) => {
  if (storageEnsured) return;
  await prisma.$executeRawUnsafe(`ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "googleCalendarId" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "googleCalendarEventId" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "googleCalendarSyncedAt" TIMESTAMP(3)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "googleCalendarSyncStatus" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "googleCalendarLastError" TEXT`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Appointment_googleCalendarSyncStatus_idx" ON "Appointment"("googleCalendarSyncStatus")`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "GoogleCalendarConnection" (
      "id" INTEGER NOT NULL DEFAULT 1,
      "calendarId" TEXT NOT NULL DEFAULT 'primary',
      "accessTokenEncrypted" TEXT,
      "refreshTokenEncrypted" TEXT,
      scope TEXT,
      "tokenType" TEXT,
      "expiryDate" TIMESTAMP(3),
      "connectedAt" TIMESTAMP(3),
      "disconnectedAt" TIMESTAMP(3),
      "lastReadAt" TIMESTAMP(3),
      "lastWriteAt" TIMESTAMP(3),
      "lastError" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "GoogleCalendarConnection_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "GoogleCalendarConnection_singleton" CHECK ("id" = 1)
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "GoogleCalendarSelection" (
      "calendarId" TEXT NOT NULL,
      "summary" TEXT NOT NULL,
      "accessRole" TEXT NOT NULL,
      "primary" BOOLEAN NOT NULL DEFAULT false,
      "blockAvailability" BOOLEAN NOT NULL DEFAULT false,
      "showInAdmin" BOOLEAN NOT NULL DEFAULT false,
      "createEventsTarget" BOOLEAN NOT NULL DEFAULT false,
      "lastSeenAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "GoogleCalendarSelection_pkey" PRIMARY KEY ("calendarId")
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_blockAvailability_idx" ON "GoogleCalendarSelection"("blockAvailability")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_showInAdmin_idx" ON "GoogleCalendarSelection"("showInAdmin")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_createEventsTarget_idx" ON "GoogleCalendarSelection"("createEventsTarget")`);
  storageEnsured = true;
};

const recordGoogleActivity = async (
  prisma: PrismaLike,
  input: { type: string; leadId?: number | null; clientId?: number | null; data?: Record<string, any> | null },
) => {
  const { recordActivityEvent } = await import('./workflow.js');
  return recordActivityEvent(prisma, input);
};

export const isGoogleCalendarEnabled = () => enabledValues.has(String(process.env.GOOGLE_CALENDAR_ENABLED || '').toLowerCase());
export const isGoogleCalendarMultiEnabled = () => enabledValues.has(String(process.env.GOOGLE_CALENDAR_MULTI_ENABLED || '').toLowerCase());

export const getGoogleCalendarConfig = () => ({
  enabled: isGoogleCalendarEnabled(),
  multiEnabled: isGoogleCalendarMultiEnabled(),
  clientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
  redirectUri: process.env.GOOGLE_REDIRECT_URI?.trim() || '',
  calendarId: process.env.GOOGLE_CALENDAR_ID?.trim() || 'primary',
});

export const sanitizeGoogleCalendarError = (error: any) => {
  const message =
    error?.googleMessage ||
    error?.message ||
    error?.error_description ||
    error?.error ||
    'Falha ao sincronizar com Google Calendar.';
  return String(message)
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[access_token]')
    .replace(/1\/\/[A-Za-z0-9._-]+/g, '[refresh_token]')
    .slice(0, 500);
};

const base64Url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

const cryptoSecret = () => {
  const raw = [process.env.JWT_SECRET, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_CLIENT_ID]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(':');
  if (!raw) throw new Error('GOOGLE_CALENDAR_CRYPTO_SECRET_MISSING');
  return raw;
};

const encryptionKey = () => crypto.createHash('sha256').update(cryptoSecret()).digest();

const encryptToken = (token: string | null | undefined) => {
  if (!token) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64url')).join('.');
};

const decryptToken = (payload: string | null | undefined) => {
  if (!payload) return null;
  const [ivRaw, tagRaw, encryptedRaw] = payload.split('.');
  if (!ivRaw || !tagRaw || !encryptedRaw) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivRaw, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedRaw, 'base64url')), decipher.final()]).toString('utf8');
};

export const createGoogleOAuthState = () => {
  const issuedAt = Date.now();
  const nonce = crypto.randomBytes(12).toString('base64url');
  const payload = base64Url(JSON.stringify({ issuedAt, nonce }));
  const signature = crypto.createHmac('sha256', cryptoSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
};

export const validateGoogleOAuthState = (state: any) => {
  try {
    if (typeof state !== 'string' || !state.includes('.')) return false;
    const [payload, signature] = state.split('.');
    const expected = crypto.createHmac('sha256', cryptoSecret()).update(payload).digest('base64url');
    if (signature.length !== expected.length) return false;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(decoded.issuedAt) && Date.now() - decoded.issuedAt < 15 * 60 * 1000;
  } catch {
    return false;
  }
};

export const buildGoogleCalendarAuthUrl = () => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled) throw new Error('GOOGLE_CALENDAR_DISABLED');
  if (!config.clientId || !config.clientSecret || !config.redirectUri) throw new Error('GOOGLE_CALENDAR_CONFIG_INCOMPLETE');

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: createGoogleOAuthState(),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
};

const fetchGoogleJson = async (url: string, init: RequestInit) => {
  const response = await fetch(url, init);
  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const error: any = new Error('GOOGLE_API_ERROR');
    error.status = response.status;
    error.googleMessage = json?.error?.message || json?.error_description || json?.error || response.statusText;
    throw error;
  }
  return json;
};

const fetchConnection = async (prisma: PrismaLike) => {
  await ensureGoogleCalendarStorage(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "GoogleCalendarConnection"
      WHERE id = 1
      LIMIT 1
    `,
  );
  return rows[0] ?? null;
};

export const getGoogleCalendarStatus = async (prisma: PrismaLike) => {
  const config = getGoogleCalendarConfig();
  const connection = config.enabled ? await fetchConnection(prisma).catch(() => null) : null;
  const connected = Boolean(connection?.refreshTokenEncrypted && !connection?.disconnectedAt);
  return {
    enabled: config.enabled,
    configured: Boolean(config.clientId && config.clientSecret && config.redirectUri),
    connected,
    multiEnabled: config.multiEnabled,
    calendarId: connection?.calendarId || config.calendarId,
    connectedAt: connection?.connectedAt ?? null,
    disconnectedAt: connection?.disconnectedAt ?? null,
    lastReadAt: connection?.lastReadAt ?? null,
    lastWriteAt: connection?.lastWriteAt ?? null,
    lastError: connection?.lastError ?? null,
    scopes: GOOGLE_SCOPES,
  };
};

export const exchangeGoogleCalendarCode = async (prisma: PrismaLike, code: string) => {
  const config = getGoogleCalendarConfig();
  await ensureGoogleCalendarStorage(prisma);
  const token = await fetchGoogleJson(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const existing = await fetchConnection(prisma).catch(() => null);
  const refreshToken = token.refresh_token || decryptToken(existing?.refreshTokenEncrypted);
  if (!refreshToken) throw new Error('GOOGLE_REFRESH_TOKEN_MISSING');

  await prisma.$executeRawUnsafe(
    `
      INSERT INTO "GoogleCalendarConnection" (
        id, "calendarId", "accessTokenEncrypted", "refreshTokenEncrypted", scope, "tokenType", "expiryDate",
        "connectedAt", "disconnectedAt", "lastError", "createdAt", "updatedAt"
      )
      VALUES (1, $1, $2, $3, $4, $5, $6, NOW(), NULL, NULL, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET
        "calendarId" = EXCLUDED."calendarId",
        "accessTokenEncrypted" = EXCLUDED."accessTokenEncrypted",
        "refreshTokenEncrypted" = EXCLUDED."refreshTokenEncrypted",
        scope = EXCLUDED.scope,
        "tokenType" = EXCLUDED."tokenType",
        "expiryDate" = EXCLUDED."expiryDate",
        "connectedAt" = NOW(),
        "disconnectedAt" = NULL,
        "lastError" = NULL,
        "updatedAt" = NOW()
    `,
    config.calendarId,
    encryptToken(token.access_token),
    encryptToken(refreshToken),
    token.scope || GOOGLE_SCOPES.join(' '),
    token.token_type || 'Bearer',
    token.expires_in ? new Date(Date.now() + Number(token.expires_in) * 1000) : null,
  );

  await recordGoogleActivity(prisma, {
    type: 'GOOGLE_CALENDAR_CONNECTED',
    data: { calendarId: config.calendarId, scopes: GOOGLE_SCOPES },
  });
  await refreshGoogleCalendarList(prisma).catch((error) => saveConnectionError(prisma, error));
};

const saveConnectionError = async (prisma: PrismaLike, error: any) => {
  await ensureGoogleCalendarStorage(prisma).catch(() => null);
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO "GoogleCalendarConnection" (id, "calendarId", "lastError", "createdAt", "updatedAt")
      VALUES (1, $1, $2, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET "lastError" = EXCLUDED."lastError", "updatedAt" = NOW()
    `,
    getGoogleCalendarConfig().calendarId,
    sanitizeGoogleCalendarError(error),
  ).catch(() => null);
};

const refreshAccessToken = async (prisma: PrismaLike, connection: any) => {
  const config = getGoogleCalendarConfig();
  await ensureGoogleCalendarStorage(prisma);
  const refreshToken = decryptToken(connection?.refreshTokenEncrypted);
  if (!refreshToken) throw new Error('GOOGLE_REFRESH_TOKEN_MISSING');
  const token = await fetchGoogleJson(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  await prisma.$executeRawUnsafe(
    `
      UPDATE "GoogleCalendarConnection"
      SET "accessTokenEncrypted" = $1,
          scope = COALESCE($2, scope),
          "tokenType" = COALESCE($3, "tokenType"),
          "expiryDate" = $4,
          "lastError" = NULL,
          "updatedAt" = NOW()
      WHERE id = 1
    `,
    encryptToken(token.access_token),
    token.scope || null,
    token.token_type || null,
    token.expires_in ? new Date(Date.now() + Number(token.expires_in) * 1000) : null,
  );
  return token.access_token as string;
};

const getAccessToken = async (prisma: PrismaLike) => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled) return null;
  const connection = await fetchConnection(prisma);
  if (!connection?.refreshTokenEncrypted || connection.disconnectedAt) return null;
  const expiresAt = connection.expiryDate ? new Date(connection.expiryDate).getTime() : 0;
  const existingAccessToken = decryptToken(connection.accessTokenEncrypted);
  if (existingAccessToken && expiresAt > Date.now() + 60 * 1000) return existingAccessToken;
  return refreshAccessToken(prisma, connection);
};

const googleCalendarRequest = async (prisma: PrismaLike, path: string, init: RequestInit = {}) => {
  const accessToken = await getAccessToken(prisma);
  if (!accessToken) throw new Error('GOOGLE_CALENDAR_NOT_CONNECTED');
  return fetchGoogleJson(`${GOOGLE_API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });
};

const sanitizeCalendarSummary = (value: any) =>
  String(value || 'Sem nome')
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\S+@\S+\.\S+/g, '[email]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || 'Sem nome';

const canWriteCalendar = (calendar: { accessRole?: string | null }) =>
  calendar.accessRole === 'owner' || calendar.accessRole === 'writer';

const fallbackPrimaryCalendar = (calendarId = getGoogleCalendarConfig().calendarId): GoogleCalendarSelectionRow => ({
  calendarId,
  summary: calendarId === 'primary' ? 'Agenda principal' : calendarId,
  accessRole: 'owner',
  primary: calendarId === 'primary',
  blockAvailability: true,
  showInAdmin: true,
  createEventsTarget: true,
  lastSeenAt: null,
});

const listStoredCalendars = async (prisma: PrismaLike) => {
  if (!isGoogleCalendarMultiEnabled()) return [fallbackPrimaryCalendar()];
  await ensureGoogleCalendarStorage(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `
      SELECT *
      FROM "GoogleCalendarSelection"
      ORDER BY "primary" DESC, summary ASC, "calendarId" ASC
    `,
  );
  return rows as GoogleCalendarSelectionRow[];
};

export const getStoredGoogleCalendars = listStoredCalendars;

const getBlockingCalendars = async (prisma: PrismaLike) => {
  if (!isGoogleCalendarMultiEnabled()) return [fallbackPrimaryCalendar()];
  const rows = (await listStoredCalendars(prisma)).filter((calendar) => calendar.blockAvailability);
  return rows.length ? rows : [fallbackPrimaryCalendar()];
};

const getAdminVisibleCalendars = async (prisma: PrismaLike) => {
  if (!isGoogleCalendarMultiEnabled()) return [fallbackPrimaryCalendar()];
  const rows = (await listStoredCalendars(prisma)).filter((calendar) => calendar.showInAdmin);
  return rows.length ? rows : [fallbackPrimaryCalendar()];
};

const listFreeBusyForCalendars = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
  calendars: GoogleCalendarSelectionRow[],
) => {
  if (!calendars.length) return [];
  const results = await Promise.all(calendars.map(async (calendar) => {
    try {
      const data = await googleCalendarRequest(prisma, '/freeBusy', {
        method: 'POST',
        body: JSON.stringify({
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          items: [{ id: calendar.calendarId }],
        }),
      });
      const busy = data?.calendars?.[calendar.calendarId]?.busy ?? [];
      const errors = data?.calendars?.[calendar.calendarId]?.errors ?? [];
      if (errors.length) {
        setGoogleCalendarWarning({ message: `Freebusy indisponível para ${calendar.calendarId}` });
        return [];
      }
    return busy
      .filter((item: any) => item?.start && item?.end)
      .map((item: any, index: number) => ({
        id: `google-${calendar.calendarId}-${index}-${item.start}`,
        calendarId: calendar.calendarId,
        calendarSummary: calendar.summary,
        accessRole: calendar.accessRole,
        startAt: item.start,
        endAt: item.end,
        date: dateKey(item.start),
        type: 'blocked' as const,
        source: 'google_calendar' as const,
        label: 'Ocupado no Google Calendar',
        reason: 'Bloqueio externo',
      }));
    } catch (error) {
      setGoogleCalendarWarning(error);
      return [];
    }
  }));
  return results.flat();
};

const getCreateEventsTargetCalendar = async (prisma: PrismaLike) => {
  if (!isGoogleCalendarMultiEnabled()) return fallbackPrimaryCalendar();
  const rows = await listStoredCalendars(prisma);
  return rows.find((calendar) => calendar.createEventsTarget && canWriteCalendar(calendar)) ??
    rows.find((calendar) => calendar.primary && canWriteCalendar(calendar)) ??
    fallbackPrimaryCalendar();
};

const ensureStoredCreateEventsTarget = async (prisma: PrismaLike) => {
  await prisma.$executeRawUnsafe(
    `
      UPDATE "GoogleCalendarSelection"
      SET "createEventsTarget" = true, "updatedAt" = NOW()
      WHERE "primary" = true
        AND "accessRole" IN ('owner', 'writer')
        AND NOT EXISTS (
          SELECT 1 FROM "GoogleCalendarSelection"
          WHERE "createEventsTarget" = true AND "accessRole" IN ('owner', 'writer')
        )
    `,
  );
};

export const refreshGoogleCalendarList = async (prisma: PrismaLike) => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled) return [];
  if (!config.multiEnabled) return [fallbackPrimaryCalendar(config.calendarId)];
  await ensureGoogleCalendarStorage(prisma);
  const status = await getGoogleCalendarStatus(prisma);
  if (!status.connected || !status.configured) throw new Error('GOOGLE_CALENDAR_NOT_CONNECTED');

  const data = await googleCalendarRequest(
    prisma,
    '/users/me/calendarList?showHidden=true&minAccessRole=freeBusyReader&fields=items(id,summary,accessRole,primary,deleted)',
    { method: 'GET' },
  );
  const items = (data?.items ?? []).filter((item: any) => item?.id && !item.deleted);
  for (const item of items) {
    const primary = Boolean(item.primary) || item.id === 'primary';
    const summary = sanitizeCalendarSummary(item.summary || (primary ? 'Agenda principal' : item.id));
    await prisma.$executeRawUnsafe(
      `
        INSERT INTO "GoogleCalendarSelection" (
          "calendarId", summary, "accessRole", "primary", "blockAvailability", "showInAdmin",
          "createEventsTarget", "lastSeenAt", "createdAt", "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $4, $4, $5, NOW(), NOW(), NOW())
        ON CONFLICT ("calendarId") DO UPDATE SET
          summary = EXCLUDED.summary,
          "accessRole" = EXCLUDED."accessRole",
          "primary" = EXCLUDED."primary",
          "lastSeenAt" = NOW(),
          "updatedAt" = NOW()
      `,
      item.id,
      summary,
      String(item.accessRole || 'reader'),
      primary,
      primary && (item.accessRole === 'owner' || item.accessRole === 'writer'),
    );
  }
  await prisma.$executeRawUnsafe(
    `
      UPDATE "GoogleCalendarSelection"
      SET "createEventsTarget" = false, "updatedAt" = NOW()
      WHERE "createEventsTarget" = true AND "accessRole" NOT IN ('owner', 'writer')
    `,
  );
  await ensureStoredCreateEventsTarget(prisma);
  await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarConnection" SET "lastReadAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW() WHERE id = 1`);
  return listStoredCalendars(prisma);
};

export const updateGoogleCalendarSelection = async (
  prisma: PrismaLike,
  calendarId: string,
  input: {
    blockAvailability?: boolean;
    showInAdmin?: boolean;
    createEventsTarget?: boolean;
  },
) => {
  if (!isGoogleCalendarMultiEnabled()) return [fallbackPrimaryCalendar()];
  await ensureGoogleCalendarStorage(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "GoogleCalendarSelection" WHERE "calendarId" = $1 LIMIT 1`,
    calendarId,
  );
  const existing = rows[0] as GoogleCalendarSelectionRow | undefined;
  if (!existing) throw new Error('GOOGLE_CALENDAR_NOT_FOUND');
  if (input.createEventsTarget && !canWriteCalendar(existing)) throw new Error('GOOGLE_CALENDAR_WRITE_ACCESS_REQUIRED');

  if (input.createEventsTarget === true) {
    await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarSelection" SET "createEventsTarget" = false, "updatedAt" = NOW()`);
  }

  const nextBlock = input.blockAvailability ?? existing.blockAvailability;
  const nextShow = input.showInAdmin ?? existing.showInAdmin;
  const nextTarget = input.createEventsTarget ?? existing.createEventsTarget;
  await prisma.$executeRawUnsafe(
    `
      UPDATE "GoogleCalendarSelection"
      SET "blockAvailability" = $1,
          "showInAdmin" = $2,
          "createEventsTarget" = $3,
          "updatedAt" = NOW()
      WHERE "calendarId" = $4
    `,
    nextBlock,
    nextShow,
    nextTarget,
    calendarId,
  );
  await ensureStoredCreateEventsTarget(prisma);

  await recordGoogleActivity(prisma, {
    type: 'GOOGLE_CALENDAR_SELECTION_UPDATED',
    data: { calendarId, blockAvailability: nextBlock, showInAdmin: nextShow, createEventsTarget: nextTarget },
  });

  return listStoredCalendars(prisma);
};

const dateKey = (value: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));

export const listGoogleCalendarBusyBlocks = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
): Promise<GoogleBusyBlock[]> => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled) return [];
  try {
    const status = await getGoogleCalendarStatus(prisma);
    if (!status.connected || !status.configured) return [];
    const calendars = await getBlockingCalendars(prisma);
    const busyBlocks = await listFreeBusyForCalendars(prisma, start, end, calendars);
    await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarConnection" SET "lastReadAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW() WHERE id = 1`);
    return busyBlocks;
  } catch (error) {
    setGoogleCalendarWarning(error);
    await saveConnectionError(prisma, error);
    return [];
  }
};

export const hasGoogleCalendarConflict = async (prisma: PrismaLike, start: Date, end: Date) => {
  const blocks = await listGoogleCalendarBusyBlocks(prisma, start, end);
  return blocks.some((block) => new Date(block.startAt).getTime() < end.getTime() && start.getTime() < new Date(block.endAt).getTime());
};

const safeText = (value: any, max = 160) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const sanitizeAdminEventTitle = (value: any) =>
  safeText(value, 120)
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\S+@\S+\.\S+/g, '[email]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/\s+/g, ' ')
    .trim();

const eventRangeValue = (value: any) => value?.dateTime || (value?.date ? `${value.date}T00:00:00-03:00` : null);
const blockDedupeKey = (block: Pick<GoogleBusyBlock, 'eventId' | 'calendarId' | 'startAt' | 'endAt'>) => {
  const startMinute = Math.floor(new Date(block.startAt).getTime() / 60000);
  const endMinute = Math.floor(new Date(block.endAt).getTime() / 60000);
  return `range:${block.calendarId || 'primary'}:${startMinute}:${endMinute}`;
};

const dedupeGoogleBlocks = (blocks: GoogleBusyBlock[]) => {
  const byKey = new Map<string, GoogleBusyBlock>();
  for (const block of blocks) {
    const key = blockDedupeKey(block);
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, block);
      continue;
    }
    const currentHasTitle = current.label && current.label !== 'Ocupado no Google Calendar';
    const nextHasTitle = block.label && block.label !== 'Ocupado no Google Calendar';
    if (!currentHasTitle && nextHasTitle) byKey.set(key, block);
  }
  return Array.from(byKey.values()).sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
};

export const listGoogleCalendarAdminBlocks = async (
  prisma: PrismaLike,
  start: Date,
  end: Date,
): Promise<GoogleBusyBlock[]> => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled) return [];

  try {
    const status = await getGoogleCalendarStatus(prisma);
    if (!status.connected || !status.configured) return [];

    const calendars = await getAdminVisibleCalendars(prisma);
    const params = new URLSearchParams({
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      showDeleted: 'false',
      maxResults: '2500',
      fields: 'items(id,summary,start,end,visibility,transparency,status)',
    });
    const perCalendar = await Promise.all(calendars.map(async (calendar) => {
      if (calendar.accessRole === 'freeBusyReader') {
        return [];
      }
      try {
        const encodedCalendarId = encodeURIComponent(calendar.calendarId);
        const data = await googleCalendarRequest(prisma, `/calendars/${encodedCalendarId}/events?${params.toString()}`, {
          method: 'GET',
        });
        return (data?.items ?? [])
          .filter((event: any) => event?.status !== 'cancelled' && event?.transparency !== 'transparent')
          .map((event: any) => {
            const startValue = eventRangeValue(event.start);
            const endValue = eventRangeValue(event.end);
            if (!startValue || !endValue) return null;
            const privateEvent = event.visibility === 'private';
            const summary = privateEvent ? '' : sanitizeAdminEventTitle(event.summary);
            const label = privateEvent
              ? 'Evento privado no Google Calendar'
              : summary || 'Ocupado no Google Calendar';
            return {
              id: `google-event-${calendar.calendarId}-${event.id || startValue}`,
              eventId: event.id || null,
              calendarId: calendar.calendarId,
              calendarSummary: calendar.summary,
              accessRole: calendar.accessRole,
              startAt: new Date(startValue).toISOString(),
              endAt: new Date(endValue).toISOString(),
              date: dateKey(startValue),
              type: 'blocked' as const,
              source: 'google_calendar' as const,
              sourceLabel: calendar.summary,
              statusLabel: 'Ocupado externo',
              label,
              reason: 'Google Calendar',
            };
          })
          .filter(Boolean) as GoogleBusyBlock[];
      } catch (error) {
        setGoogleCalendarWarning(error);
        return [];
      }
    }));

    await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarConnection" SET "lastReadAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW() WHERE id = 1`);

    const eventBlocks = dedupeGoogleBlocks(perCalendar.flat());
    const eventKeys = new Set(eventBlocks.map(blockDedupeKey));
    const freeBusyBlocks = (await listFreeBusyForCalendars(prisma, start, end, calendars))
      .filter((block) => !eventKeys.has(blockDedupeKey(block)))
      .map((block) => ({
        ...block,
        label: 'Ocupado no Google Calendar',
        sourceLabel: block.calendarSummary || 'Google Calendar',
        statusLabel: 'Ocupado externo',
      }));

    return dedupeGoogleBlocks([...eventBlocks, ...freeBusyBlocks]);
  } catch (error) {
    setGoogleCalendarWarning(error);
    await saveConnectionError(prisma, error);
    return listGoogleCalendarBusyBlocks(prisma, start, end);
  }
};

const appointmentClientName = (appointment: any) =>
  safeText(appointment?.client?.name || appointment?.lead?.name || appointment?.title || 'Cliente');

const appointmentDescription = (appointment: any) => {
  const lines = [
    'Status: confirmado no site Mayra Balboni',
    appointment?.workflow?.contract?.paymentNotApplicable ? 'Tipo: Ensaio de Portfólio' : 'Tipo: Ensaio',
    appointment?.workflow?.contract?.id ? `Contrato/admin: #${appointment.workflow.contract.id}` : '',
    appointment?.id ? `Appointment: #${appointment.id}` : '',
  ];
  return lines.filter(Boolean).join('\n');
};

export const syncConfirmedAppointmentToGoogleCalendar = async (prisma: PrismaLike, appointment: any) => {
  const config = getGoogleCalendarConfig();
  if (!config.enabled || appointment?.status !== 'CONFIRMED' || appointment?.googleCalendarEventId) return { skipped: true };
  await ensureGoogleCalendarStorage(prisma);
  const start = new Date(appointment.startAt);
  const end = appointment.endAt ? new Date(appointment.endAt) : new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const title = `Mayra Balboni · Ensaio — ${appointmentClientName(appointment)}`;

  try {
    const status = await getGoogleCalendarStatus(prisma);
    if (!status.connected || !status.configured) throw new Error('GOOGLE_CALENDAR_NOT_CONNECTED');
    const targetCalendar = await getCreateEventsTargetCalendar(prisma);
    const calendarId = encodeURIComponent(targetCalendar.calendarId || status.calendarId || config.calendarId);
    const event = await googleCalendarRequest(prisma, `/calendars/${calendarId}/events`, {
      method: 'POST',
      body: JSON.stringify({
        summary: title,
        description: appointmentDescription(appointment),
        location: safeText(appointment.location, 240) || undefined,
        start: { dateTime: start.toISOString(), timeZone: 'America/Sao_Paulo' },
        end: { dateTime: end.toISOString(), timeZone: 'America/Sao_Paulo' },
      }),
    });
    await prisma.$executeRawUnsafe(
      `
        UPDATE "Appointment"
        SET "googleCalendarId" = $1,
            "googleCalendarEventId" = $2,
            "googleCalendarSyncedAt" = NOW(),
            "googleCalendarSyncStatus" = 'SYNCED',
            "googleCalendarLastError" = NULL,
            "updatedAt" = NOW()
        WHERE id = $3
      `,
      targetCalendar.calendarId,
      event.id,
      appointment.id,
    );
    await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarConnection" SET "lastWriteAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW() WHERE id = 1`);
    await recordGoogleActivity(prisma, {
      type: 'GOOGLE_CALENDAR_EVENT_CREATED',
      leadId: appointment.leadId ?? null,
      clientId: appointment.clientId ?? null,
      data: { appointmentId: appointment.id, googleCalendarEventId: event.id, calendarId: targetCalendar.calendarId },
    });
    return { synced: true, eventId: event.id };
  } catch (error) {
    const sanitized = sanitizeGoogleCalendarError(error);
    await prisma.$executeRawUnsafe(
      `
        UPDATE "Appointment"
        SET "googleCalendarSyncStatus" = 'PENDING',
            "googleCalendarLastError" = $1,
            "updatedAt" = NOW()
        WHERE id = $2
      `,
      sanitized,
      appointment.id,
    ).catch(() => null);
    await saveConnectionError(prisma, error);
    await recordGoogleActivity(prisma, {
      type: 'GOOGLE_CALENDAR_SYNC_PENDING',
      leadId: appointment.leadId ?? null,
      clientId: appointment.clientId ?? null,
      data: { appointmentId: appointment.id, reason: sanitized },
    });
    return { pending: true, error: sanitized };
  }
};

export const disconnectGoogleCalendar = async (prisma: PrismaLike) => {
  await ensureGoogleCalendarStorage(prisma);
  await prisma.$executeRawUnsafe(
    `
      UPDATE "GoogleCalendarConnection"
      SET "accessTokenEncrypted" = NULL,
          "refreshTokenEncrypted" = NULL,
          "disconnectedAt" = NOW(),
          "updatedAt" = NOW()
      WHERE id = 1
    `,
  );
  await recordGoogleActivity(prisma, { type: 'GOOGLE_CALENDAR_DISCONNECTED', data: { calendarId: getGoogleCalendarConfig().calendarId } });
};

export const createGoogleCalendarTestEvent = async (prisma: PrismaLike) => {
  const status = await getGoogleCalendarStatus(prisma);
  if (!status.connected || !status.configured) throw new Error('GOOGLE_CALENDAR_NOT_CONNECTED');
  const targetCalendar = await getCreateEventsTargetCalendar(prisma);
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setUTCHours(12, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const calendarId = encodeURIComponent(targetCalendar.calendarId);
  const event = await googleCalendarRequest(prisma, `/calendars/${calendarId}/events`, {
    method: 'POST',
    body: JSON.stringify({
      summary: 'Mayra Balboni · Teste Google Calendar',
      description: 'Evento de teste criado manualmente pelo admin para validar a integracao.',
      start: { dateTime: start.toISOString(), timeZone: 'America/Sao_Paulo' },
      end: { dateTime: end.toISOString(), timeZone: 'America/Sao_Paulo' },
    }),
  });
  await prisma.$executeRawUnsafe(`UPDATE "GoogleCalendarConnection" SET "lastWriteAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW() WHERE id = 1`);
  await recordGoogleActivity(prisma, { type: 'GOOGLE_CALENDAR_TEST_EVENT_CREATED', data: { googleCalendarEventId: event.id, calendarId: targetCalendar.calendarId } });
  return { eventId: event.id, startAt: start.toISOString(), endAt: end.toISOString() };
};
