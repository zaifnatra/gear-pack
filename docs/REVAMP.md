# GearPack product overhaul

The product follows one loop: browse friends’ closets, choose a crew, propose their gear, confirm commitments, then record pickup and return. The app uses the original outdoor photography, cream and forest colors, concise labels, and progressive disclosure. Decorative arrows, packing-list downloads, and browser restore menus are excluded.

## Basecamp

Friends’ closets provide visual entry points. A personal action inbox replaces the passive activity feed with invitations, lending decisions, carrying commitments, pickup, packing, and return work. Each action opens the relevant trip and focuses its gear row. Tasks come from recorded state, not a readiness score. The next-trip card uses the saved trip image when available.

Candidate queries and response lists are bounded. Membership, blocked relationships, and account-deletion state filter available tasks. Actual physical loans retain a narrowly scoped return path even when the two people are blocked. Mutation services repeat authorization checks.

## Closets and planning

Friend closets use photo collections, category filters, and a selection review. Selected items show measured weight and disclose missing values. A shared-trip picker offers trips both people have joined; it retains selections after failures. Adding equipment preserves ownership and creates the same consent requirements as the trip packing list.

Trip creation starts with friends, then essential trip details. Optional route details remain collapsed. The crew gear picker supports owner filtering, selection review, and known-weight totals. Pending requests prevent duplicate submission and accidental dismissal.

Retired equipment is excluded from packing choices. The server checks retirement after acquiring the same item lock used by closet edits and marketplace changes. Acceptance and packing cannot bypass that check; return handling remains available for recorded loans.

## Demo and navigation

The unsigned demo opens with sample closets, a working trip, and a concrete next action. Saved demo trips take priority on Basecamp. Both sample overnight and day trips have independent working packing lists. Navigation updates the URL so refreshing a section does not silently return to an old trip.

Desktop and mobile keep the same core destinations. Mobile uses five primary tabs, with used gear accessible separately. Signed-in marketplace branding returns to the real Basecamp. PackBot remains deferred and is removed from the app shell.

## Validation

Meaningful tests cover personal-action permissions, exact item links, closet selection and failure recovery, trip invitation concurrency, day-trip isolation, route retention, and real PostgreSQL retirement races. Release-specific CI and production verification are recorded on the pull request. No schema migration is required for this overhaul.

Production uses Vercel and Supabase. Custom SMTP, PackBot credentials, live AllTrails data, and user research with actual hiking crews remain separate work; this release does not claim those are complete. See [deployment](DEPLOYMENT.md), [hike planning](HIKE_PLANNING.md), and [database security](DATABASE_SECURITY.md).
