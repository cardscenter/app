-- Pakketmeldingen van de webshop (cards-center.nl), 2026-12-09. Alleen nieuwe tabellen; toepassen met:
--   npx tsx scripts/push-to-turso.ts "libsql://<db>.turso.io" prisma/turso-parcel-claims.sql

-- CreateTable
CREATE TABLE "ParcelClaim" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "openKey" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "locale" TEXT NOT NULL DEFAULT 'nl',
    "shopBase" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "orderedAt" DATETIME NOT NULL,
    "parcelKey" TEXT NOT NULL,
    "shippedAt" DATETIME,
    "trackingNumber" TEXT,
    "trackingUrl" TEXT,
    "carrier" TEXT NOT NULL,
    "carrierName" TEXT NOT NULL,
    "parcelType" TEXT NOT NULL,
    "track" TEXT NOT NULL,
    "trackCheckedAt" DATETIME,
    "deliveredAt" DATETIME,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "houseNumber" TEXT NOT NULL,
    "addition" TEXT,
    "postalCode" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "phone" TEXT,
    "addressCheck" TEXT NOT NULL,
    "checks" TEXT NOT NULL DEFAULT '[]',
    "statements" TEXT NOT NULL DEFAULT '[]',
    "statementVersion" TEXT,
    "items" TEXT NOT NULL DEFAULT '[]',
    "wasOpened" TEXT,
    "hasPackaging" BOOLEAN NOT NULL DEFAULT true,
    "explanation" TEXT,
    "receivedInstead" TEXT,
    "place" TEXT,
    "signedAt" DATETIME,
    "internalNote" TEXT,
    "customerMailedAt" DATETIME,
    "shopMailedAt" DATETIME,
    "receivedAt" DATETIME,
    "closedAt" DATETIME,
    "purgedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ParcelClaimFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "claimId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ParcelClaimFile_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ParcelClaim" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ParcelClaim_reference_key" ON "ParcelClaim"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelClaim_openKey_key" ON "ParcelClaim"("openKey");

-- CreateIndex
CREATE INDEX "ParcelClaim_status_createdAt_idx" ON "ParcelClaim"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ParcelClaim_orderId_idx" ON "ParcelClaim"("orderId");

-- CreateIndex
CREATE INDEX "ParcelClaim_closedAt_purgedAt_idx" ON "ParcelClaim"("closedAt", "purgedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelClaimFile_key_key" ON "ParcelClaimFile"("key");

-- CreateIndex
CREATE INDEX "ParcelClaimFile_claimId_idx" ON "ParcelClaimFile"("claimId");

