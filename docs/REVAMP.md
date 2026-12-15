# GearPack revamp

## Product changes

The original image-led visual direction is retained: the same hiking photo and split-screen welcome layout, white sign-in panel, emerald actions, and photography across dashboard banners. Spacing, typography, form labels, and mobile behavior are refined without changing the app’s identity. The root and login routes share one auth form. Inter and Outfit are self-hosted.

Basecamp now prioritizes the user’s next trip, upcoming plans, inventory weight, and invitations. Empty accounts get useful next steps rather than claims that their gear is already packed. Data queries run concurrently. Ongoing trips remain on the upcoming list; only accepted participants are counted as joined trips.

The gear closet supports name/brand/category search, category filtering, and weight sorting. Unknown weights stay last and are disclosed in totals. CSV exports include the current filtered inventory, escape multiline fields, and neutralize spreadsheet formulas.

Trips support Upcoming, Past, and All views plus name/location/type search. Calendar-day helpers handle same-day trips and daylight-saving transitions. The whole-page five-second polling loop is removed; PackBot already refreshes after changes.

## Maintenance and reliability

- Consistent desktop/mobile navigation, active-link indicators, keyboard search, accessible modal dialogs, focus outlines, reduced-motion support, and mobile safe-area padding.
- One auth form, explicit signup links, surfaced OAuth errors, safe local return paths, and a real destination for expired auth links.
- Next.js Proxy convention scoped to dashboard/login, with refreshed cookies copied to redirects. Public pages work without Supabase credentials.
- Dashboard loading and retry states. Failed gear/trip queries reach the error boundary rather than pretending there is no data.
- Prisma clients no longer allocate extra pools on each hot reload. CLI config reads `.env.local`; direct and shadow connections have distinct purposes.
- Typed social, gear, trip, notification, and messaging data replaces explicit `any` usage. Async effects and avatar fallback state were cleaned up.
- Removed disconnected gallery components, their GSAP dependencies, and the deprecated Supabase auth helpers package.
- Updated Next.js, Prisma, and compatible dependencies. Happy DOM was upgraded to its patched release; an Effect override addresses the remaining Prisma-tooling advisory. Keep that override until Prisma’s dependency range includes a patched version.
- One Docker app container, Node 24 version file, complete setup instructions, and CI for types, lint, client/unit tests, server tests, build, and audit.

## Security-update references

- [Next.js upstream security update](https://nextjs.org/blog/nextjs-security-update-october-14-2026)
- [Supabase migration to SSR](https://supabase.com/docs/guides/auth/server-side/migrating-to-ssr-from-auth-helpers)
- [Effect patched version](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- [Happy DOM patched version](https://github.com/advisories/GHSA-834v-8h66-3h79)

## Follow-up work

Production credentials and hosting configuration still need to be validated in the deployment environment. Storage currently uses a public bucket and root-level image paths; per-user paths and ownership-aware cleanup are needed before inviting users. The in-memory rate limiter resets on restart and is per-instance; a shared store is needed for consistent limits across replicas. A committed migration baseline is now available for new databases; existing databases need schema comparison before baselining. There is no billing integration yet. Older remote-image components still use plain `img` elements and produce non-blocking Next.js performance warnings. See [product direction](PRODUCT_STRATEGY.md) and [deployment instructions](DEPLOYMENT.md).
