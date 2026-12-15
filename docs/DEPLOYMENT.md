# First staging deployment

Target: the existing Vercel `gear-pack` project and restored Supabase `gear-pack` project. The live database was backed up, baselined, and upgraded with existing data preserved. Keep isolated test data separate from production. The crew packing feature works without Backboard; PackBot remains gated by account access.

## Repository gate

The cleanup is on `feature/website-cleanup`. Create a PR to `main` to trigger CI. Its job must appear as `test`, matching the repository rule. Wait for it to pass before merging. Branch pushes alone do not run the current workflow.

The interactive `/try` demo works without Supabase. Personal plans at `/try/plan` stay in browser storage. Online collaboration requires the setup below. Apply all committed migrations, including inbox reliability and sequence-based message reads. Transaction-scoped advisory locks require compatible PostgreSQL transaction pooling.

## Configure Supabase

1. Create a project in a region near the planned Vercel runtime. Store credentials in provider environment settings, never in Git or chat.
2. Set application connection `DATABASE_URL` to the Supabase transaction pooler on port 6543 for Vercel, with `DATABASE_POOL_MAX=2`. Set schema connection `DIRECT_URL` to the direct/session connection on port 5432. See [Supabase's connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) and [Prisma setup](https://supabase.com/docs/guides/database/prisma). Validate the total connection budget before increasing serverless concurrency. Test transactions through the chosen pooler.
3. On a **new empty application database**, apply the committed baseline using `npx prisma migrate deploy`, then `npx prisma db seed`. The CLI uses `DIRECT_URL` when provided. Run migrations as an explicit release step, not on every web request.
4. Protect the application tables from direct browser Data API access. Either exclude their schema from exposure or enable tested RLS policies. Prisma's server credentials and shared service checks are the application access boundary; do not accidentally expose the same tables through permissive REST permissions.
5. Configure email/password Auth, working verification/reset email delivery, site URL, and `/auth/callback` allowlist. Google OAuth can follow after the email flow passes.
6. Apply `supabase/storage-policies.sql` before deploying the uploader. It provisions missing image buckets and enforces owner folders and MIME/5 MB restrictions. Verify cross-account denial with real Supabase users; migrate legacy root-level objects deliberately. Public image URLs remain public. See [DATABASE_SECURITY.md](DATABASE_SECURITY.md).

For an existing database, compare its live schema with the baseline, back it up, and reconcile drift before marking the initial migration applied with `prisma migrate resolve --applied 20261214000000_initial`. Do not use `db push` against production to bypass migration review. Follow [Prisma's baselining procedure](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining).

## Configure Vercel

Import this GitHub repository using the Next.js preset. Use Node 24, `npm ci`, and `npm run build`. Configure Preview and Production variables independently:

| Variable                        | Purpose                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_ORIGIN`        | Exact origin for that deployment environment                                        |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL                                                                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public client key                                                                   |
| `DATABASE_URL`                  | Runtime PostgreSQL connection                                                       |
| `DATABASE_POOL_MAX`             | Set to 2 for this deployment; plan aggregate capacity across instances              |
| `DIRECT_URL`                    | Schema/seed connection for release tooling, only where required                     |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server-only account administration; required for the existing delete-account action |

Public variables are embedded during the build; rebuild after changing them. Use a stable staging URL and explicitly allow its auth callback rather than casually allowing every preview hostname. Keep staging and production credentials separate. Pick runtime and database regions together. Do not invent a production domain or introduce a paid plan without checking the intended cost.

## Verify before inviting a crew

- With two real staging accounts: signup, verification, login, reset, logout, profile changes, and session expiry.
- Create/edit/delete gear, actual image upload, invalid uploads, and cross-account file/closet access.
- Create a trip, invite the second account, accept it, nominate shared gear, verify crew-check weights, mark packing status, and exercise duplicate submissions.
- Try the same private trip and mutation as a third outsider account. Check both web actions and API requests.
- Send/reply/edit/delete a message, read/unread state, blocking, and trip-chat access after leaving.
- Publish closet gear, reserve with a second account, race a third buyer, cancel/expire/withdraw, chat, and mark sold. Verify no private buyer/closet data is public. Establish reporting and moderation operations before broad marketplace launch.
- Verify account removal and reconcile any provider failure; the current deletion implementation still needs durable retries.
- Confirm production errors are captured, provider failures produce useful UI, connection usage remains bounded, and rate limits/spend controls work across instances.
- Take and restore a database backup. Deploy a known previous build and confirm rollback. Database changes need forward-compatible migrations; rolling back only web code does not undo a migration.

Use [QA.md](QA.md) as automated-test evidence, not as proof of these live checks. Until accounts and provider projects exist, only the local/sample app has been verified.

## Site photos and image URLs

Uploaded user photos already live in Supabase Storage; only their public URL is saved in `GearItem.imageUrl`, `Trip.imageUrl`, or `User.avatarUrl`. Listing photos snapshot the gear URL. Database records never contain the PNG/JPEG bytes. Gear and avatar buckets are public image buckets with owner-scoped writes.

The original landing photo, four dashboard banners, and category illustrations now resolve through `NEXT_PUBLIC_ASSET_BASE_URL`. Local paths remain a working fallback until that variable is configured. Logos stay as small local SVGs. Marketplace photos require the seller's real image and do not show stock illustrations.

1. Apply `supabase/storage-policies.sql`, including the restrictive guard for administrator-managed `site-assets`.
2. Configure the project's public URL and **server-only** admin key in ignored `.env.local`. Never put the admin key in `NEXT_PUBLIC_*` variables.
3. Run `node scripts/upload-site-assets.mjs` to inspect the dry run, then `node scripts/upload-site-assets.mjs --upload`. It uploads the repo's 45 photos under a content-versioned directory and verifies every public response's MIME type and exact bytes. Re-running checks existing objects rather than overwriting them.
4. Set the printed `NEXT_PUBLIC_ASSET_BASE_URL` in Vercel Preview and Production, then rebuild. The directory is immutable and cached for a year; changing any source photo produces a new version directory.
5. Verify the landing, banners, category thumbnails, and a real user upload in the deployed browser. Inspect requests for successful remote image responses. Rollback can restore the previous public base URL and rebuild; retained local files also support an unconfigured deployment.

A bucket stores the original bytes; an image URL tells the browser where to fetch them. Next.js optimizes those remote photos on configured hosts. A public URL is readable by anyone who has it, so these buckets are only for shareable photos.

## Current production release

On December 15, 2026, release `bd5571584d6e8459733aa4aa67f5327ef68f3d81` was deployed to https://gear-pack.vercel.app in the existing `gear-pack` Vercel project. Deployment `4RAZCN17Lkfnr7wtcy7XK9sLRoHT` is ready. Application CI passed 480 tests and the production build. The canonical runtime passed 45 integration checks and 14 public-route checks. Guest trip/signup/return/reload and signed-in responsive layouts were verified in the browser; original data retention was verified. See [QA](QA.md#signed-in-layout-and-inbox-follow-up) for coverage and remaining provider checks. PR #29 remains open; production was deployed from the approved feature branch using the official Vercel CLI.
