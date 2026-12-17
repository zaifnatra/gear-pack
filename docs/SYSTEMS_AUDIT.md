## Current status

This document preserves the earlier systems audit. Its browser backup/download UI, legacy guest planner descriptions, test counts, and provider limits are historical. GearPack now centers friends' closets, a populated demo, reviewed trip import, owner/carrier commitments, and Canadian local-pickup marketplace reservations. Packing downloads and browser backup/restore menus were removed.

See [QA](QA.md) for current release evidence and unresolved browser/provider checks, [feature audit](FEATURE_AUDIT.md) for coverage, and the [README](../README.md) for the current architecture. Historical performance measurements below remain local benchmarks, not production speed claims.

# Usability and system reliability audit

Updated December 14, 2026. This audit builds on [product research](PRODUCT_RESEARCH.md) for small hiking crews and organizers.

## What changed

Visitors can now create real trips and packing lists at `/try` without signing up or configuring a backend. Plans persist in browser storage; shared and personal gear, carriers, quantities, weights, packing confirmations, editing/removal, multiple trips, CSV download, and JSON backup/restore are supported. Guest plans remain on that browser/device and are **not automatically imported into an account**. Online invitations, messaging, synchronization, and PackBot still require an account and configured providers. Clearing browser data can remove guest plans; the interface offers backups and preserves corrupt original data for recovery.

The welcome screen retains the repository's hiking photograph. “Start packing” is its dominant action, with sign-in secondary. Login and signup also provide “Use without an account.”

## Usability decisions

Hick–Hyman law informs limiting competing choices where people are making a decision; it is not a rule to hide every feature or minimize every click. This pass uses a single starting action, two task-based packing views, and visible labels for names and confirmations. No time-to-task improvement is claimed without real user sessions.

[Progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) informs keeping route details, trip management, quantities/weights, and backup controls available on demand. Message actions now sit behind one native “Message options” disclosure rather than an invisible hover-only toolbar. Shared gear and personal gear remain visible choices because they determine the packing task.

Error prevention and recovery are explicit: destructive browser-plan changes have confirmation; failed messages retain their draft and retry identity; failed notification mutations preserve unread status; corrupt backups do not replace a valid plan; invalid saved data remains recoverable. Labels, native controls, focus outlines, larger message action targets, multiline composition, and darker primary buttons support keyboard, touch, and text legibility. Responsive browser checks complement component tests; they are not a full assistive-technology audit.

## Fixed failures

| System                | Failure                                                                                                                                                          | Correction                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Direct chats          | Named one-to-one chats bypassed reuse; concurrent opens could duplicate a DM; archived chats stayed hidden when reopened.                                        | Canonical pair key, database transaction lock, adoption of existing history, and explicit unarchive.                                                                                                                           |
| Message delivery      | A retry after a lost response could deliver twice.                                                                                                               | Client retry identifier, uniqueness constraint, and a per-conversation transaction lock; repeated delivery returns the same message. Web and API accept the identifier.                                                        |
| Read status           | Only opening a chat marked read; timestamps could swallow messages not yet displayed.                                                                            | A read marker through the last fetched message and monotonic sequence-based tracking. Same-timestamp messages remain distinguishable.                                                                                          |
| Chat UI               | Late responses could populate the wrong chat; switching could leak one conversation's draft into another; older messages were inaccessible.                      | Keyed conversation panes, stale-response guards, separate drafts, and paginated older-history loading that survives refresh.                                                                                                   |
| Message controls      | Hover-only controls were hard to discover on touch; old-page edits/reactions could stay stale.                                                                   | One native options disclosure, explicit labels, and refresh of the affected message. Deleted messages expose no actions or reactions.                                                                                          |
| Trip invitations      | A notification could open the trip but offer no way to accept it.                                                                                                | A pending invitee sees direct join/decline controls on the trip page; accepted-membership guards still protect packing and chat.                                                                                               |
| Crew chat             | Concurrent creation could fail; new joiners were missing from existing chats; departed participants remained in inboxes; trips with chat could fail deletion.    | Serialized creation, membership synchronization, accepted-member inbox checks, and cascading trip-chat deletion.                                                                                                               |
| Notifications         | Answering one friend request marked every request read; cancelled requests and answered invites left stale alerts.                                               | Notifications carry a source request/trip ID, and updates target only that source.                                                                                                                                             |
| Notification delivery | Request/invitation creation could succeed without its notification.                                                                                              | Both writes share a database transaction.                                                                                                                                                                                      |
| Notification UI       | Clickable rows lacked keyboard semantics; older unread alerts could disappear behind twenty newer read alerts; polling could overlap or reject without handling. | Full-row links/buttons, Escape dismissal, unread-first ordering, useful loading/error states, and visibility-aware polling. The panel still shows at most twenty notifications; “Mark all read” applies to all unread entries. |
| Blocking              | An existing DM could still be read or written after a block.                                                                                                     | Direct-chat membership guards, inbox filtering, and unread-query filtering enforce either person's block. Shared crew chats retain their own trip-membership model.                                                            |
| Data exposure         | Trip listings included complete participant user records.                                                                                                        | Listings return only public identity fields.                                                                                                                                                                                   |

