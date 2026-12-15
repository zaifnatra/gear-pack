# Local setup and checks

## Start locally

Use Node.js 24 (`nvm use`) and npm.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). The welcome screen renders immediately. Authentication and saved data need the Supabase and database setup below. Without authentication credentials, the login page shows a configuration notice.

### Connect Supabase

1. Create a Supabase project. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`.
2. Set `DATABASE_URL` to the PostgreSQL connection for application queries. For Supabase on Vercel, use the transaction pooler on port 6543 and set `DATABASE_POOL_MAX=2`. Use port 5432 for the direct/session migration connection in `DIRECT_URL`. Local PostgreSQL can use its normal direct connection for both.
3. Set `NEXT_PUBLIC_APP_ORIGIN` to the actual app URL. In Supabase Auth URL Configuration, set the site URL and allow `/auth/callback` on your local and deployed origins.
4. To enable Google sign-in, configure the Google provider in Supabase Auth. Google credentials belong in Supabase’s provider configuration.
5. Apply `supabase/storage-policies.sql` before deploying the uploader. It provisions public `gear` and `avatars` image buckets with owner-folder write policies and restrictive guards. New uploads use verified user IDs and UUID filenames; migrate legacy root-level objects deliberately. Publish site photos with `scripts/upload-site-assets.mjs` and configure `NEXT_PUBLIC_ASSET_BASE_URL`; see [image setup](DEPLOYMENT.md#site-photos-and-image-urls).
6. Apply the schema and seed the categories on your development database:

```bash
npx prisma migrate deploy
npx prisma db seed
```

The Prisma CLI also reads `.env.local`. A committed initial migration creates a new empty application database. For an existing database, compare the schema and establish its baseline before running deployment migrations; see [deployment instructions](DEPLOYMENT.md). If you use `migrate dev`, `SHADOW_DATABASE_URL` must point to a **separate disposable database**.

`SUPABASE_SERVICE_ROLE_KEY` is only needed for server-side admin operations. Keep it server-only.

### Optional PackBot

Set the Backboard variables listed in `../.env.example` to enable the AI integration. PackBot is currently gated by the user’s `isPaid` database field; there is no billing flow. See [CLAUDE.md](../CLAUDE.md) for architecture details.

## Checks

```bash
npm run check         # TypeScript, ESLint, client tests, and unit tests
npm run build         # Production build
npm run test:server   # Database-backed action/API tests
```

Server tests need a dedicated disposable PostgreSQL database. Copy `.env.test.example` to `.env.test`, then apply the schema using the same connection:

```bash
cp .env.test.example .env.test
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gearpack_test npx prisma migrate deploy
npm run test:server
```

Use the test database only: server tests create and delete fixtures. An explicitly supplied environment variable overrides the dotenv files. GitHub Actions provisions its own PostgreSQL database and runs checks, server tests, the build, and the dependency audit without production credentials.

## Docker

GearPack is one Next.js application: UI, route handlers, and server actions share a runtime. Start one development container:

```bash
docker compose up --build
```

The app is available at [localhost:3000](http://localhost:3000), with source files mounted for live updates. It reads your mounted `.env.local`; the database is configured separately. A production image is available with `docker build --target runner -t gearpack .`. Public environment variables must be provided when building the application for your deployment.
