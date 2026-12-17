import { config } from "dotenv";
import pg from "pg";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
config({ path: resolve(root, ".env.local"), quiet: true });
const connectionString = process.env.DIRECT_URL;
if (!connectionString)
  throw new Error("DIRECT_URL is required for schema preflight.");
const client = new pg.Client({
  connectionString,
  application_name: "gearpack-image-lifecycle-preflight",
  connectionTimeoutMillis: 10000,
});
try {
  await client.connect();
  await client.query("BEGIN TRANSACTION READ ONLY");
  await client.query("SET LOCAL statement_timeout = '15s'");
  const report = {};
  report.connection = (
    await client.query(`
    SELECT current_user AS installer, current_setting('transaction_read_only') AS read_only,
      current_setting('transaction_isolation') AS isolation, version() AS version
  `)
  ).rows[0];
  report.columns = (
    await client.query(`
    SELECT n.nspname AS schema, c.relname AS "table", a.attname AS "column",
      format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ((n.nspname = 'storage' AND c.relname = 'objects' AND a.attname IN ('owner_id','bucket_id','name'))
       OR (n.nspname = 'public' AND c.relname = 'AccountDeletionJob' AND a.attname = 'userId'))
      AND NOT a.attisdropped
    ORDER BY schema, "table", "column"
  `)
  ).rows;
  report.tables = (
    await client.query(`
    SELECT n.nspname AS schema, c.relname AS "table", owner.rolname AS owner,
      c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
      has_table_privilege(current_user,c.oid,'SELECT') AS installer_select,
      has_table_privilege(current_user,c.oid,'TRIGGER') AS installer_trigger,
      (NOT c.relrowsecurity OR installer.rolsuper OR installer.rolbypassrls OR
       (c.relowner = installer.oid AND NOT c.relforcerowsecurity)) AS installer_sees_all
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles owner ON owner.oid = c.relowner JOIN pg_roles installer ON installer.rolname = current_user
    WHERE (n.nspname = 'storage' AND c.relname = 'objects') OR (n.nspname = 'public' AND c.relname = 'AccountDeletionJob')
  `)
  ).rows;
  report.policies = (
    await client.query(`
    SELECT policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY policyname
  `)
  ).rows;
  report.triggers = (
    await client.query(`
    SELECT t.tgname AS name, t.tgenabled AS enabled, pg_get_triggerdef(t.oid) AS definition,
      pn.nspname AS function_schema, p.proname AS function, r.rolname AS function_owner,
      p.prosecdef AS security_definer, p.provolatile AS volatility, p.proconfig AS configuration
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace JOIN pg_roles r ON r.oid = p.proowner
    WHERE n.nspname = 'storage' AND c.relname = 'objects' AND NOT t.tgisinternal ORDER BY t.tgname
  `)
  ).rows;
  report.roles = (
    await client.query(`
    SELECT rolname, rolsuper AS superuser, rolbypassrls AS bypass_rls
    FROM pg_roles WHERE rolname IN (current_user,'authenticated','anon','service_role','supabase_storage_admin') ORDER BY rolname
  `)
  ).rows;
  report.buckets = (
    await client.query(`
    SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets
    WHERE id IN ('gear','avatars','trips','site-assets') ORDER BY id
  `)
  ).rows;
  report.functions = (
    await client.query(`
    SELECT n.nspname AS schema, p.proname AS name, r.rolname AS owner, p.prosecdef AS security_definer,
      p.provolatile AS volatility, p.proconfig AS configuration, p.proacl AS privileges,
      pg_get_function_identity_arguments(p.oid) AS arguments
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
    WHERE (n.nspname='public' AND p.proname='gearpack_guard_image_lifecycle') OR (n.nspname='auth' AND p.proname='uid')
  `)
  ).rows;
  await client.query("ROLLBACK");
  // Schema-only output. No credentials, image names, account IDs or job rows.
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error("Image lifecycle preflight failed", {
    code: error?.code ?? "CONNECTION_OR_QUERY_FAILURE",
  });
  process.exitCode = 1;
} finally {
  await client.end();
}
