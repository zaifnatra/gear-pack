import Link from "next/link";
import { browseListings } from "@/app/actions/marketplace";
import { getActionUserId } from "@/lib/action-auth";
import { ListingCard } from "@/components/marketplace/ListingCard";
import { MarketplaceHeader } from "@/components/marketplace/MarketplaceHeader";
export const dynamic = "force-dynamic";
export default async function MarketplacePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    cursor?: string;
    currency?: string;
  }>;
}) {
  const filters = await searchParams;
  const [result, viewer] = await Promise.all([
    browseListings({
      query: filters.q,
      category: filters.category,
      cursor: filters.cursor,
      currency:
        filters.currency === "CAD" || filters.currency === "USD"
          ? filters.currency
          : undefined,
    }),
    getActionUserId(),
  ]);
  const next = new URLSearchParams();
  if (filters.q) next.set("q", filters.q);
  if (filters.category) next.set("category", filters.category);
  if (filters.currency) next.set("currency", filters.currency);
  if (result.nextCursor) next.set("cursor", result.nextCursor);
  return (
    <>
      <MarketplaceHeader signedIn={!!viewer} />
      <main className="mx-auto max-w-6xl space-y-7 px-5 py-10">
        <div>
          <p className="text-sm font-medium text-emerald-700">
            Gear for the next trail
          </p>
          <h1 className="mt-2 font-heading text-3xl font-semibold sm:text-4xl">
            Good gear. Another adventure.
          </h1>
          <p className="mt-3 max-w-2xl text-neutral-500">
            Buy and sell used outdoor gear with local pickup. Browse freely,
            reserve for 24 hours, and arrange the handoff with the seller. No
            platform fee.
          </p>
        </div>
        <form
          action="/marketplace"
          className="surface flex flex-wrap items-end gap-3 p-4"
        >
          <label className="min-w-48 flex-1 text-sm">
            Search gear
            <input
              name="q"
              defaultValue={filters.q}
              placeholder="Tent, backpack, sleeping bag…"
              className="field mt-1"
              maxLength={120}
            />
          </label>
          <label className="text-sm">
            Currency
            <select
              name="currency"
              defaultValue={filters.currency || ""}
              className="field mt-1"
            >
              <option value="">All currencies</option>
              <option value="CAD">CAD</option>
              <option value="USD">USD</option>
            </select>
          </label>
          {filters.category && (
            <input type="hidden" name="category" value={filters.category} />
          )}
          <button className="primary-button">Search</button>
          {(filters.q || filters.category || filters.currency) && (
            <Link href="/marketplace" className="secondary-button">
              Clear filters
            </Link>
          )}
        </form>
        {!result.success ? (
          <div role="alert" className="surface p-8">
            We couldn’t load the marketplace. Please try again shortly.
          </div>
        ) : result.data?.length ? (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {result.data.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
            {result.nextCursor && (
              <Link href={`/marketplace?${next}`} className="secondary-button">
                Next page
              </Link>
            )}
            {filters.cursor && (
              <Link
                href="/marketplace"
                className="ml-3 text-sm text-emerald-700"
              >
                Back to newest listings
              </Link>
            )}
          </>
        ) : (
          <div className="surface p-12 text-center">
            <h2 className="font-heading text-xl font-semibold">
              {filters.q || filters.currency
                ? "No matching gear yet"
                : "Give your unused gear a next adventure."}
            </h2>
            <p className="mt-2 text-sm text-neutral-500">
              {filters.q || filters.currency
                ? "Try a broader search or clear the filters."
                : "Create the first listing from your gear closet."}
            </p>
            <Link
              href={
                viewer
                  ? "/dashboard/marketplace/new"
                  : "/login?next=%2Fdashboard%2Fmarketplace%2Fnew"
              }
              className="primary-button mt-5"
            >
              Sell an item
            </Link>
          </div>
        )}
        <p className="text-xs text-neutral-500">
          GearPack coordinates reservations and chat. Payment happens directly
          at pickup. Inspect gear before paying.
        </p>
      </main>
    </>
  );
}
