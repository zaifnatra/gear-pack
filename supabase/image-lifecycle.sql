-- Apply in the Supabase SQL Editor after application AccountDeletionJob exists.
-- Reject final image metadata writes after deletion intent, including signed uploads.
-- Storage API remains responsible for file bytes. This script never alters records.
BEGIN;
DO $preflight$
DECLARE
  image_column text;
BEGIN
  IF to_regclass('storage.objects') IS NULL OR to_regclass('public."AccountDeletionJob"') IS NULL THEN
    RAISE EXCEPTION 'Storage objects and AccountDeletionJob must exist before installing image lifecycle protection';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = current_user
    WHERE c.oid = 'public."AccountDeletionJob"'::regclass
      AND has_table_privilege(current_user, c.oid, 'SELECT')
      AND (NOT c.relrowsecurity OR r.rolsuper OR r.rolbypassrls OR (c.relowner = r.oid AND NOT c.relforcerowsecurity))
  ) THEN
    RAISE EXCEPTION 'Installer must read every AccountDeletionJob row without RLS filtering';
  END IF;
  FOREACH image_column IN ARRAY ARRAY['owner_id', 'bucket_id', 'name'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'storage.objects'::regclass AND attname = image_column
        AND atttypid = 'text'::regtype AND NOT attisdropped
    ) THEN
      RAISE EXCEPTION 'Expected storage.objects.% text; inspect provider schema before applying', image_column;
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public."AccountDeletionJob"'::regclass
      AND attname = 'userId' AND atttypid = 'text'::regtype AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Expected AccountDeletionJob.userId text';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.gearpack_guard_image_lifecycle()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  account_id text;
  account_ids text[] := ARRAY[]::text[];
BEGIN
  IF (NEW.bucket_id IN ('gear', 'avatars', 'trips') OR
      (TG_OP = 'UPDATE' AND OLD.bucket_id IN ('gear', 'avatars', 'trips'))) AND
      current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Image writes require read committed isolation' USING ERRCODE = '42501';
  END IF;
  IF NEW.bucket_id IN ('gear', 'avatars', 'trips') THEN
    IF NEW.owner_id IS NULL OR NEW.owner_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'An image owner is required' USING ERRCODE = '42501';
    END IF;
    account_ids := array_append(account_ids, lower(NEW.owner_id));
  END IF;
  -- Moving or changing ownership must not let a deleting owner's image escape.
  -- Preserve updates of legacy unowned objects outside the protected buckets.
  IF TG_OP = 'UPDATE' AND OLD.bucket_id IN ('gear', 'avatars', 'trips') THEN
    IF OLD.owner_id IS NULL OR OLD.owner_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'An image owner is required' USING ERRCODE = '42501';
    END IF;
    account_ids := array_append(account_ids, lower(OLD.owner_id));
  END IF;
  FOR account_id IN SELECT DISTINCT unnest(account_ids) ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('account-delete:' || account_id, 0));
  END LOOP;
  -- A separate statement after waiting uses a fresh snapshot at READ COMMITTED.
  -- Reject every persisted intent, including failed cleanup and completed jobs.
  IF EXISTS (
    SELECT 1 FROM public."AccountDeletionJob" WHERE "userId" = ANY(account_ids)
  ) THEN
    RAISE EXCEPTION 'Image writes are unavailable for this account' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$function$;

ALTER FUNCTION public.gearpack_guard_image_lifecycle() OWNER TO CURRENT_USER;

-- A trigger function cannot be called as an RPC. Keep explicit invocation closed.
REVOKE ALL ON FUNCTION public.gearpack_guard_image_lifecycle() FROM PUBLIC;
DO $permissions$
DECLARE browser_role text;
BEGIN
  FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = browser_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.gearpack_guard_image_lifecycle() FROM %I', browser_role);
    END IF;
  END LOOP;
END
$permissions$;

DROP TRIGGER IF EXISTS gearpack_image_lifecycle ON storage.objects;
CREATE TRIGGER gearpack_image_lifecycle BEFORE INSERT OR UPDATE ON storage.objects
FOR EACH ROW EXECUTE FUNCTION public.gearpack_guard_image_lifecycle();
-- No DELETE trigger: Storage API owner cleanup and service-role maintenance remain available.
COMMIT;
