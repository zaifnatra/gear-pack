# GearPack

![Mountain hiking landscape used on the GearPack welcome screen](public/signinpicture.jpeg)

GearPack lets hiking friends browse each other’s gear closets and build trips from what the crew already owns. Explore without signup; sign in to plan together or buy and sell used gear locally.

## Tech stack

| Layer          | Technology                                  | How it is used                                                                                                                                                        |
| -------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application    | Next.js 16 App Router, React 19, TypeScript | Server-rendered pages, interactive forms, server actions, and a versioned HTTP API in one app.                                                                        |
| UI             | Tailwind CSS 4, Lucide, Framer Motion       | Responsive layouts, icons, and optional interface transitions. Inter and Outfit fonts are self-hosted.                                                                |
| Browser plans  | React external store, localStorage, Zod     | Signup-free trip/packing state on the current device, with validated local persistence.                                                                               |
| Authentication | Supabase Auth and SSR                       | Email/password and Google sign-in; session cookies for the website and bearer tokens for native clients.                                                              |
| Data           | PostgreSQL, Prisma 7, `pg` adapter          | Users, equipment, trips, packing lists, friendships, messages, notifications, and marketplace reservations.                                                           |
| Images         | Supabase Storage                            | Uploaded gear, trip, and profile images. Site photography can be published from `public/` to a versioned public bucket; the app resolves its URLs from configuration. |
| Validation     | Zod                                         | Validates form and API inputs before writing data.                                                                                                                    |
| Assistant      | Backboard                                   | Deferred integration. PackBot is hidden from the app shell while provider access is unavailable; stored service code retains its account gate.                        |
| Weather        | Open-Meteo                                  | Forecast data for trip coordinates and dates.                                                                                                                         |
| Destinations   | GeoNames / Open-Meteo, GPX, Scrapling       | Canadian place search and local route measurements; Scrapling parses authorized GPX exports in the offline Python importer.                                           |
| Testing        | Vitest, Testing Library, Happy DOM          | Database-backed service/API tests, interactive component tests, and unit tests.                                                                                       |
| Delivery       | Vercel, GitHub Actions, Docker              | Vercel hosts Next.js; GitHub Actions runs checks. Docker provides an optional application container.                                                                  |

## How it works

The website and native API share the same service layer. Pages load data on the server; client components handle searches, forms, dialogs, and messaging. Server actions resolve the signed-in user from their session, while API routes validate bearer tokens.

```mermaid
flowchart TD
    Demo[Interactive demo · friends and their closets] --> Choose[Choose friends then their gear]
    Choose --> Guest[Trip packing plan]
    Guest --> Local[(Browser storage)]
    Browser[Website · React UI] --> Pages[Next.js server pages]
    Browser --> Actions[Server actions]
    Native[Native clients] --> API["HTTP API · /api/v1"]
    Pages --> Session[Supabase session cookies]
    Actions --> Session
    API --> Token[Supabase bearer-token authentication]
    Session --> Services[Shared services · validation and access checks]
    Token --> Services
    Services --> Prisma[Prisma · pg adapter]
    Prisma --> DB[(PostgreSQL)]
    Browser --> Storage[Supabase Storage · user images]
    Browser --> Photos[Versioned public site-photo URLs]
    Photos --> AssetBucket[Supabase Storage · site-assets]
    Services --> Weather[Open-Meteo · weather]
    Services -. deferred .-> AI[Backboard · PackBot]
```

Adding gear to a trip verifies accepted membership. Shared gear can come from the caller or an accepted friend who has joined the trip; personal gear must belong to the caller. Ownership stays with the closet owner.

