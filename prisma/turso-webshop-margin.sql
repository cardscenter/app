-- Webshop-margeregeling (2026-12-04): uitbetalingsspecificaties, Cardmarket-inkoop per maand, overige inkoop.
-- Additief (3 nieuwe tabellen + 2 indexen). Toepassen op Turso vóór de code live gaat:
--   npx tsx scripts/push-to-turso.ts "libsql://cardscenter-cardscenter.aws-eu-west-1.turso.io" prisma/turso-webshop-margin.sql

-- CreateTable
CREATE TABLE "ShopifyPayoutSpec" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "marge" REAL NOT NULL,
    "normaal" REAL NOT NULL,
    "ship" REAL NOT NULL,
    "refundMarge" REAL NOT NULL,
    "refundNormaal" REAL NOT NULL,
    "refundShip" REAL NOT NULL,
    "fees" REAL NOT NULL,
    "adjust" REAL NOT NULL,
    "other" REAL NOT NULL,
    "txCount" INTEGER NOT NULL,
    "partialOrders" INTEGER NOT NULL,
    "computedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CardmarketMonth" (
    "month" TEXT NOT NULL PRIMARY KEY,
    "deposits" REAL NOT NULL,
    "endBalance" REAL NOT NULL,
    "startBalance" REAL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MarginPurchase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" DATETIME NOT NULL,
    "source" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "ShopifyPayoutSpec_date_idx" ON "ShopifyPayoutSpec"("date");

-- CreateIndex
CREATE INDEX "MarginPurchase_date_idx" ON "MarginPurchase"("date");

