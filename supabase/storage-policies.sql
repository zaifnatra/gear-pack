-- Apply through the Supabase SQL Editor BEFORE deploying owner-scoped uploads.
-- Requires Supabase Storage (not plain PostgreSQL). Existing bucket visibility
-- is preserved. These public URLs are for shareable photos, not private files.
BEGIN;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('gear', 'gear', true, 5242880, ARRAY['image/jpeg','image/png','image/webp','image/avif']),
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg','image/png','image/gif','image/webp','image/avif'])
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Restrictive guards intersect existing permissive policies. A legacy broad
-- allow policy therefore cannot let another user modify a GearPack image.
-- Policies on other buckets continue to work unchanged.
DROP POLICY IF EXISTS gearpack_image_insert_guard ON storage.objects;
CREATE POLICY gearpack_image_insert_guard ON storage.objects AS RESTRICTIVE
FOR INSERT TO public WITH CHECK (
  bucket_id NOT IN ('gear','avatars') OR
  (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
);
DROP POLICY IF EXISTS gearpack_image_read_guard ON storage.objects;
CREATE POLICY gearpack_image_read_guard ON storage.objects AS RESTRICTIVE
FOR SELECT TO public USING (
  bucket_id NOT IN ('gear','avatars') OR
  (owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
);
DROP POLICY IF EXISTS gearpack_image_update_guard ON storage.objects;
CREATE POLICY gearpack_image_update_guard ON storage.objects AS RESTRICTIVE
FOR UPDATE TO public USING (
  bucket_id NOT IN ('gear','avatars') OR
  (owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
) WITH CHECK (
  bucket_id NOT IN ('gear','avatars') OR
  (owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
);
DROP POLICY IF EXISTS gearpack_image_delete_guard ON storage.objects;
CREATE POLICY gearpack_image_delete_guard ON storage.objects AS RESTRICTIVE
FOR DELETE TO public USING (
  bucket_id NOT IN ('gear','avatars') OR
  (owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
);

DROP POLICY IF EXISTS gearpack_image_insert ON storage.objects;
CREATE POLICY gearpack_image_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id IN ('gear','avatars') AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
DROP POLICY IF EXISTS gearpack_image_read ON storage.objects;
CREATE POLICY gearpack_image_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id IN ('gear','avatars') AND owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
DROP POLICY IF EXISTS gearpack_image_update ON storage.objects;
CREATE POLICY gearpack_image_update ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id IN ('gear','avatars') AND owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
WITH CHECK (bucket_id IN ('gear','avatars') AND owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
DROP POLICY IF EXISTS gearpack_image_delete ON storage.objects;
CREATE POLICY gearpack_image_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id IN ('gear','avatars') AND owner_id = (SELECT auth.uid()::text) AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
-- Site photography is administrator-managed, never editable by browser users.
-- Public image bytes are still served by the public bucket URL.
DROP POLICY IF EXISTS gearpack_site_assets_guard ON storage.objects;
CREATE POLICY gearpack_site_assets_guard ON storage.objects AS RESTRICTIVE
FOR ALL TO public USING (bucket_id <> 'site-assets')
WITH CHECK (bucket_id <> 'site-assets');
COMMIT;
