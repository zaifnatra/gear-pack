CREATE TABLE "DiscardedUpload" (
  "bucket" VARCHAR(20) NOT NULL,
  "path" VARCHAR(200) NOT NULL,
  "discardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DiscardedUpload_pkey" PRIMARY KEY ("bucket", "path"),
  CONSTRAINT "DiscardedUpload_bucket_known" CHECK ("bucket" IN ('gear', 'trips', 'avatars'))
);
ALTER TABLE "DiscardedUpload" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "DiscardedUpload" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "DiscardedUpload" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "DiscardedUpload" FROM authenticated;
  END IF;
END $$;