## Performance evidence

The unread-message counter now performs one indexed SQL query rather than reading memberships and counting messages separately for each conversation. Composite indexes support message pagination and notification filtering. Hidden/offline tabs pause polls; requests do not overlap; local inbox changes refresh badges. Notification bodies load when the panel opens. Server rendering shares session/profile lookups within that request. PackBot history is loaded when the assistant opens.

`node scripts/benchmark-inbox.mjs` compares the former count shape with the current query using disposable local fixtures, 100 messages per conversation, one warm-up, and fifteen samples. Counts are checked for equality; fixtures are removed afterwards. The script refuses non-local databases and names without the `_test` suffix.

| Conversations | Messages | Former queries | Current queries | Former median | Current median | Local speedup |
| ------------- | -------- | -------------- | --------------- | ------------- | -------------- | ------------- |
| 1             | 100      | 2              | 1               | 0.462 ms      | 0.371 ms       | 1.24×         |
| 10            | 1,000    | 11             | 1               | 1.630 ms      | 0.460 ms       | 3.54×         |
| 100           | 10,000   | 101            | 1               | 3.584 ms      | 0.594 ms       | 6.04×         |

These are local database timings, not end-to-end production latency or a promise that the app is 100× faster. Remote database latency, connection pooling, data size, and real traffic will change the result. Chat still uses short polling rather than realtime subscriptions. In-memory rate limits remain per-instance and need shared deployment infrastructure.

## Marketplace and database hardening

The first marketplace release supports public browse, closet-backed listing snapshots, 24-hour reservations, local pickup, and buyer–seller chat without a platform fee. Per-item transaction locks and database constraints protect reservation state and packing/sale conflicts. Missing photos are explicitly labeled rather than illustrated with stock gear. Public responses exclude buyer identity and private closet fields.

The security migration enables RLS and revokes browser-role/PUBLIC access to application tables; authenticated server services remain the access boundary. Owner-scoped Storage policies are provided separately for Supabase. Migration preflight rejects invalid legacy rows without deleting them. Runtime pools are bounded, and avatar downloads enforce source, redirect, size, time, and file-signature checks. See [DATABASE_SECURITY.md](DATABASE_SECURITY.md).

## Verification limits

See [QA.md](QA.md) for the latest automated and browser results. Backend services/API handlers use real isolated PostgreSQL fixtures; provider-dependent operations are mocked. Component tests exercise chat and notification interactions, race/failure cases, and the guest planner. Live multi-account browser messaging, OAuth, email, storage policies, and actual PackBot responses cannot be verified without a configured staging environment. The initial pass was local; the subsequent launch preparation is recorded in QA.md.

## Trip page query measurement — December 17

A disposable transaction with 30,000 accepted trips measured the new trip feed's SQL using EXPLAIN ANALYZE: counts 39.53 ms, all page 43.47 ms, upcoming page 37.10 ms, selective search 33.23 ms. Existing participant and trip indexes were used. Top-N sorts used 41 KB and 32 KB without disk spills; all fixture writes were rolled back. These are single local warm-cache measurements, not production latency or a sustained load test. No additional index was justified by this run.
