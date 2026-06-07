ALTER TABLE "Appointment"
  ADD COLUMN IF NOT EXISTS "googleCalendarId" TEXT,
  ADD COLUMN IF NOT EXISTS "googleCalendarEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "googleCalendarSyncedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "googleCalendarSyncStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "googleCalendarLastError" TEXT;

CREATE INDEX IF NOT EXISTS "Appointment_googleCalendarSyncStatus_idx"
  ON "Appointment"("googleCalendarSyncStatus");

CREATE TABLE IF NOT EXISTS "GoogleCalendarConnection" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "calendarId" TEXT NOT NULL DEFAULT 'primary',
  "accessTokenEncrypted" TEXT,
  "refreshTokenEncrypted" TEXT,
  "scope" TEXT,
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
);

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
);

CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_blockAvailability_idx"
  ON "GoogleCalendarSelection"("blockAvailability");

CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_showInAdmin_idx"
  ON "GoogleCalendarSelection"("showInAdmin");

CREATE INDEX IF NOT EXISTS "GoogleCalendarSelection_createEventsTarget_idx"
  ON "GoogleCalendarSelection"("createEventsTarget");
