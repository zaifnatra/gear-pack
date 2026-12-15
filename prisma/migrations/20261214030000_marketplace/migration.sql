-- CreateEnum
CREATE TYPE "MarketplaceStatus" AS ENUM ('ACTIVE', 'RESERVED', 'SOLD', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "marketplaceBuyerId" TEXT,
ADD COLUMN     "marketplaceListingId" TEXT;

-- CreateTable
CREATE TABLE "MarketplaceListing" (
    "id" TEXT NOT NULL,
    "gearId" TEXT,
    "sellerId" TEXT NOT NULL,
    "reservedById" TEXT,
    "reservedUntil" TIMESTAMP(3),
    "status" "MarketplaceStatus" NOT NULL DEFAULT 'ACTIVE',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'CAD',
    "pickupArea" TEXT NOT NULL,
    "condition" "Condition" NOT NULL,
    "imageUrl" TEXT,
    "brand" TEXT,
    "weightGrams" INTEGER,
    "categoryName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceListing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceListing_gearId_key" ON "MarketplaceListing"("gearId");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_createdAt_id_idx" ON "MarketplaceListing"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "MarketplaceListing_sellerId_createdAt_idx" ON "MarketplaceListing"("sellerId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceListing_reservedById_status_idx" ON "MarketplaceListing"("reservedById", "status");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_currency_priceCents_idx" ON "MarketplaceListing"("status", "currency", "priceCents");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_marketplaceListingId_marketplaceBuyerId_key" ON "Conversation"("marketplaceListingId", "marketplaceBuyerId");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_marketplaceListingId_fkey" FOREIGN KEY ("marketplaceListingId") REFERENCES "MarketplaceListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_marketplaceBuyerId_fkey" FOREIGN KEY ("marketplaceBuyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_gearId_fkey" FOREIGN KEY ("gearId") REFERENCES "GearItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceListing" ADD CONSTRAINT "MarketplaceListing_reservedById_fkey" FOREIGN KEY ("reservedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Defense in depth: malformed writes cannot bypass marketplace invariants.
ALTER TABLE "MarketplaceListing"
 ADD CONSTRAINT "MarketplaceListing_price_check" CHECK ("priceCents" BETWEEN 0 AND 10000000),
 ADD CONSTRAINT "MarketplaceListing_currency_check" CHECK ("currency" IN ('CAD','USD')),
 ADD CONSTRAINT "MarketplaceListing_text_check" CHECK (length("title") BETWEEN 1 AND 120 AND length("description") BETWEEN 1 AND 3000 AND length("pickupArea") BETWEEN 1 AND 120),
 ADD CONSTRAINT "MarketplaceListing_reservation_check" CHECK (("status" = 'RESERVED' AND "reservedById" IS NOT NULL AND "reservedUntil" IS NOT NULL AND "reservedUntil" > "createdAt") OR ("status" <> 'RESERVED' AND "reservedById" IS NULL AND "reservedUntil" IS NULL)),
 ADD CONSTRAINT "MarketplaceListing_self_reservation_check" CHECK ("reservedById" IS NULL OR "reservedById" <> "sellerId"),
 ADD CONSTRAINT "MarketplaceListing_live_gear_check" CHECK ("status" NOT IN ('ACTIVE','RESERVED') OR "gearId" IS NOT NULL);
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_marketplace_pair_check" CHECK (("marketplaceListingId" IS NULL) = ("marketplaceBuyerId" IS NULL));
