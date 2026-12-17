## Current verification — December 17, 2026

PR #78 merged as `692d69f` and deployed. Final verification passed 1214 client/unit tests and 831 server tests, types, lint, build and exact-head CI. Production verification passed 207 integration checks and 14 public paths, retaining all 60 original core records and zero temporary accounts. The first expanded harness read the trip response under the wrong field; its corrected rerun passed.

PR #79 merged as `9dec42d` after exact-head CI passed 1216 client/unit tests, 831 server tests, types, lint and build. Local full tests were interrupted after host-load timeouts; 25 auth regressions passed on rerun. A focused client rerun exposed a test assertion checking before the invitation transition settled; the follow-up waits for the retained alert. Production verification follows deployment.

PR #77 merged as `2cddbed` and deployed. Final verification passed 1212 client/unit tests and 827 server tests; TypeScript, lint, production build and exact-head GitHub CI passed. Production verification passed 203 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts. A live browser verified unsigned demo trip navigation, unpacking, reload persistence and the optional account-creation link.

PR #76 merged as `231b364` and deployed. Final verification passed 1206 client/unit tests and 827 server tests; TypeScript, lint, production build and exact-head GitHub CI passed. Production verification passed 203 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #75 merged as `864d7d5` and deployed. Final serial verification passed 1187 client/unit tests and 827 server tests; TypeScript, lint, production build and exact-head GitHub CI passed. A concurrent local rerun encountered transaction-start timeouts under host load and was discarded; the serial rerun passed. Production verification passed 203 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #74 merged as `58428d1` and deployed. Stable verification passed 1166 client/unit tests and 827 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 203 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #73 merged as `dd41076` and deployed. Stable verification passed 1133 client/unit tests and 823 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Expanded production verification passed 203 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #71 merged as `36f531b` and deployed. Stable verification passed 1114 client/unit tests and 806 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #72 merged as `1228e54` and deployed. Stable verification passed 1117 client/unit tests and 822 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #70 merged as `a68faa1` and deployed. Stable verification passed 1110 client/unit tests and 793 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #69 merged as `0583083` and deployed. Stable verification passed 1091 client/unit tests and 793 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #68 merged as `715097e` and deployed. Stable verification passed 1063 client/unit tests and 793 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #67 merged as `1a2715b` and deployed. Stable verification passed 1049 client/unit tests and 786 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #66 merged as `5e95289` and deployed. Stable verification passed 1009 client/unit tests and 786 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #65 merged as `d76037e` and deployed. Stable verification passed 987 client/unit tests and 777 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #64 merged as `7c75bed` and deployed. Stable verification passed 963 client/unit tests and 777 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #63 merged as `9dbe803` and deployed. Final local suites passed 950 client/unit tests and 766 server tests; build, TypeScript, lint and exact-head GitHub CI passed. Production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts. A signed-in browser check verified friend selection, place search and Banff selection populating trip name/location without creating a real trip.

PR #62 merged as `03618e4` and deployed. The stable client/unit run passed 934 tests; build, TypeScript, lint and GitHub CI passed, including the exact release server suite. An initial local server run passed 672 tests with one concurrent cleanup timeout; its focused rerun passed all 25 auth tests. A later local run overlapped next-branch auth edits and is excluded from release evidence. Expanded production verification passed 200 integration checks and 14 public paths, preserving all 60 original core records with zero temporary accounts.

PR #61 merged as `21ae4ab` and deployed. Final local suites passed 906 client/unit tests and 662 server tests with a two-connection pool; build, TypeScript, lint and CI passed. Production verification passed 197 integration checks and 14 public paths, preserving all 60 original core records with no temporary accounts left.

A fresh production browser tab verified friends-first demo trip creation, closet selection, carrying and packing, persistence across reload, crew chat, and return to the trip. The optional account link reached the signed-in import review using the existing Google session; it did not create a real trip or message real contacts.

PR #60 merged as `aa7d2b8` and deployed. Local suites passed 890 client/unit tests and 645 server tests; build, TypeScript, lint and CI passed. Expanded production verification passed 197 checks and 14 public paths, preserving all 60 original core records with no temporary accounts left.

PR #59 merged as `3a99b0d` and deployed. Local suites passed 868 client/unit tests and 635 server tests before the additional 11-test kit selection fix. Build, TypeScript, lint and updated GitHub CI passed. Production verification passed 197 integration checks and 14 public paths, with all 60 original core records retained and zero temporary accounts.

PR #58 merged as `572ce03` and deployed. Final local suites passed 843 client/unit tests and 626 server tests; build and CI passed. Expanded production verification passed 197 checks including trip/notification paging contracts, plus 14 public paths, with the same retention result.

PR #57 merged as `002847f` and deployed to the canonical production site. Final local suites passed 812 client/unit tests and 576 isolated PostgreSQL server tests. Production build, TypeScript, ESLint and GitHub CI passed. Production verification passed 189 integration checks and 14 public paths; cleanup preserved all 60 pre-existing core records and left zero temporary accounts.

