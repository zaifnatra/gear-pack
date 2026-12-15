# Feature audit — December 15, 2026

This is a feature-by-feature verification record and prioritized next phase. It supersedes older pre-launch verification limits in the historical audit documents. Passing tests cover the cases listed here; they do not prove every possible combination, provider failure, or production load level.

## Coverage matrix

| Feature | Verification | Remaining gap |
| --- | --- | --- |
| Landing and demo navigation | Desktop/mobile browser checks, public entry/deep-link checks, component regressions | Broader keyboard/screen-reader audit |
| Signup-free trip planning | Browser friend selection, closet gear selection, carrying/packing, reload, optional signup; component state/recovery tests | Reviewed import is implemented; sample identities are never copied into real accounts |
| Demo chat and marketplace | Browser sample reservation/cancellation, seller chat, crew chat; per-trip message/navigation regression | Demo is explicitly sample data |
| Email/username login, Google, logout | Real production browser login, invalid-password error, intended redirect, reload persistence, logout/route guards, Google return | Public email delivery needs custom SMTP; complete confirmation/recovery remains unverified |
| Profile and avatars | Profile CRUD API, owner-folder Storage upload/public bytes, actual browser upload/save/reload, client upload failure/auth-expiry/retry regressions | Broader avatar format/device checks |
| Appearance/settings | Component theme controls and interrupted-deletion retry regression | Broader visual theme/accessibility audit |
| Closet gear | Live create/read/edit/delete, weight/name/URL validation, owner/outsider checks, real image upload/bytes; local transaction tests | Broader image/device checks; reviewed imports and reusable kits are implemented |
| Friends/closets | Live request/accept/cancel, pending/sent lists, profile/closet privacy, block/unblock; local reverse-block regressions | Block/report controls and friend context are implemented; new queued-access regressions cover mutable friendship checks |
| Trips/invites | Live create/list/detail/invite/join/delete, invalid dates, unauthorized access, shared photo URL; local blocked/unrelated invitation regressions | Owner/carrier confirmations and reusable kits are implemented; broader multi-account browser checks remain |
| Shared packing | Live nomination/bulk nomination, owner preservation, packing/unpacking/removal and outsider denial; local quantity/carrier rules | Carrier/quantity controls are implemented; new blocked-loan return checks cover actual parties |
| Crew and direct chat | Live create/reuse/send/reply/edit/delete/react, pagination/cursor, read markers, archive/reopen, blocking, outsider denial, trip deletion; local concurrency/retry/context-isolation tests | Real multi-account browser interactions; polling rather than realtime |
| Notifications | Live list/single read/all read/unread count and outsider denial; component retry/poll/keyboard tests | Complete paginated history; reliable delivery telemetry |
| Marketplace | Live publish/browse/detail, reservation race, own-item denial, cancellation, withdrawal, sold, chat, listing/gear guards; local expiry/packing conflicts | Reporting/moderation is implemented; online payment/shipping is outside the local-pickup release |
| Search | Live own-gear/people search, short queries, private closet exclusion; client search and local trip/block access tests | Production latency measurements with larger real datasets |
| Weather | Real production forecast and invalid-date error; client stale-response/error recovery; server deadlines | Provider-wide outages and historical/far-future forecast limits |
| PackBot | Local tool authorization, bounded input and client history/draft/dismissal recovery regressions | Real Backboard response still unverified; paid access is gated, no billing/upgrade flow |
| Waitlist | Database-backed validation/duplicate tests; visible Join control, draft retention and polling recovery regressions | Shared write limits are implemented; consider retiring this pre-launch page |
| Account deletion | Local real-DB/provider regressions for owned photos, failed cleanup/retry, batch removal; hosted deletion while owning photos, other owner preserved | Durable fenced jobs are implemented; restore drills and broader provider-failure simulation remain |
| Database/storage security | RLS/grant/constraint/migration tests, live cross-account upload/delete denial and private projection checks | Shared rate limits and sanitized request logging are implemented; sustained load, external alerts and recovery drills remain |

Every protected API method was inventoried directly from route exports: the latest deployed release passed **70 live unsigned API checks**. Public auth registration/reset are intentionally excluded from that guard check; public marketplace GET endpoints remain accessible. This is an authentication boundary check, not complete behavioral coverage for every API method.

## Bugs fixed during this pass