```mermaid
sequenceDiagram
    participant UI as Trip packing list
    participant Action as Server action
    participant Auth as Supabase Auth
    participant Service as Trip gear service
    participant DB as PostgreSQL
    UI->>Action: Add selected gear IDs
    Action->>Auth: Resolve session user
    Auth-->>Action: Authenticated user ID
    Action->>Service: Verify accepted trip membership
    Service->>DB: Check membership, friendship, and closet access
    Service->>DB: Add equipment to the packing list
    DB-->>Service: Saved records
    Service-->>Action: Success or a useful error
    Action-->>UI: Refresh the list or show the error
```

Borrowing tracks consent and possession separately. Owners approve lending, carriers accept carrying, and the owner confirms pickup. The carrier requests return; the owner confirms receipt. Outstanding physical loans prevent overlapping use or deletion of the gear, trip, or affected account.

Basecamp projects a personal action inbox from current invitations and gear commitments: approvals, pickup, packing, and returns. Bounded database queries recheck membership, blocking, and deleting accounts; actual outstanding returns remain available to the parties involved. Actions link to the exact trip and gear row.

Friends’ closets load 30 items per page and recheck friendship, blocks, and account availability on every page. Shared trip choices also use 30-row pages and check that both friends have joined an ongoing trip. Load more retains the current selection.

Friends’ closets support photo browsing, category filters, and a reviewable selection with known weight totals. The trip picker offers only ongoing or upcoming trips both people have joined. Adding selected gear creates proposals; the server still checks current membership and friendship, and the owner confirms the commitment. Retired or listed gear cannot be newly packed, including when a closet update races with selection.

Trip dates are validated as real calendar days. GPX import accepts one route or track at a time and calculates distance without joining separate segments. Weather comes from Open-Meteo within the next 16 days, with clear availability messages for past or distant trips and explicit dates for partial forecasts. Temporary failures offer retry; identical server forecast requests share a bounded 60-second cache. Account-scoped trip reviews are checked again against the current session before saving.

Each trip shows a next action based on the current user's role and recorded gear state. Its link opens the correct packing view and focuses the relevant item. After a trip, recorded returns take priority. Crew details remain available behind a disclosure; progress describes the listed gear rather than a trail-readiness score.

## Messaging and rendering

Trip history and invitations load 30 records per page. Search and upcoming/past/all filters run on the server before pagination; counts describe the full matching history. Trip cards return active crew counts rather than every crew identity.

Notifications load 20 records per page, unread first. Counts and bodies share an authorization snapshot. Older history can be loaded explicitly; badge polling continues while browsing it. Read actions and new inbox events refresh the current page.

Chats retain an unconfirmed message’s exact payload and delivery key across conversation switches, so retries can recover the original message. Chats load the newest 30 messages and page older history using message sequence cursors. Refreshes use a per-conversation revision journal: at most 100 changes per request, with the newest 2,000 retained. An expired cursor resets to a fresh snapshot. Authorization and message reads share a database snapshot; the browser clears conversation content when access or authentication is lost.

```mermaid
sequenceDiagram
    participant UI as Chat
    participant Service as Message service
    participant DB as PostgreSQL
    UI->>Service: Open conversation
    Service->>DB: Verify access and read snapshot + revision
    DB-->>UI: Newest 30 messages and cursor
    UI->>Service: Refresh after cursor
    Service->>DB: Verify access and read bounded changes
    DB-->>UI: Changed messages, removed IDs, next cursor
```

Trip access and search use relational predicates instead of fetching the caller’s entire social graph. Gear cards declare responsive image widths; dialogs restore focus to their opener. These changes bound work and improve navigation, without claiming a measured end-to-end speedup.

## Hikes and places

Choose friends first, then search for a Canadian place or import an authorized GPX route in the trip form. A selected place supplies coordinates; GPX supplies the route name, starting point, calculated distance, and elevation gain when every point has elevation. Manual entry remains available. Changing the location clears stale route coordinates and derived measurements. The trip forecast uses its saved coordinates.

```mermaid
flowchart LR
    Friends[Choose friends] --> Details[Trip destination]
    Places[Canadian place search] --> Details
    GPX[Local GPX file] --> Parse[Browser parser · measured route details]
    Parse --> Details
    Details --> Save[Save trip metadata]
    Save --> Closets[Choose gear from friends' closets]
    Save --> Forecast[Forecast at saved coordinates]
```

