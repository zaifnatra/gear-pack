-- Preserve existing manifests; legacy assignments require explicit confirmation.
CREATE TYPE "CommitmentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');
ALTER TABLE "TripGear"
  ADD COLUMN "ownerApproval" "CommitmentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "carrierAcceptance" "CommitmentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "handedOverAt" TIMESTAMP(3),
  ADD COLUMN "returnRequestedAt" TIMESTAMP(3),
  ADD COLUMN "returnedAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Trip"
  ADD COLUMN "importKey" TEXT,
  ADD COLUMN "plannedKit" JSONB,
  ADD COLUMN "sourceTripId" TEXT;
CREATE UNIQUE INDEX "Trip_organizerId_importKey_key" ON "Trip"("organizerId", "importKey");
ALTER TYPE "ReportTargetType" ADD VALUE 'MARKETPLACE_LISTING';

CREATE TABLE "RateLimitBucket" (
  "key" VARCHAR(200) NOT NULL,
  "count" INTEGER NOT NULL,
  "windowEnd" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key"),
  CONSTRAINT "RateLimitBucket_count_positive" CHECK ("count" > 0)
);
CREATE INDEX "RateLimitBucket_windowEnd_idx" ON "RateLimitBucket"("windowEnd");

CREATE TYPE "AccountDeletionStatus" AS ENUM ('PENDING', 'RUNNING', 'FAILED', 'COMPLETE');
CREATE TABLE "AccountDeletionJob" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "AccountDeletionStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountDeletionJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccountDeletionJob_attempts_nonnegative" CHECK ("attempts" >= 0)
);
CREATE UNIQUE INDEX "AccountDeletionJob_userId_key" ON "AccountDeletionJob"("userId");
CREATE INDEX "AccountDeletionJob_status_nextAttemptAt_idx" ON "AccountDeletionJob"("status", "nextAttemptAt");
ALTER TABLE "RateLimitBucket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountDeletionJob" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "RateLimitBucket", "AccountDeletionJob" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "RateLimitBucket", "AccountDeletionJob" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "RateLimitBucket", "AccountDeletionJob" FROM authenticated;
  END IF;
END $$;
