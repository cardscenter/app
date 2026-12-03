-- Webshop-margeregeling (2026-12-04, ronde 2): Cardmarket-inkoop als losse regels (saldo / storting).
-- Additief. Toepassen vóór de code live gaat:
--   npx tsx scripts/push-to-turso.ts "libsql://cardscenter-cardscenter.aws-eu-west-1.turso.io" prisma/turso-webshop-margin-cm.sql
-- De oude tabel CardmarketMonth daarna weghalen met turso-webshop-margin-cm-drop.sql, alleen als hij leeg is.

CREATE TABLE "CardmarketEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" DATETIME NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "CardmarketEntry_date_idx" ON "CardmarketEntry"("date");