PR #56 merged as `151c991` and deployed to the canonical production site. The release passed 779 client/unit tests, 556 isolated PostgreSQL server tests, production build, TypeScript, ESLint, and GitHub CI. Fourteen production public entry and redirect checks passed. Its production verification passed 189 integration checks and 14 public paths; cleanup preserved all 60 pre-existing core records and left zero temporary accounts.

PR #55 passed 189 production integration checks and 14 public path checks. Cleanup preserved all 60 pre-existing core records and left zero temporary accounts. Hosted Storage lifecycle protection separately passed 16 deletion-state and late-upload checks.

**Unresolved browser result:** the current in-app browser renders the demo and can load routes, but several button clicks leave the visible state unchanged, including demo navigation and trip entry. The signed-in trip controls showed the same symptom. No source cause or console error has been established; compiler-transformed component tests and a temporary SSR hydration/navigation test passed. Independent Chrome native control also timed out. These controls need an independent real-browser check before claiming all live interactions work.

Public email confirmation and password-recovery delivery remain unverified with a controlled mailbox. PackBot remains unavailable by request because its configured provider credentials are rejected. Provider-side conversation deletion and sustained production load remain outside the verified coverage.

Sections below are historical release records. Their counts, provider status, and earlier UI descriptions apply to those releases only; current status above takes precedence.

## Invitation and editor lifecycle

Trip invitations lock involved accounts before friendship checks, so queued creation or acceptance cannot pass committed deletion intent. Declines remain available. Trip lists omit deleting organizers/crew. Trip creation, invitation responses and assignment editors fence old-session completions and preserve recoverable failures. Python GPX importer now matches connected-route metrics and route source provenance; nine importer tests pass.

## Closet and GPX import integrity

Legacy friend-closet reads and trip planning context use repeatable snapshots for access and data, omit deleting friends and source organizers, and force private notes out of friend responses. GPX metrics and the start point use connected segments; author/point links cannot be mistaken for route provenance, and valid closing-tag whitespace is accepted.

## Trip access and session recovery

Trip details authorize and read in one repeatable database snapshot. Deleting viewers/organizers are denied and deleting crew identities are omitted; crew closet proposals exclude deleting owners. Chat sidebar responses cannot overwrite a newer request or another account. Notification mutation failures after access loss clear private bodies immediately; old-account failures do not toast into a new session. Demo destination choices preserve location and keyboard focus, and GPX routes require a connected segment.

## Live image lifecycle verification

December 17: 184 production integration checks and 14 public paths passed after the scoped Storage write guard was installed. A separate 16-check disposable-account test covered every deletion state, late signed-upload denial, unchanged denied-write metadata, and service cleanup. All 60 original core records remained and zero temporary accounts were left.

## Marketplace inventory and place search

Private listings and reservations use independent 30-row cursor pages instead of a fixed 100-row cutoff. Retries retain rows and cursor; account changes or lost access clear private results. Reservation queries exclude deleting sellers before the page limit, and seller conversation lookup is bounded to current buyers. Destination search retains distinct GeoNames identities and adds district details or coordinates only when names collide.

## Shared photo references and provider avatar finalization

New project image references acquire sorted actor/source account locks, reject deletion intent, and recheck metadata and discard tombstones under upload locks. Account cleanup clears matching foreign avatar, trip and listing photo references before removing the source owner's bytes; replacements and unrelated files remain intact. Cleanup attempt leases fence reference writes, with Storage calls outside transactions.

Google avatar caches use immutable UUID paths. Finalization rechecks account deletion and the current avatar, preserving a newer manual photo or concurrent winner. Exact unused paths receive durable discard intent and bounded cleanup retries.

The separate Supabase image lifecycle SQL rejects metadata inserts/updates after persisted deletion intent, including completed jobs, while preserving deletion and public reads. It requires hosted preflight and application; local tests alone do not establish hosted protection. Release-specific integrated/CI/deployment evidence is recorded on the pull request.

## Marketplace handoff and closet lifecycle

Sale confirmation requires the seller's reviewed buyer, reservation deadline, and listing revision. The locked mutation rejects a replaced, renewed, expired, or missing reservation snapshot. Buyer identity remains private; public listings exclude deleting sellers before pagination. Private marketplace lists filter CAD and hide deleting counterpart identities.

Marketplace controls bind mutations to the expected signed-in viewer. Listing forms reset on account or selected-gear changes and ignore late publication results. Closet editors reset by account/item; late saves or deletes cannot close a new session. Gear creation/updates acquire account deletion locks before item/upload locks and reject durable deletion intent. Safe removal remains supported.

Regression coverage includes competing buyers, renewed holds, pending deletion, private read boundaries, account handoffs, and real PostgreSQL queued lock ordering. Release-specific integrated, CI, and production verification follows on the pull request. No schema migration is needed.

## Account handoffs, inbox lifecycle, and forecast sharing

Trip import reviews and persisted choices are scoped to the authenticated account. Create/apply actions also compare the reviewed account with the current server session, so switching accounts in another tab cannot submit an old review under the new account. Login route-prop changes reset the form; late requests from unmounted forms are ignored. Transient trip-import failures use the dashboard retry path without losing the URL.

