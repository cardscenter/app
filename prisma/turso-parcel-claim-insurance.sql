-- Pakketmeldingen: waarde van de inhoud en verzekeringsclaim bij XCover (2026-12-11). Alleen toevoegen.
ALTER TABLE "ParcelClaim" ADD COLUMN "contentValue" REAL;
ALTER TABLE "ParcelClaim" ADD COLUMN "insuranceStatus" TEXT;
ALTER TABLE "ParcelClaim" ADD COLUMN "insuranceRef" TEXT;
ALTER TABLE "ParcelClaim" ADD COLUMN "insuranceFiledAt" DATETIME;
ALTER TABLE "ParcelClaim" ADD COLUMN "insurancePaid" REAL;
