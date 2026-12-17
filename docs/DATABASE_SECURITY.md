# Database and storage security

GearPack uses Supabase Auth for identity, Next.js services for authorization, Prisma for application data, and Supabase Storage for shareable photos. The marketplace publishes a listing snapshot; private closet notes must never become public through a joined gear record.

```mermaid
flowchart LR
  Browser -->|Session cookie or bearer token| Next[Next.js actions and API]
  Next -->|Verified caller and permission checks| Services[Application services]
  Services -->|Server connection| DB[(PostgreSQL)]
  Browser -->|User JWT and owner folder| Storage[Supabase Storage]
  Browser -. Direct table access denied .-> DB
```

## Implemented safeguards

- `20261214040000_database_security` enables RLS and revokes direct `PUBLIC`, `anon`, and `authenticated` privileges on named application tables and the message sequence. It does not change unrelated tables. Supabase roles are conditional, so migration works on ordinary PostgreSQL too.
- `20261217010000_message_change_sync` adds an ID-only message journal and per-conversation revision state. Both tables enable RLS and revoke browser/PUBLIC access; trigger functions revoke PUBLIC execution. No message content is copied into the journal.
- Server Prisma remains the authorization boundary: a table owner or `BYPASSRLS` connection bypasses RLS. The migration prevents browser Data API access; it does not make a privileged database credential safe to expose. Do not use a browser JWT or service-role key as the Prisma connection string.
- Database constraints reject nonpositive packed quantities, negative weights/elevation/distance, nonfinite distance, invalid coordinate bounds and reversed trip dates. A unique index prevents duplicate gear in a trip. Existing violations stop the migration with an explicit diagnostic; no rows are silently deleted or merged.
- New gear uploads use verified-user folders and UUID names, MIME-derived extensions and no upsert. A failed application save removes the newly uploaded object on a best-effort basis. Old images are not automatically deleted because another record may still reference them.
- Google avatar downloads require trusted HTTPS hosts, validate every redirect, time out after five seconds, cap both declared and actual response size at 5 MB, and retain image-signature validation before storage.

## Deploy without resetting data

1. Back up the existing database and test restore before migration. Use a staging copy to run `prisma migrate deploy`; never use `migrate reset` on hosted data.
2. If preflight rejects data, inspect the named table and constraint, repair the specific rows deliberately, and retry. For duplicate trip gear, decide how quantity, carrier and packed/shared state should be reconciled rather than arbitrarily discarding a row.
3. Apply `supabase/storage-policies.sql` in the Supabase SQL Editor **before** deploying the new upload component. It creates missing `gear` and `avatars` buckets with 5 MB/MIME restrictions, preserves existing bucket visibility, and adds owner-folder policies plus restrictive guards. Existing broad permissive policies cannot override those guards for these buckets. Other buckets are unaffected.
4. Confirm both image buckets are public if continuing to use current public-image URLs. Public buckets expose image bytes to anyone with the URL; do not put confidential attachments there. Private photos require a separate private bucket and signed-URL design.
5. Inventory legacy root-level gear objects. Existing public URLs continue to load, but root objects are excluded from user listing/update/delete under the new guards. Copy each referenced object through the Storage API into its verified owner's folder, update references, and only then remove the old copy. Do not guess ownership from filenames or directly edit Storage metadata. Dashboard/service-key uploads can have no `owner_id`; re-upload with the user's token or use an audited administrative migration.
6. Deploy database migrations before application code that depends on marketplace columns and the trip-gear unique index. Baseline an already-existing database only after checking its schema matches the initial migration; do not blindly mark migrations applied.

## Image deletion lifecycle rollout

`supabase/image-lifecycle.sql` is a separate Supabase deployment step, not an application migration. It was applied to the existing hosted project on December 17, 2026 after schema and privilege preflight. For a new deployment, apply it after `AccountDeletionJob` exists and after reviewing actual `storage.objects` columns, table ownership and existing triggers. Its preflight requires text `owner_id`, `bucket_id`, `name` and deletion-job `userId`; an incompatible provider schema aborts the transaction. Applying it twice replaces the same function and trigger.

The `BEFORE INSERT OR UPDATE` trigger protects `gear`, `avatars` and `trips`. It requires a UUID owner, locks old and new owner account-deletion keys in sorted order, then checks persisted deletion intent. All job states deny writes. Protected writes require READ COMMITTED isolation; stricter isolation is rejected because a transaction snapshot taken before waiting could hide a newly committed deletion job. The function uses a fixed `pg_catalog` search path and fully qualified application tables, and revokes explicit execution from browser and service roles. It exposes no user lookup RPC and grants no access to deletion jobs. Existing RLS policies continue to enforce folder ownership. Administrative writes receive the same lifecycle checks; `site-assets` remains separate.