Notification reads and counts use a repeatable authorization snapshot; read mutations hold the account deletion lock. Forbidden inbox responses clear private UI state. Search rejects deleting callers, and friends exclude blocked or deleting targets through relational filtering.

Trip cards use stable date inputs to avoid repeat requests during unrelated rendering. Successful forecasts share a bounded, 60-second in-process cache with concurrent request coalescing; failures are evicted immediately. Authentication still runs on every action. Friend avatars use appropriately sized optimized images where supported and retain accessible failure fallbacks. This does not claim sustained production load or measured image-byte savings.

Friend request creation/acceptance hold sorted account locks before friendship locks, and pending/sent lists omit deleting targets. Decline/cancellation remain available. GPX import accepts valid trailing XML comments and route fallback when tracks are empty; multiple distinct routes are rejected explicitly. Forecast widgets validate complete numeric arrays and offer retry for temporary failures. Trip date validation rejects impossible calendar days while preserving supported ISO timestamps.

Release-specific integrated tests, CI, and deployment verification are recorded on the pull request. No schema migration is required.

## Closet pagination and search privacy

Friend closets now use 30-item cursor pages with fresh authorization in each repeatable snapshot. Tests cover identical timestamps, complete pagination, block/deletion changes, note omission, failed loads, selection retention, and late responses. The web page and native API share the service; Load more is explicit.

Profile blocks in either direction take precedence. Search excludes pending-deletion candidates using a bounded ID check and discovers people by names/usernames. Search dialogs and message badges isolate account state, reject stale results, and clear private state after authentication loss. Dialogs capture the opener before descendant autofocus and restore it after closing or reopening.

Release-specific CI and runtime evidence is recorded on the pull request. No schema migration is required.

## Demo recovery and trip proposal follow-up

Demo chat/draft/reservation state survives reload in the current tab, with separate custom-trip histories. Route changes and failed authentication preserve the intended demo destination. Basecamp’s crew-chat shortcut uses its featured trip. Removed the legacy browser-data download recovery menu.

Real PostgreSQL regressions reproduce friendship blocks while trip imports and gear proposals wait on item locks. Writes now hold sorted account, gear, and complete friendship locks, then recheck access; valid third-party carriers remain supported. Physical gear returns still settle after blocking. Gear cannot be retired with an active or reserved listing. Destination search ignores a response that finishes while its form is disabled.

Trip packing and closet reads use one authorization snapshot and reject accounts pending deletion. Settings preserves successful server redirects; social tabs synchronize their URLs. Upload cleanup retains its retry queue when browser storage writes fail.

Release test and deployment evidence is recorded on the pull request.

## Bounded messaging and rendering release

Message refreshes now use a durable per-conversation revision journal with 100-change pages and 2,000 retained entries. Regression coverage includes concurrent commits, expired cursors, historical edits/reactions/deletions, deleted history anchors, account cascades, access revocation, lost authentication, late send completion, and out-of-page active conversations. Reactions serialize permission checks with writes; history authorization and data share a repeatable snapshot.

Notifications reject stale polls, serialize read actions, clear private notices after session loss, and disable deleted-trip links while retaining read history. Demo sample packing survives reload; reset clears sample packing separately from custom plans. Responsive image sizing and modal focus/target fixes have component coverage. Search/trip database tests verify relational access and bounded query counts, without claiming measured production latency.

Final CI, migration, runtime, and retained-data evidence is recorded in the release pull request. Custom SMTP and PackBot remain unavailable; real email confirmation requires an email controlled by the user.

# Cleanup verification

Release history; the latest reliability verification is recorded first below.

## Trip picker and review recovery — December 16, 2026

Eight failing component regressions reproduced premature dialog dismissal, closet-load failure without retry, stale selections across trips or refreshed gear, late request completion affecting another trip, cached friends exposed during reload, and editable review choices during saving. The gear picker and invitation dialog now guard pending requests and scope state to their trip/account. Failed closet loads offer retry without claiming that the closet is empty. Gear already present in refreshed trip data is removed from the selected count. Reviews lock submitted choices and ignore late completions from another source trip.

All 410 client/unit tests passed with two local workers; all 21 focused picker/invitation/review tests passed, including nine new regression cases. The initial unrestricted local run encountered worker-start and unrelated timeout failures, so it is not counted as a pass. Clean non-incremental TypeScript and ESLint passed with zero errors and six existing image warnings. No schema changes are required. CI and deployment evidence are recorded in the release pull request. Fresh visual browser verification remains unavailable; custom SMTP and PackBot remain deferred.

## Account saves and marketplace refreshes — December 16, 2026

Six new component regressions reproduced stale marketplace controls after refreshed reservation/sale data, editable account fields during saves, and profile submission during avatar upload. Marketplace controls now reset when the authoritative reservation or viewer changes, while preserving a successful local reservation across unchanged server data. Account saves use a synchronous guard, lock the submitted fields, and preserve input when a request fails.

