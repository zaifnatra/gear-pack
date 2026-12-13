# GearPack

![Mountain hiking landscape used on the GearPack welcome screen](public/signinpicture.jpeg)

GearPack helps hikers organize equipment, build trip packing lists, and coordinate adventures with friends. It combines a gear closet, trip planning, messaging, and an optional outdoor assistant.

## Tech stack

| Layer          | Technology                                  | How it is used                                                                                                            |
| -------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Application    | Next.js 16 App Router, React 19, TypeScript | Server-rendered pages, interactive forms, server actions, and a versioned HTTP API in one app.                            |
| UI             | Tailwind CSS 4, Lucide, Framer Motion       | Responsive layouts, icons, and sidebar transitions. Inter and Outfit fonts are self-hosted.                               |
| Authentication | Supabase Auth and SSR                       | Email/password and Google sign-in; session cookies for the website and bearer tokens for native clients.                  |
| Data           | PostgreSQL, Prisma 7, `pg` adapter          | Users, equipment, trips, packing lists, friendships, messages, and notifications.                                         |
| Images         | Supabase Storage                            | Uploaded gear, trip, and profile images. Static background photography lives in `public/`.                                |
| Validation     | Zod                                         | Validates form and API inputs before writing data.                                                                        |
| Assistant      | Backboard                                   | PackBot threads, conversation history, and tool calls for outdoor planning. Access is gated by the user's `isPaid` field. |
| Weather        | Open-Meteo                                  | Forecast data for trip coordinates and dates.                                                                             |
| Testing        | Vitest, Testing Library, Happy DOM          | Database-backed service/API tests, interactive component tests, and unit tests.                                           |
| Delivery       | GitHub Actions, Docker                      | Automated checks and a single application container.                                                                      |

## How it works

The website and native API share the same service layer. Pages load data on the server; client components handle searches, forms, dialogs, and messaging. Server actions resolve the signed-in user from their session, while API routes validate bearer tokens.

```mermaid
flowchart TD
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
    Browser --> Storage[Supabase Storage · images]
    Services --> Weather[Open-Meteo · weather]
    Services --> AI[Backboard · PackBot]
```

For example, adding gear to a trip follows this path. Both the website and API verify membership; the service also checks that the equipment belongs to the caller.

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
    Service->>DB: Check membership and gear ownership
    Service->>DB: Add equipment to the packing list
    DB-->>Service: Saved records
    Service-->>Action: Success or a useful error
    Action-->>UI: Refresh the list or show the error
```

## Data model

A user owns equipment and can organize or join trips. `TripGear` connects equipment to a trip and tracks its carrier and packed status. Conversations have their own participants, messages, and reactions.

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
```

## Run locally

Use Node.js 24 and npm:

```bash
nvm use
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). The welcome screen and [read-only Basecamp preview](http://localhost:3000/preview) work without credentials. Sign-in and saved data require Supabase and PostgreSQL configuration; see [setup instructions](docs/SETUP.md).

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

PackBot has no billing integration yet. Development uses `prisma db push`; production needs an established migration baseline. Detailed configuration lives in [setup instructions](docs/SETUP.md), with implementation notes in [CLAUDE.md](CLAUDE.md).