There is no delete trigger. Cleanup continues through the Storage API, including service-role account deletion. Never delete metadata directly with SQL: that can leave billable orphaned bytes. Supabase documents a metadata trigger that raises an error as a supported way to prevent writes. This also checks finalization of signed uploads whose authorization was checked when their URL was created. See [Storage upload behavior](https://supabase.com/docs/guides/storage/uploads/faq) and [Storage schema cautions](https://supabase.com/docs/guides/storage/schema/design).

Run `node scripts/check-image-lifecycle.mjs` for a schema-only report through `DIRECT_URL`. It starts a read-only transaction and reports columns, policies, triggers, installer privileges, roles and bucket configuration. It prints no credentials, account records or image object names. The report establishes database connection isolation, not the Storage provider's write-transaction isolation.

The deployed guard passed 184 production integration checks, including active-owner uploads, public image bytes, cross-owner denial and account cleanup with owned photos; 14 public route checks also passed. All 60 pre-existing core records remained intact, with no temporary accounts left. A further 16 hosted lifecycle checks verified denial of uploads and updates for every deletion-job state, rejection of a signed-upload token issued before deletion intent, unchanged metadata after denied writes, and successful provider cleanup. A concurrent queued-write test still requires dedicated hosted verification. Before each hosted rollout, verify active-owner upload and avatar upsert, denial for each deletion state, a queued upload released after deletion intent commits, owner-changing metadata operations, signed-upload finalization, anonymous/cross-owner denial under existing RLS, and successful service-role removal. Local PostgreSQL tests exercise metadata and locks with a restricted RLS role; they do not establish Supabase byte cleanup or signed upload behavior. Rollback removes only `gearpack_image_lifecycle` and its function; it does not change records, bucket visibility or owner policies.

## Connection and credential configuration

Use separate runtime and migration URLs (`DATABASE_URL` and `DIRECT_URL`). Use the Supabase-recommended runtime pooler appropriate for the hosting environment; use a direct/session migration connection. Check Prisma's current adapter compatibility rather than copying prepared-statement settings from older Prisma releases. Never disable TLS verification to fix connection errors.

The code fallback is five connections per instance (`DATABASE_POOL_MAX`, integer 1–50); the example and deployed Vercel configuration explicitly set two. Connections have a ten-second timeout and thirty-second idle timeout. The aggregate connection budget is approximately `instances × pool maximum`, plus workers and migrations. Measure latency and pool saturation under load before increasing it. Messaging/reservation transaction locks must be verified through the actual chosen pooler, not just a direct local connection.

Keep database credentials and `SUPABASE_SERVICE_ROLE_KEY` server-only. The public Supabase URL and publishable/anon key may be in the browser; privileged keys may not. Disable the Supabase Data API if it is unnecessary, or limit exposed schemas and verify table grants. Future migrations must explicitly preserve this posture: a new public table is not automatically covered by the named-table security migration.

## Required live verification before launch

The local PostgreSQL test database does not contain Supabase Auth or Storage. A passing local suite cannot establish that hosted policies, OAuth callbacks or deployed pooler behavior work.

- As anonymous and as each of two real users, direct Data API reads/writes to `User`, `Message`, `Trip`, `GearItem`, `Notification` and `MarketplaceListing` must fail; public browsing must still work through application projections.
- User A can upload/read metadata/update/delete only A's folder; user B cannot overwrite/delete/list A's images or upload into A's folder. Anonymous uploads must fail. Public photo URLs remain readable by design.
- Test avatar refresh (upsert requires SELECT and UPDATE), failed gear-save cleanup, MIME/size limits, and migration of an existing legacy image. Review all existing Storage policies as part of this test.
- Exercise messaging/retries/read markers, blocked-user behavior and competing marketplace reservations through the deployed pooler. Inspect query plans and connection counts with representative data.
- Verify backup restore, monitoring, secret rotation and a reliable deletion recovery process before accepting real user data.

## Account lifecycle

Account deletion uses a durable database job, fenced attempts, and idempotent provider cleanup. The account is hidden from normal application access while deletion is pending. Supabase Auth, application records, and Storage still span separate systems; inspect failed jobs and retry through the operator recovery path. Provider availability and real email delivery require their own live checks.

## Message journal rollout

Apply `20261217010000_message_change_sync` before deploying code that queries its tables. The transactional migration seeds a zero revision for existing conversations and installs message/reaction triggers; existing messages remain intact. Every conversation retains at most 2,000 journal entries. A state-row lock orders revisions through commit, and an expired cursor produces a fresh snapshot.

The additive tables and triggers can remain when rolling back the web application to the prior release. Do not drop the journal while the new release is serving requests. Check migration status, browser-role grants, original record retention, and message/reaction writes through the deployed pooler after rollout. Tests against local PostgreSQL establish regression behavior, not hosted latency or capacity.

## Primary references

- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [securing your data](https://supabase.com/docs/guides/database/secure-data)
- [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) and [object ownership](https://supabase.com/docs/guides/storage/security/ownership)
- [Supabase with Prisma](https://supabase.com/docs/guides/database/prisma) and [Prisma troubleshooting](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting)