- Avatar uploads now match owner-folder Storage policies, derive the extension from MIME, and recover from expired sessions/provider failures.
- Ordinary DMs cannot adopt marketplace or trip conversations.
- Trip invitations require an accepted friendship and reject either-direction blocks; blocked friends no longer leak into friend-trip discovery.
- Account deletion removes authoritatively caller-owned photos before requesting Auth deletion, with bounded batches and retryable failures. Other owners' objects are excluded.
- Generated usernames retain their suffix for long names and try bounded alternate candidates.
- Weather resets for changed inputs, ignores stale responses and times out; server provider requests also have deadlines.
- Waitlist buttons have visible text, interrupted submissions keep email, and count polling avoids overlap/hidden tabs.
- Assistant history can retry, outside click/Escape dismiss, and failed sends retain the draft. Its send control uses text; unavailable upgrade claims were removed.
- Settings catches interrupted account-deletion actions.
- Custom demo crew chats retain their trip identity, participants, messages, and return destination.

## Product priorities from the earlier audit

1. **Finish the ownership-to-carrier handoff.** From a friend's closet, choose the trip without losing that friend. Let each carrier accept or decline an assignment; immediately show unresolved gear. Add the missing signed-in carrier/quantity controls.
2. **Keep the work done in the demo.** Carry a guest-created plan into the new account, with a review step that maps sample friends/items to real closets.
3. **Make the next trip easier.** Reuse a crew's last confirmed kit, then collect brief post-trip used/missing/unnecessary feedback. Preserve the completed manifest; propose changes instead of silently rewriting commitments.
4. **Make invitations effortless and scoped.** A recipient should see the trip and their proposed responsibilities before creating an account. Guest links need limited scope, revocation and explicit privacy rules.
5. **Complete operations before a broad marketplace launch.** Add visible reporting/blocking, listing report support/review, durable account-deletion jobs, shared rate limits, error monitoring and restore/rollback drills.

