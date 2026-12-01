-- Voorraadmeldingen van de webshop (cards-center.nl), 2026-12-02. Additief; toepassen met:
--   npx tsx scripts/push-to-turso.ts "libsql://<db>.turso.io" prisma/turso-webshop-restock.sql

-- CreateTable
CREATE TABLE "WebshopRestockRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'nl',
    "shopBase" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT,
    "handle" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "imageUrl" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "notifiedAt" DATETIME,
    "cancelledAt" DATETIME
);

-- CreateIndex
CREATE UNIQUE INDEX "WebshopRestockRequest_email_variantId_key" ON "WebshopRestockRequest"("email", "variantId");

-- CreateIndex
CREATE INDEX "WebshopRestockRequest_notifiedAt_cancelledAt_idx" ON "WebshopRestockRequest"("notifiedAt", "cancelledAt");

-- CreateIndex
CREATE INDEX "WebshopRestockRequest_variantId_idx" ON "WebshopRestockRequest"("variantId");