All 401 client/unit tests passed, including eight new regression cases for those failures, unchanged reservation snapshots, and viewer changes. No schema changes are required. Application CI and deployment verification are recorded in the linked release pull request. Fresh visual browser verification remains unavailable; custom SMTP and PackBot remain deferred.

Two CI attempts failed before checkout because Docker Hub's authentication endpoint returned HTTP 429. The PostgreSQL 16 fixture now uses Docker's official public ECR mirror, pinned to the verified image digest. This changes only the disposable CI database image source.

## Blocked physical returns through the API — December 15, 2026

The first live interaction-release pass exposed an API preflight mismatch: the locked service allowed an existing physical loan to be returned after blocking, but the API rejected the request before reaching it. The preflight now permits only the assigned carrier's return request and the owner's receipt confirmation after recorded pickup. Other mutations, wrong roles, and returns before pickup remain denied. A database-backed API regression covers those boundaries and repeat receipt confirmation.

The initial production pass passed 183 feature checks but failed seven return/deletion checks; it is not counted as a successful feature pass. All 70 unsigned API boundaries, 14 public routes, and 8 CAD checks passed. All 57 pre-existing core records were retained and all disposable accounts were removed. The follow-up release's final live results are recorded in its pull request.

## Interaction and access recovery — December 15, 2026

Local verification passed **355 database-backed tests and 393 client/unit tests (748 total)**, TypeScript, and ESLint with zero errors and six existing native-image warnings. The production webpack build passed. No schema migration is needed for this release.

New regressions exercise queued sends after blocking/departure, group friendship races, deleted reply/edit tombstones, canonical native registration, failed OAuth profile sync and chosen-username recovery, trip invitation blocks and privacy, concurrent invitations, and physical return after a block. Client cases cover lost compose drafts on editing/navigation, pending trip dialogs and duplicate submissions, category-fetch retry, demo chat/draft isolation, carrier packing state, selected gear retention when the crew changes, and storage quota failures.

The local browser origin was denied by the browser permission gate, so this pass does not claim fresh rendered UI or complete keyboard/screen-reader verification. The production release's API checks are reported in its pull request after deployment. Email templates remain gated by custom SMTP and dashboard access; the user has no sender domain and chose to keep PackBot unavailable for now.

## Latest reliability verification — December 15, 2026

- Database-backed suite: **340/340 passed** against isolated local PostgreSQL.
- Client and unit suites: **367/367 passed** across 57 files.
- TypeScript and production webpack build: passed.
- ESLint: zero errors, six existing native-image warnings.
- Focused regressions include friendship/block concurrency, duplicate profile provisioning, reservation expiry, notification destinations, returned-gear progress, image disposal races, assistant deadlines/replay/leases, kit retry idempotence, and deletion attempt fencing.

Five authentication email templates preserve `{{ .ConfirmationURL }}` and use the original outdoor photo, concise copy, and a green primary button. Six focused template tests passed as part of the unit suite. Browser access denied both hosted Supabase editing and the local visual preview; hosted template publication and visual mailbox verification are not claimed complete. The user's received reset-email screenshot verifies delivery to that mailbox, not completion of recovery or confirmation.

A read-only Backboard assistant lookup returned HTTP 401 with the configured production credentials. Provider failures are handled and tested, but genuine production replies remain blocked pending updated credentials. Moderator access was configured for the uniquely verified `zaif` account. No real conversations or listings were used to test moderation.

## Reliability production release

