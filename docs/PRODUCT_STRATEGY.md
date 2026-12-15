> Confirmed product direction: GearPack starts with friends’ gear closets. Organizers choose the friends joining a trip, browse gear the crew already owns, and decide what to take. Marketplace supports unused gear; it is a secondary flow.

# GearPack: a crew packing product

Decision proposed on December 14, 2026. Initial audience: people organizing overnight trips for small hiking groups. Product recommendations below are hypotheses to validate with real crews, not evidence of demand or a guaranteed moat.

**Research update:** [PRODUCT_RESEARCH.md](PRODUCT_RESEARCH.md) identifies direct competitors in group requirements and shared packing. The narrower hypothesis is now handling owner/carrier handoffs and reconfirmation when the crew changes, with easy repeat-trip reuse. It also records the interface simplifications implemented after that research. Shared packing alone is not a credible uniqueness claim.

## The product problem

GearPack currently combines an inventory, trip CRUD, a social graph, chat, weather, and PackBot. Each is useful, but the combination makes the user do the coordination. A trip organizer still has to determine what the group needs, reconcile everyone's equipment, assign carriers, chase confirmations, and remember what worked last time.

The narrow promise should be: **Everyone knows what to bring, who carries it, and what is still unresolved.** Preserve the original hiking photography and restrained UI. Make the trip packing plan the center of the experience.

The strongest existing foundation is the relationship between `Participant`, `TripGear`, equipment ownership, sharing, and carrier assignment. The first crew-check panel now exposes recorded per-person loads, missing weights, unresolved carriers, and packing confirmations. This is a useful first slice, not the finished differentiator.

## Competitive reality