GPX track points stay on the device; only trip details are saved. Separate track segments remain separate when measuring distance and gain. Place search uses GeoNames via Open-Meteo, not an AllTrails trail catalog. GPX measurements are estimates; difficulty, walking time, closures, and access conditions are not inferred. See [hike import setup](docs/HIKE_PLANNING.md) for the pinned Scrapling importer and data-source limits.

Demo messages, drafts, and reservations are validated and retained in the current tab. Custom plans keep separate conversation histories; sample interactions do not create live transactions.

The demo prioritizes an existing saved plan on Basecamp, supports working overnight and day-hike packing lists that survive reload in the current tab, and keeps navigation URLs aligned with the selected section. Five primary destinations stay visible on mobile; used gear remains a secondary destination.

Guests can also add a destination to their demo trip. Route details survive packing changes and appear in the account import review, alongside a fresh date and explicit mapping to real friends and gear. Review retry identifiers and choices stay available in memory when browser storage writes fail.

```mermaid
stateDiagram-v2
    [*] --> Proposed: Choose closet gear
    Proposed --> Confirmed: Owner and carrier accept
    Confirmed --> PickedUp: Owner confirms pickup
    PickedUp --> Returning: Carrier requests return
    Returning --> Returned: Owner confirms receipt
```

## Data model

A user owns equipment and can organize or join trips. `TripGear` connects equipment to a trip and tracks its carrier, quantity, approvals, physical pickup, return, and packed status. Conversations have their own participants, messages, and reactions.

```mermaid
erDiagram
    USER ||--o{ GEAR_ITEM : owns
    CATEGORY ||--o{ GEAR_ITEM : classifies
    USER ||--o{ TRIP : organizes
    USER ||--o{ PARTICIPANT : joins
    TRIP ||--o{ PARTICIPANT : includes
    TRIP ||--o{ TRIP_GEAR : packs
    GEAR_ITEM ||--o{ TRIP_GEAR : supplies
    USER ||--o{ FRIENDSHIP : connects
    USER ||--o{ CONVERSATION_PARTICIPANT : joins
    CONVERSATION ||--o{ CONVERSATION_PARTICIPANT : includes
    CONVERSATION ||--o{ MESSAGE : contains
    USER ||--o{ MESSAGE : sends
    MESSAGE ||--o{ REACTION : receives
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ MARKETPLACE_LISTING : sells
    GEAR_ITEM ||--o| MARKETPLACE_LISTING : snapshots
    MARKETPLACE_LISTING ||--o{ CONVERSATION : inquiries
```

