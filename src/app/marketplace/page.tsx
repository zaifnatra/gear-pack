import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { browseListings } from "@/app/actions/marketplace";
import { getActionUserId } from "@/lib/action-auth";
import { ListingCard } from "@/components/marketplace/ListingCard";
export const dynamic = "force-dynamic";
export default async function MarketplacePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    cursor?: string;
  }>;
}) {
  const filters = await searchParams;
  const [result, viewer] = await Promise.all([
    browseListings({
      query: filters.q,
      category: filters.category,
      cursor: filters.cursor,
    }),
    getActionUserId().catch(error => { unstable_rethrow(error); return undefined; }),
  ]);
  const current = new URLSearchParams();
  if (filters.q) current.set("q", filters.q);
  if (filters.category) current.set("category", filters.category);
  const newestHref = current.size ? `/marketplace?${current}` : "/marketplace";
  const next = new URLSearchParams(current);
  if (filters.cursor) current.set("cursor", filters.cursor);
  const retryHref = current.size ? `/marketplace?${current}` : "/marketplace";
  if (result.nextCursor) next.set("cursor", result.nextCursor);
  const filtered = !!(filters.q || filters.category);
  return (
    <>
      <div className="">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Used gear
            </h1>
            <p className="mt-2 text-sm text-neutral-500">
              Local pickup in Canada. Prices in CAD.
            </p>
          </div>
          {viewer && (
            <Link href="/dashboard/marketplace/new" className="primary-button">
              Sell an item
            </Link>
          )}
          {viewer === undefined && <p role="status" className="text-sm text-neutral-500">Account options couldn’t load. <Link href={retryHref} className="underline">Try again</Link></p>}
        </div>
        <form
          action="/marketplace"
          className="mb-8 flex flex-wrap items-center gap-3 border-b border-neutral-200 pb-6 dark:border-neutral-800"
        >
          <label className="relative min-w-48 flex-1 sm:max-w-md">
            <span className="sr-only">Search gear</span>
            <input
              name="q"
              defaultValue={filters.q}
              placeholder="Search gear"
              className="field"
              maxLength={120}
            />
          </label>
          <button className="secondary-button">Search</button>
          {filters.category && (
            <input type="hidden" name="category" value={filters.category} />
          )}
          {filtered && (
            <Link
              href="/marketplace"
              className="text-sm text-emerald-700 hover:underline"
            >
              Clear filters
            </Link>
          )}
        </form>
        {!result.success ? (
          <div role="alert" className="py-12 text-center">
            <p className="text-sm text-neutral-500">
              The marketplace couldn’t load. Try again shortly.
            </p>
            <Link href={retryHref} className="secondary-button mt-4">
              Try again
            </Link>
          </div>
        ) : result.data?.length ? (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
              {result.data.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
            <div className="mt-8 flex gap-4">
              {result.nextCursor && (
                <Link
                  href={`/marketplace?${next}`}
                  className="secondary-button"
                >
                  Next page
                </Link>
              )}
              {filters.cursor && (
                <Link
                  href={newestHref}
                  className="py-2 text-sm text-emerald-700"
                >
                  Newest listings
                </Link>
              )}
            </div>
          </>
        ) : (
          <div className="py-16 text-center">
            <h2 className="font-heading text-xl font-semibold">
              {filtered ? "No matching gear" : "No listings yet"}
            </h2>
            <p className="mt-2 text-sm text-neutral-500">
              {filtered
                ? "Try another search."
                : "Have something you no longer use?"}
            </p>
            {viewer === undefined && !filtered ? <Link href={retryHref} className="secondary-button mt-5">Retry account options</Link> : <Link
              href={
                filtered
                  ? "/marketplace"
                  : viewer
                    ? "/dashboard/marketplace/new"
                    : "/login?next=%2Fdashboard%2Fmarketplace%2Fnew"
              }
              className="primary-button mt-5"
            >
              {filtered ? "Clear filters" : "Sell an item"}
            </Link>}
          </div>
        )}
      </div>
    </>
  );
}