[Packstack](https://www.packstack.io/) advertises gear closets, multiple packs per trip, weight analysis, reusable kits, shareable trip lists, and AI integrations. [PackWizard](https://www.packwizard.com/) advertises a product catalog, shareable lists, and automated weight-saving suggestions. [LighterPack](https://lighterpack.com/) already serves basic shareable gear lists.

Those public feature descriptions make another gear tracker or general AI assistant a weak positioning choice. They do not prove competitors lack any particular group feature. Our hypothesis is that resolving real crew decisions and learning from repeated trips can be a better reason to switch.

## The distinctive experience: crew packing plans that learn

1. **Start with what the crew owns.** Import a CSV, add the trip, invite two or three people, and nominate equipment from personal closets. Let an invitee review the trip before doing a full inventory setup; joining and editing still require authentication.
2. **Make requirements explicit.** Organizers choose a reusable requirement template. Items fulfill capabilities such as shelter places or a shared cooking setup, with quantities and capacities recorded by the user. Item names alone must not imply capability, completeness, or suitability.
3. **Resolve the plan together.** Highlight uncovered requirements, overlapping shared equipment, missing measurements, and assignments awaiting acceptance. Suggest allocations only among nominated equipment and willing carriers, honoring user-entered constraints. Never remove equipment or change someone's commitment automatically.
4. **Show a proposed change before applying it.** For example, four hikers nominate two four-person tents. Once the crew confirms capacity and suitability, the app can propose leaving one behind and show the known weight difference. Preserve the organizer's override and its reason.
5. **Take the manifest with you.** Offer a printable trip sheet first, then a private offline view. Public or guest links must have explicit, limited scopes and be revocable; do not expose private locations or closets by default.
6. **Learn after the trip.** Ask three quick questions: what was used, what was unnecessary, and what was missing. Keep the completed manifest unchanged. Use those explicit answers to improve that crew's next plan.

Example output: “Alex has accepted the tent. Sam has not confirmed the stove. The filter has no carrier and no recorded weight.” This is more actionable than an unexplained readiness score.

## What could become a moat

The first rules and charts are easy to copy. A potential advantage develops from a crew's reusable equipment commitments, ownership and borrowing relationships, trip-specific overrides, and confirmed post-trip outcomes. Each completed trip reduces the work of organizing the next one.

```mermaid
flowchart LR
    Inventory[Crew-owned equipment] --> Plan[Requirements and proposed assignments]
    Plan --> Accept[People accept commitments]
    Accept --> Manifest[Completed trip manifest]
    Manifest --> Feedback[Explicit post-trip feedback]
    Feedback --> Templates[Better personal and crew templates]
    Templates --> Plan
```

Keep this history private by default. Personalization works for a single crew; community-wide recommendations can wait for enough opt-in, comparable data. Do not claim that more rows automatically create a data moat. Test whether the history actually improves repeat-trip planning.

## Engineering assessment

| Priority                  | Current evidence                                                                                                                                                                       | What needs to change                                                                                                                                                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before staging            | GitHub requires `test`; CI previously named its job `check`.                                                                                                                           | Job is now `test`. Open a PR so CI runs; the workflow triggers on PRs to main, not feature-branch pushes.                                                                                                                                                                                               |
| Before staging            | PackBot tools wrote directly to Prisma, bypassing manual-flow ownership rules.                                                                                                         | Fixed gear planning to use a validated transaction with caller membership, owned equipment, accepted carriers, bounded quantities, and duplicate suppression. Trip creation now uses shared validation and rate limiting. Regression tests cover the real tools.                                        |
| Before staging            | No migration history was committed.                                                                                                                                                    | Initial migration added and verified on an empty disposable database. New deployments use `migrate deploy`. Existing databases need a schema comparison and baseline procedure, not an initial migration blindly applied over existing tables.                                                          |
| Before inviting users     | Browser uploads use public Storage with root-level paths. Application Prisma tables have no RLS policies in the schema migration.                                                      | Use per-user upload paths and owner policies, bucket file restrictions, and orphan cleanup. Explicitly disable direct Data API access to app tables or apply tested RLS; web authorization does not protect an independently exposed Data API. Public image URLs should be a deliberate product choice. |
| Before inviting users     | Rate limits live in a process-local Map; `pg` pool limits were previously implicit.                                                                                                    | Runtime pool now defaults to five connections per instance; validate aggregate capacity and add a shared limiter or platform limits. Add AI spend limits before enabling PackBot.                                                                                                                       |
| Before inviting users     | PackBot polls in the request; repeated `requires_action` states do not advance its loop counter.                                                                                       | Add an absolute deadline, bounded tool execution, idempotency keys, and a real provider status-refresh mechanism. For the first beta, keep PackBot disabled until its live protocol and costs are verified. Core packing must work without it.                                                          |
| Before inviting users     | Account deletion removes Supabase Auth before the Prisma row; the second operation can fail.                                                                                           | Use a durable deletion request with retries and reconciliation, including stored images and external assistant data. Two providers cannot be made atomic with a local database transaction.                                                                                                             |
| Before group optimization | `TripGear` points at live equipment; deleting equipment cascades trip entries and editing weights changes historical results. No database unique constraint covers `(tripId, gearId)`. | Snapshot completed manifests, model archive/deletion intentionally, and add the unique constraint after checking existing duplicates. Shared allocation must use the same invariant on every write path.                                                                                                |
| Before group optimization | Equipment has nullable weights and vague temperature ratings; ownership quantity, carry mode, shelter capacity, and requirement coverage are absent.                                   | Record units and provenance, distinguish base/worn/consumable weights, and add user-confirmed capabilities. Treat missing values as unknown. Do not infer trail suitability from a category or generate a “safe” verdict.                                                                               |
| During beta               | Chat polls every three seconds; production error handling mainly uses console output.                                                                                                  | Start with modest use and measure polling/query cost. Add request IDs, error reporting, slow-query tracking, provider latency/cost metrics, and actionable operational alerts. Realtime is a measured follow-up, not a prerequisite.                                                                    |

Keep the Next.js monolith and PostgreSQL. A deterministic packing engine should be a pure module with versioned rules, wrapped by shared authorized services. AI may explain or propose changes; it must not own permission checks, arithmetic, or final commitments. There is no reason to add microservices or a vector database for the first beta.

## Release sequence

| Release   | Scope                                                                                                         | Exit evidence                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staging   | Auth, inventory, trip invitations, shared packing, crew check; migrations and hosting configured.             | Two real test accounts complete the full journey, uploads and cross-account access checked, database restored from a backup, deployment rollback rehearsed. |
| Crew beta | CSV import, explicit shared requirements, accepted assignments, a printable manifest, tiny post-trip debrief. | Five crews actually complete trips; organizer feedback identifies unresolved decisions and friction.                                                        |
| Reuse     | Saved crew templates, historical snapshots, proposed allocations and change explanations.                     | Organizers voluntarily use it for their next trip and report less coordination work.                                                                        |
| Expansion | Private offline manifests, borrowing reservations, club workspaces, optional grounded PackBot.                | Observed demand and support load justify each addition.                                                                                                     |

Keep the activity view focused on the crew and its trip. Avoid a public social network, huge gear catalog, native apps, or checkout in this release. Test willingness to pay later with organizers for reusable crew planning; keep invitee participation low friction.

## Validation plan

Recruit ten small crews through organizers you can speak to directly. Measure time from trip creation to the first accepted shared assignment, invite acceptance, manually unresolved decisions, percentage of nominated gear confirmed packed, and repeat use on the next trip. Compare organizer-reported coordination time with how they planned their previous trip. Record corrections to suggested requirements or allocations.

An initial experiment target is five crews completing a real trip and at least three choosing GearPack again for their next trip. These are decision thresholds for a pilot, not industry benchmarks. If people only use the inventory or stop after an import, reconsider the group-planning hypothesis before building a recommendation dataset.

## Deployment choice

Use **Vercel for Next.js and Supabase for Auth, PostgreSQL, and Storage**, initially in nearby regions. This keeps the current stack and minimizes operational work. [Vercel supports Next.js directly](https://vercel.com/docs/frameworks/full-stack/nextjs); [Supabase documents deployment-specific connection options](https://supabase.com/docs/guides/database/connecting-to-postgres).

The existing Vercel and Supabase projects are now configured. A tested preview was deployed from commit `16015c6`; the subsequent design pass replaces the empty-form entry with an interactive demo. Production runtime verification follows deployment. See [DEPLOYMENT.md](DEPLOYMENT.md) for the concrete staging setup and verification procedure.
