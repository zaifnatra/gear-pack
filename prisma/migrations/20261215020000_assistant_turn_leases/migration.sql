CREATE TABLE "AssistantTurnLease" (
  "userId" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssistantTurnLease_pkey" PRIMARY KEY ("userId")
);
CREATE INDEX "AssistantTurnLease_expiresAt_idx" ON "AssistantTurnLease"("expiresAt");
ALTER TABLE "AssistantTurnLease" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AssistantTurnLease" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "AssistantTurnLease" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "AssistantTurnLease" FROM authenticated;
  END IF;
END $$;