Site photos use `NEXT_PUBLIC_ASSET_BASE_URL` after a verified bucket upload; local images remain the development fallback. User uploads save only their Storage URL in PostgreSQL. See [image setup](docs/DEPLOYMENT.md#site-photos-and-image-urls).

## Marketplace

The marketplace targets Canadian local pickup with prices in CAD. Visitors browse `/marketplace` without signup. Sellers publish a snapshot of an owned closet item; buyers reserve it for 24 hours and arrange pickup in a private conversation. The seller marks it sold after pickup. There is no platform fee or online payment processing.

```mermaid
stateDiagram-v2
    [*] --> Available: Publish closet item
    Available --> Reserved: Buyer reserves
    Reserved --> Available: Cancel or expire after 24 hours
    Reserved --> Sold: Seller confirms pickup
    Available --> Withdrawn: Seller withdraws
    Reserved --> Withdrawn: Seller withdraws
    Withdrawn --> Available: Republish
```

Transactions serialize changes per item, and database constraints protect price, ownership references, and reservation state. Completing a reserved sale checks the seller’s reviewed buyer, deadline, and listing revision; changed reservations require a fresh confirmation. Public responses exclude private closet notes and buyer identity. Selling and packing use shared locks to avoid conflicting assignments. See [database security](docs/DATABASE_SECURITY.md) for RLS, Storage setup, connection limits, and deployment checks.

Pickup screens show the next action and reservation deadline in the viewer's time zone. Open pickup lists refresh when a hold expires, and seller lists put active pickups first. New listings, reservations, and buyer–seller chats coordinate with account deletion and blocking under database locks. Expired reservations no longer expose the former buyer's conversation in the seller's active listing data.

## Run locally

Use Node.js 24 and npm:

```bash
nvm use
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). The welcome screen and [interactive demo](http://localhost:3000/try) work without credentials. After signup, a review screen lets you map a demo plan to your own real gear and accepted friends, with fresh dates. Sample friends and gear are never copied into a real account. Import requests keep the same retry identifier until successful. [Personal packing plans](http://localhost:3000/try/plan) are saved locally, separately from demo data. Online collaboration and cloud data require Supabase and PostgreSQL configuration; see [setup instructions](docs/SETUP.md).

```bash
npm run check        # Types, lint, component tests, and unit tests
npm run test:server  # Requires a local disposable *_test PostgreSQL database
npm run build        # Production build
```

Server tests create and delete fixtures, so they refuse connections to non-local databases or databases without the `_test` suffix. GitHub Actions provisions a dedicated test database.

## Code map

| Location               | Responsibility                                             |
| ---------------------- | ---------------------------------------------------------- |
| `src/app`              | Pages, server actions, and `/api/v1` route handlers        |
| `src/components`       | UI for auth, Basecamp, equipment, trips, friends, and chat |
| `src/lib/services`     | Shared application logic and access checks                 |
| `src/lib/supabase`     | Session, bearer-token, and server-only admin clients       |
| `src/lib/ai`           | PackBot tools, preferences, and outdoor integrations       |
| `src/proxy.ts`         | Refreshes web sessions and redirects protected routes      |
| `prisma/schema.prisma` | PostgreSQL data model                                      |
| `public`               | Logos, background photos, and category images              |

Messaging uses idempotent retry identifiers and sequence-based read markers. Notifications are created transactionally with their source request or invite. See the [systems audit](docs/SYSTEMS_AUDIT.md) for measured query improvements and verification limits.

Trip pages include shared/personal packing lists and a crew check for approvals, pickups, returns, and confirmed weight. Confirmed kits can be reviewed for a new trip; borrowed items need fresh crew membership and fresh approval. PackBot has no billing integration yet. New databases use committed migrations; existing databases need a reviewed baseline. See [setup instructions](docs/SETUP.md), [deployment instructions](docs/DEPLOYMENT.md), and [product research](docs/PRODUCT_RESEARCH.md).

## Operations

Write limits use hashed, atomic PostgreSQL buckets shared across Vercel instances. Account deletion records a durable job before removing owned photos, the Supabase Auth account, and application data. Failed jobs retain only a phase label and retry through an authenticated daily maintenance endpoint. Workers fence results by attempt number and use bounded concurrent batches and provider deadlines; stale attempts cannot overwrite newer completion. Set the server-only `CRON_SECRET` before enabling the cron; failed jobs also support an immediate user retry.

Next.js request-error instrumentation writes sanitized route-template events to Vercel runtime logs. It excludes request headers, query strings, and raw error messages. External alert delivery is not configured.

PackBot requests use an expiring per-user PostgreSQL lease, bounded provider reads, and replay-checked tool calls. Provider I/O stays outside database transactions. PackBot is intentionally unavailable for now after production credentials returned 401 in a read-only health check.

GearPack authentication email subjects and HTML are generated by `node scripts/build-auth-email-templates.mjs`. See [template setup](supabase/templates/README.md); hosted Supabase requires custom SMTP before these templates can be edited; sender setup and dashboard access remain pending. Template changes preserve the provider's one-time confirmation links.
