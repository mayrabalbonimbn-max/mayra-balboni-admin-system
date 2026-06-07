CREATE TABLE IF NOT EXISTS "ContractTemplate" (
  "id" SERIAL PRIMARY KEY,
  "type" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "updatedBy" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ContractTemplate_type_isActive_idx" ON "ContractTemplate"("type", "isActive");