[PR #32](https://github.com/zaifnatra/gear-pack/pull/32) merged as `6d4609fea7aedf46dab20d74cb284bf7181eec99` after application CI passed, and deployed to [GearPack](https://gear-pack.vercel.app) as Vercel deployment `JA7NL4Q24x4LdAx8DrfhmxCgGb73`.

All **178 live feature checks, 70 unsigned API boundaries, 14 public entry/deep links, and 8 CAD marketplace checks passed**. The route harness was updated to expect the already-shipped Canadian marketplace copy. New live cases exercised carrier/quantity reassignment, owner approval, carrier acceptance, pickup permissions, unreturned-loan deletion guards, return requests and receipt confirmation, retained gear ownership, reviewed source kits, fresh invitations, and idempotent import/application retries. These checks used only disposable synthetic accounts, trips, messages, reports, and photos. All test accounts and uploaded photos were removed.

The two additive private-table migrations completed on Supabase. All 147 pre-release records remain present, Prisma reports no schema drift, and `DiscardedUpload`/`AssistantTurnLease` have RLS enabled with direct reads denied to `anon` and `authenticated`. This verifies record retention and functional behavior, not sustained capacity or a complete browser/accessibility audit.

The themed email templates are committed but **not applied to hosted Supabase**. Browser permissions blocked dashboard editing and visual preview. The built-in sender/footer may remain provider-branded; configuring a verified custom SMTP sender is separate work. Production PackBot still needs valid credentials after the read-only assistant lookup returned 401. The user's screenshot confirms reset-email delivery, while actual signup confirmation and password-change completion remain unverified.

## Earlier automated results

| Check                                            | Result                                                                                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database-backed services, actions, and API tests | 216 passed                                                                                                                                        |
| Client component and unit tests                  | 191 passed                                                                                                                                        |
| TypeScript                                       | Passed                                                                                                                                            |
| Production build                                 | Passed with `next build --webpack`; this run's default Turbopack build was blocked by the local environment's subprocess port-binding restriction |
| ESLint                                           | No errors; 10 warnings concern native image elements                                                                                              |
| npm dependency audit                             | 0 vulnerabilities                                                                                                                                 |

Server tests used isolated PostgreSQL databases named `gearpack_test`, `gearpack_migrations_test`, and `gearpack_verify_test` on `127.0.0.1:55432`. The final full server suite passed on `gearpack_verify_test`, initialized using all five committed migrations. A Prisma schema diff confirmed no drift. A second fresh database, `gearpack_final_test`, also applied all five migrations with no Prisma schema drift. The category seed script was verified locally. Fixtures were cleared after testing. The test cleanup helper rejects non-local connections and database names without the `_test` suffix.

## What was exercised

| Area                  | Verified behavior                                                                                                                                                                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API access            | The original 55 authenticated route handlers and eight new marketplace handlers reject unauthenticated requests. Existing API tests also exercise successful requests, invalid input, and ownership failures.                                                                                                                 |
| Web action access     | Missing sessions, forged user IDs, stranger closet reads, someone else's notifications and friend requests, invited-user packing mutations, and outsider message-history reads are rejected.                                                                                                                                  |
| Auth                  | Input validation, username resolution, duplicate signup, profile creation, provider failures, Google error handling, password visibility, reset-link flow, and preserving entered fields after failure. Provider responses are mocked.                                                                                        |
| Gear                  | Create, edit, delete, ownership, zero/invalid weights, search, category filters, sorting, unknown-weight disclosure, filtered CSV download, and opening/closing the editor.                                                                                                                                                   |
| Trips                 | Creation and date validation, accepted-member listing, invitations, visibility rules, search and Upcoming/Past/All filters, manual creation controls, errors, and explicitly opening PackBot.                                                                                                                                 |
| Browser planner       | Signup-free trip creation, shared/personal gear, edits, confirmations/removal, packing filters, multiple plans, persistence after remount, corrupt-data recovery, storage failures, and valid/invalid cross-tab updates. JSON backup validation and CSV escaping/formula protection have unit coverage.                       |
| Inbox regressions     | Concurrent DM/trip-chat creation, legacy DM adoption, reopening archives, idempotent delivery, rich replies, read-marker isolation and identical timestamps, departed-member/blocked-DM access, source-specific notification resolution, unread-first ordering, older history, per-chat drafts, and stale-response isolation. |
| Packing               | Owned gear only, bulk selection deduplication, simultaneous additions, packed status, request failures, confirmation/cancellation, and removing trip gear while preserving closet items.                                                                                                                                      |
| Crew check            | Per-carrier listed weights and quantities, unknown measurements, carriers who have left the accepted crew, shared owners who need handoff confirmation, entry-level packing counts, and empty-state guidance.                                                                                                                 |
| Simpler planning flow | Direct next-trip links, first-trip creation links, optional route-detail disclosure, opening the created trip, shared/personal packing views, hiding packed entries, excluding already-listed gear, retaining failed selections, and empty-closet guidance.                                                                   |
| PackBot tools         | Real tool tests reject outsiders, invited users, foreign equipment, invalid carriers/quantities, mixed-ownership partial writes, invalid trip dates/URLs/coordinates, and duplicates. Tool dispatch binds mutations to the authenticated caller rather than a model-provided user ID. External forecast responses are mocked. |
| Friends               | Search, requests, acceptance/decline, cancellation, closet access, blocked-profile filtering, and retaining one user's block when the other unblocks.                                                                                                                                                                         |
| Messages              | Conversation reuse, friendship and membership checks, send/reply/edit/delete/react, archive/read/unread behavior, pagination, cross-conversation reply rejection, opening a trip's selected chat, keyboard selection, and retaining failed drafts.                                                                            |
| Profile/settings      | Partial profile updates, saving edits and preserving failed edits, password matching, appearance controls, account-deletion cancellation, and deletion failures.                                                                                                                                                              |
| Account deletion      | Application data stays intact if privileged auth deletion is unavailable or fails. Successful removal is tested with a mocked admin provider.                                                                                                                                                                                 |
| Weather               | Date validation, aggregate forecast values, missing locations, empty responses, provider failures, and weather-code mapping. External responses are mocked.                                                                                                                                                                   |
| Links                 | Unsafe image/trail URL schemes are rejected.                                                                                                                                                                                                                                                                                  |

## Marketplace and database coverage

Marketplace tests cover public projections, API authentication, seller ownership, simultaneous buyers, repeated reservations, expiration, cancellations, withdrawals, sold state, buyer-scoped conversations, global blocks, notification writes, and conflicts between listing, packing, and deletion. Client tests cover listing forms and reservation/seller controls with failure recovery. Database tests verify RLS and PUBLIC grants, quantity/weight/date/coordinate constraints, duplicate packing rows, and account deletion with marketplace records. Legacy invalid rows and duplicate packing entries halt the security migration with diagnostics and rollback, without deletion.

## Visual checks

The original image-led welcome screen was inspected during the earlier cleanup. This pass inspected the new signup-free landing page and working browser planner at 1280 × 900 and 390 × 844. It exercised item creation/editing, shared/personal views, quantities and weights, packed filtering, trip details, multiple plans, reload persistence, removal confirmation/cancellation, the contextual collaboration prompt, and actual CSV download; the downloaded file contents were verified. The mobile form was adjusted to stack its fields and primary action. The revised Basecamp and crew-check preview were inspected at 1280 × 900 and 390 × 844. The mobile document width matched the viewport with no horizontal overflow. The simplified dashboard preserves the photograph and puts the next-trip action first. The crew-check sample shows missing carrier/weight decisions and a shared owner outside the joined crew; the listed-weight disclosure was opened in the browser and remained readable on mobile. Preview section links use native anchors so they can scroll the nested desktop content area. The preview uses the same Basecamp view and crew-check component as authenticated pages and is clearly marked as sample data.

Public marketplace browsing, search/no-results/reset, listing details, contextual sign-in links, and mobile width were inspected using a disposable sample listing. Missing photos use an explicit placeholder, and mobile details appear before the description. No live sale or real payment was performed.

## Deployment verification still required

Signed-in chat and notification controls were exercised with component tests and real database-backed service/API tests. They have not been tested between two live authenticated browser sessions. The original local regression pass had no live provider credentials. The subsequent launch pass configured the existing Supabase/Vercel project; its results are recorded below. Backboard responses remain unverified. Automated tests verify application behavior with isolated data and mocked provider responses; they do not prove live Google OAuth redirects, email delivery, storage policies, auth-account deletion, or real PackBot responses.

The full signed-in website still needs a browser pass against a configured development environment, including actual uploads and messaging between two accounts. There is no billing integration. The new migration baseline is verified for empty databases; an existing database needs comparison and baselining before deployment. Apply and verify the included Storage ownership policies against real Supabase before release. Shared rate limiting, bounded AI execution, marketplace moderation/report review, and durable deletion remain release requirements; see [PRODUCT_STRATEGY.md](PRODUCT_STRATEGY.md). Signup-free browser plans stay on the current device and are not automatically copied into an account. The notification panel displays twenty entries, prioritizing unread ones. Chat uses visibility-aware polling rather than realtime delivery. See [SYSTEMS_AUDIT.md](SYSTEMS_AUDIT.md) for the measured performance comparison and remaining limits. This report does not claim that every external integration or every button has been exercised in a live browser.

## Bucket-backed site-photo follow-up

The landing, four banners, and category images now resolve from a configurable public bucket directory. Ten focused unit cases cover remote/local URL resolution and invalid configuration; the full client/unit suite has 191 passing tests. The upload dry run inventories 45 photos (19.39 MB). Its upload path checks remote MIME types and exact bytes; All 45 photos were subsequently uploaded to the restored project and their public MIME types and exact bytes verified. The production build passes with the image URL configuration.

## Live launch preparation

The existing Supabase `gear-pack` project was resumed with explicit user approval. Application data and schema were backed up locally, restored into a disposable database, and all four upgrade migrations tested against that copy. A baseline comparison identified only the missing reports table; it was reconciled before establishing the baseline and applying migrations live. Every original application record and field was verified retained afterward, all five migration records are completed, and Prisma reports no drift.

Storage ownership policies were applied before uploading 45 versioned site photos; every public image response was verified for MIME type and exact bytes. Vercel Preview/Production are configured with the public asset directory and a bounded pool. The existing Supabase admin key was added as a server-only Secret after explicit user approval.

A temporary-account live integration pass against the local production build and real Supabase verified provider sign-in/profile sync, owner upload/public display, denial of cross-account file mutation and direct table access, guest discovery, reservation conflicts, buyer–seller messaging/retry/read markers, outsider conversation denial, notifications, deletion guards, deleting a reserving buyer, release/re-reservation, seller-confirmed sale, and retained closet gear. Only the synthetic accounts/image were removed. Google OAuth, email delivery, Backboard, multi-account browser interactions and the deployed Vercel runtime still need their own verification.

## Interactive demo and visual cleanup

The landing now uses the original hiking photograph, a single main action, and a compact product preview. `/try` and `/preview` open a populated demo with sample trips, crew activity, a working shared-gear claim/packing flow, carried-weight totals, and session-only chat. Personal plans remain separately stored at `/try/plan`; previous browser data is preserved. Desktop and mobile navigation expose the same demo sections. Authenticated Basecamp shows the signed-in user's recent notifications, scoped by user ID, instead of invented activity. Marketplace, trip, closet and inbox layouts were simplified, keeping existing controls.

All 200 client/unit tests passed after the design changes, including meaningful demo claim-to-packing and chat-across-views regressions. Lint reports no errors and ten existing image warnings. The Supabase production callback is now allowlisted with specific user approval. The first Vercel preview built successfully and its public photos, guest flow, mobile width, marketplace, and canonical auth redirect were checked. Temporary automation bypass entries created by CLI inspection were revoked; preview authentication remains enabled.

The demo marketplace now remains inside the app, including sample reservations and seller-specific chat. The live marketplace and personal planner share the same navigation/header; route-level checks confirm these do not encounter a signup wall. All decorative arrow icons and glyphs were removed, and the preference is recorded in personal and project instructions.

## Friends’ closets as the core flow

Basecamp now opens friends’ closets directly. Both demo and real trip creation choose friends before trip details or gear. Shared gear selection includes accepted friends who joined the trip; gear ownership stays with its owner, marketplace conflicts remain guarded, and private notes are excluded from friend and trip reads. The demo supports choosing friends, selecting their gear, and assigning what to take. The packing-list download and backup/restore menu were removed. Legacy personal plans continue to be retained on the device. The complete backend suite passed 234 tests after these changes, and 212 client/unit tests passed.

Final aggregation: 240 backend tests and 212 client/unit tests passed. Lint reports zero errors and nine image warnings. The trip packing GET API now requires accepted membership, including for public trips; six additional regressions cover outsiders, invited/declined friends, private notes, and neighboring packing endpoints.

## Production verification — December 15, 2026

Release `ea6582150cd8304ffccfbaa057f30afdeb438b9f` was pushed to PR #29 and deployed to https://gear-pack.vercel.app using the existing Vercel project. GitHub application CI passed all checks, including 452 tests, migrations, types, lint, build, and dependency audit. The optional Claude review failed before producing review output (`is_error: true`); it is not a passing review.

All 44 integration checks passed against the canonical Vercel runtime and real Supabase: authentication/profile synchronization, image upload and public bytes, cross-account Storage denial, direct database access denial, listing discovery/reservations, messaging/retry/read markers, notifications, account deletion and reservation release, friendships, private-note omission, invitations, and shared friend gear with preserved ownership/default carrier. Two response-field assumptions in the smoke harness were corrected before the successful full run. Only synthetic accounts and their test image were removed. All 114 original application rows remain present with zero changed original fields.

The production browser pass verified the photo-backed landing, signup-free demo, friends-first trip builder, gear selection, packing/carrying totals, and public marketplace within the consistent app shell. Google OAuth, email delivery, Backboard responses, and two live signed-in browser sessions remain unverified. The infrastructure and scaling limits described above still apply; this is not a claim that every external integration or every live button has been exercised.

## Guest-trip continuation follow-up

Creating a demo trip now shows an optional account-creation action while retaining the packing view. The trip's selected friends, gear, ownership, carrier, and packed state survive page navigation in the current tab using validated session storage, with a memory fallback when storage is blocked. Signup opens directly and offers a return link to that trip. Demo branding opens Basecamp instead of the landing; legacy planner detours remain removed. Email-confirmation callbacks preserve safe in-app destinations.

Production email and username login, wrong-password rejection, browser sign-in to the dashboard, and browser sign-out passed using a disposable administratively confirmed account. Supabase rejects reserved `example.com` signup addresses, so public signup and confirmation-email delivery require a real controlled mailbox and remain unverified. Sample friends and gear are not migrated into real accounts.

Login, signup, and password reset now share the app's plain light background, restrained typography, original outdoor photo, and concise friends/gear copy. The mobile layout uses a short photo header instead of a large floating rounded card; authentication branding returns to the demo, preserving a demo-trip return destination when present.

Final release `c25d7906f4232de367f203115829c35a4729acf0` passed application CI with 243 backend and 218 client/unit tests, types, lint, production build, and dependency audit. It is deployed at the canonical Vercel URL. Fourteen public entry/deep-link checks passed, including protected-route redirects preserving the sign-in destination. A live browser created a demo trip, changed carrying/packed state, opened signup, returned to the trip, and reloaded with state intact. The new signup layout was inspected at desktop and 390-pixel mobile widths without horizontal overflow. Real mailbox signup/confirmation is pending user participation; the optional Claude review remains failed without a completed review.

## Signed-in layout and inbox follow-up

Production Google sign-in was subsequently verified through the real provider and returned to the intended Trips page. Google still displays the Supabase authentication hostname; custom app branding requires Google brand verification. Public email signup/confirmation delivery remains unverified.

Signed-in layout fixes compact the tablet sidebar/search, remove duplicate branding, correct input utility padding through CSS layers, and remove the persistent assistant launcher while preserving the sidebar entry. Messages use a content-width breakpoint for readable list/detail navigation, inline options, independent history scrolling, and a growing composer. Read markers only advance at the visible bottom. Loaded older messages refresh at a slower cadence; failed friend loads retry the friend request. Notification links support marketplace listings and reject unsafe destinations. Deleted newest messages no longer hide earlier live unread previews. New messages share creation/update timestamps to avoid false edited labels.

The full local suite passed 244 backend tests and 236 client/unit tests. The production build passed; lint has zero errors and eight native-image warnings. Synthetic accounts were used for desktop, 859-pixel tablet, and 390-pixel phone browser layout checks, preserving the real user's conversations. The phone document width matched its viewport, the composer stayed visible, and list/detail navigation worked. No real contacts were messaged.

Release `bd5571584d6e8459733aa4aa67f5327ef68f3d81` subsequently passed application CI and was deployed to the canonical site. All 45 live integration checks and 14 public-route checks passed, including new-message timestamp equality. Synthetic layout and smoke accounts/images were removed. The deployed Trips search and simplified shell were verified in the browser. The optional Claude review failed without producing a completed review.

## Production connection follow-up

The final retention check encountered Supabase's session-pool client limit. Runtime configuration now uses the transaction pooler on port 6543 with `DATABASE_POOL_MAX=2`; migration tooling retains port 5432. A hosted connection and read-only transaction passed before rollout. Source inspection found transaction-scoped advisory locks and no session-state dependencies in the Prisma pg adapter configuration. Database URLs are stored as Vercel Secrets.

Release `0c3e453` deployed successfully to the canonical site with this configuration. All 45 live integration checks and 14 public-route checks passed again; only disposable test accounts and their uploaded image were removed. All 114 original records remain present. Two original fields changed: conversation `updatedAt` and participant `lastReadAt`, consistent with normal messaging activity. This is functional verification, not a sustained load test. Public email signup/confirmation delivery and real Backboard responses remain unverified. Both Claude workflows were removed in PR #29; the default-branch removal takes effect when that PR is merged.

## Comprehensive feature pass — December 15, 2026

Release `c87900c` passed application CI and is deployed at the canonical site (Vercel deployment `dy9VjNkNbLqdK6g3rJs2ko36JzZg`). The full local suites passed 257 backend and 255 client/unit tests. Types, production build and migration checks pass; lint reports zero errors and eight existing native-image warnings. Source/service fixes cover avatar ownership, ordinary/contextual chat separation, blocked/unrelated trip invitations, owned-photo account deletion, long-name provisioning, weather recovery/deadlines, waitlist controls, assistant recovery/dismissal, interrupted settings actions, and custom demo chat context.

All 151 comprehensive production checks passed with disposable fixtures, including profile CRUD, real avatar/gear Storage bytes and cross-account denial, gear editing/deletion/validation, trip invitations/packing/bulk gear/crew chat/deletion, DM replies/edits/deletes/reactions/archive/reopen/pagination/read markers, notification updates, blocking, reports for synthetic content, reservation cancellation/withdrawal/sale, search privacy, live weather, and a four-request concurrent read. Account deletion was explicitly tested while the account still owned an uploaded photo; its Storage metadata was removed and another owner's image retained. All test accounts and uploads were removed. This small concurrent check is not sustained load or capacity testing.

Directly inventoried route exports yielded 63 protected API methods; all returned 401 to live unsigned requests. Fourteen public entry/deep-link/guard checks also passed. Browser checks verified the guest plan and demo marketplace, then actual signed-in avatar upload/profile persistence, gear create/edit, solo trip creation using native keyboard date entry, closet-to-trip selection, packing/reload persistence, assistant Escape dismissal and Google login. The synthetic browser account, avatar, gear and trip were removed, and the original Google session restored.

[FEATURE_AUDIT.md](FEATURE_AUDIT.md) records every feature area and the remaining gaps. Email delivery/confirmation/recovery, completing password changes, real Backboard responses, a complete assistive-technology audit, every live UI control, sustained load and recovery drills are not claimed verified. Moderation controls, shared rate limiting, durable cross-provider deletion retries, and the missing signed-in carrier/quantity controls remain next-phase work.

## Handoff and safety release

The final broad run passed 307 backend and 286 client/unit tests. An additional overdue physical-loan regression passed with all 26 marketplace tests. Types, production build, and lint pass (zero errors, eight existing native-image warnings). The additive migration preserves legacy manifests with pending consent; it does not infer approval from packed flags. Browser verification was denied for the production origin. Moderator access is disabled until verified account UUIDs are configured in the server-only `GEARPACK_MODERATOR_IDS` variable. Maintenance requires server-only `CRON_SECRET`; its daily schedule is not an instant or unlimited-capacity worker.

### PackBot account lifecycle follow-up

PackBot history and assistant lease acquisition, validation and persistence now check durable account deletion intent. History is limited to 30 provider reads per minute per account, checks the caller before dispatch and checks again before returning private content. Assistant local writes acquire the account deletion lock before the lease row; provider requests execute after transactions close. A provider request already dispatched cannot be recalled when deletion begins.

Account deletion currently removes application data, protected photos and the Supabase Auth user. It does not delete Backboard thread data; logout can also clear the local thread reference. Provider-held conversation deletion and retention verification remain deferred with the unavailable PackBot credentials. No real Backboard requests were made for this follow-up.

### Inbox account lifecycle follow-up

Sidebar, native conversation pages, deep links and unread counts now check the caller's durable deletion intent in the same repeatable snapshot as data. Direct-message eligibility excludes deleting participants through a relational anti-join before pagination; message history and delta sync reuse that eligibility check. Native group rosters omit deleting identities. Existing group message sender, reply and reaction identity fields retain their current contract until database deletion; that narrower identity redaction remains a separate limitation.