Shared packing, gear lists and borrowing alone are already offered by [RuckList](https://apps.apple.com/us/app/rucklist/id6468529769), [PackWizard](https://www.packwizard.com/) and [Community Gearbox](https://communitygearbox.com/). The product hypothesis worth testing is reliable owner/carrier commitments and a crew's reusable trip history. Recruit a small pilot and measure time to a confirmed shared assignment and use on the next trip; no unmeasured “100×” improvement is claimed.

## Earlier release evidence

Release `c87900c` is live at https://gear-pack.vercel.app and passed application CI. The local suites passed **257 backend and 255 client/unit tests (512 total)**; types and the production build passed, with zero lint errors and eight existing native-image warnings. All **151 live integration checks, 63 unsigned API boundary checks and 14 public entry/deep-link checks passed**. These are different verification layers, not a code-coverage percentage or load-test claim.

Browser checks exercised guest friend/gear selection, carrying/packing persistence, reservations/cancellation and seller chat. A disposable signed-in account uploaded/saved an avatar, edited a profile, created/edited gear, created a solo trip through native date entry, added closet gear, packed it and reloaded successfully. Assistant Escape dismissal and Google login were verified. All synthetic accounts and uploads were removed, and the original Google session restored. Real users' conversations and listings were not used for mutation testing.

Email signup/confirmation/reset delivery, password-change completion and genuine Backboard responses remain separate verification gaps. Password changes require the user to complete credential entry. This report does not claim every live UI button or every failure combination was exercised. See [QA.md](QA.md) for release history.

## Handoff, import and safety release

Implemented owner/carrier approval, quantity/reassignment controls, actual pickup, requested/confirmed returns, confirmed weight, and outstanding-loan deletion guards. Marketplace publication and sale also reject overdue physical loans. Reviewed demo imports map samples to real owned items; reusable kits preserve ownership and require fresh friend invitations and commitments. Review choices and retry IDs survive reloads.

Reporting is available for users, messages, trips, gear, and listings. The moderator queue denies access unless server-configured immutable user IDs are allowlisted; listing removal releases reservations without deleting closet ownership. Settings provides blocked-user recovery. Shared hashed PostgreSQL rate limits, durable account-deletion retries and sanitized request-error instrumentation are implemented.

Verification: the final broad run passed 307 backend and 286 client/unit tests; the additional overdue-loan regression passed with the full 26-case marketplace suite. Types, lint (zero errors, eight native-image warnings), and production build passed. New browser verification was blocked by denied production-origin access. Live verification of this release must be recorded separately from the previous 151-check release.

The follow-up read-only audit identified the following work, now addressed in the reliability release below: friendship/block races and stale alerts; concurrent first-sync profile provisioning; expired-reservation UI recovery; request-notification destinations; auth retry destinations; returned-item packing progress; canceled-upload cleanup; assistant queued-run polling/replay/deadlines; kit-application retry idempotence; deletion lease fencing and queue capacity; and typed API failure statuses. These were not represented as fixed or verified in this release. Real mailbox signup/confirmation/reset delivery, real Backboard replies, broader accessibility and sustained load remain unverified.


## Reliability and recovery release — December 15, 2026

Fixed friendship/block races with a shared pair lock; first-login profile synchronization now retries concurrent provisioning safely. Friend requests refresh search results and open the Requests view from notifications. Expired reservation controls recover without requiring another database update, returned gear no longer contributes to packing progress, and failed sign-out remains visible with keyboard focus restored.

Image replacement and canceled drafts use an owner-scoped retry queue and server-side reference checks. A private discarded-upload marker fences image saves against delayed Storage deletion. Uncertain save responses keep their photos; a confirmed public photo can still be reused on a trip or profile without transferring ownership.

PackBot now bounds provider requests including body reads, recognizes queued runs, rejects incomplete/stale answers, deduplicates tool replay, and uses an expiring per-user database lease across Vercel instances. Thread and preference writes verify the current token in short transactions; provider calls stay outside transactions. Kit application retries avoid duplicated rows and alerts. API errors distinguish invalid input, permission failure, conflicts, throttling, and provider outages.

Deletion workers claim and complete an exact attempt version, so a stale worker cannot overwrite a newer result. Maintenance processes bounded concurrent batches with provider and overall deadlines. Two additive private-table migrations support upload disposal and assistant leases.

Local verification passed **340 database-backed tests and 367 client/unit tests (707 total)**, TypeScript, and the production build. ESLint reports zero errors and six existing native-image warnings. [PR #32](https://github.com/zaifnatra/gear-pack/pull/32) merged and deployed after CI passed. Production then passed 178 feature checks, 70 unsigned API boundaries, 14 public paths, and 8 CAD checks. Synthetic accounts/uploads were removed; all 147 existing records remain present and Prisma reports no drift. See QA.md for verification scope.

The existing account with username `zaif` was verified and configured for production moderator access. The user's screenshot confirms receipt of a real reset email; it does not establish completion of password recovery or signup confirmation. Five GearPack-themed auth email templates are prepared under `supabase/templates`, preserving Supabase confirmation URLs. Hosted publication is blocked by browser permission and the dashboard requires custom SMTP to edit these templates. The user has no sender domain yet, so email branding remains deferred. Production Backboard credentials returned 401 in a read-only health check; the user chose to leave PackBot unavailable for now. Broader accessibility, sustained load, pilot feedback, and restore drills remain work for a measured production rollout.


## Interaction and access recovery — December 15, 2026

The next audit reproduced and fixed queued message delivery after a block or trip departure, edit/delete races restoring deleted text, and group creation using stale friendships. Native registration now uses the canonical profile synchronization path. OAuth callbacks stop on failed profile provisioning, preserve the intended retry destination, and retain a valid chosen signup username.

Trip invitations check organizer, inviter, and recipient blocks inside serialized writes. Invitation responses recheck blocks and deletion intent, duplicate invitations return a conflict, and invitation lists omit organizer-only import/kit metadata. Blocking remains enforced for new sharing while the actual owner/carrier can settle an existing physical loan.

Chat edits preserve the original compose draft and reply, including cancellation, conversation changes, and a lost follow-up read. Trip creation/deletion dialogs stay open while mutations run; failures remain actionable. Duplicate submissions are fenced synchronously. Gear fields lock during save and category loading can retry without discarding entered details.

The demo retains each crew/seller conversation's draft and seller history, preserves gear choices when adding friends, clears packing on carrier changes, and requires a carrier before packing. Saved demo assignments reject duplicate/mismatched crew items; storage quota failures retain the newest edits in memory rather than falling back to older stored data. No packing download or browser restore controls were added.

Verification and the production release link are recorded in QA.md. Browser verification was denied for localhost; automated component/API results do not establish a complete visual or assistive-technology audit. Email/SMTP setup and PackBot remain deferred by the user.
