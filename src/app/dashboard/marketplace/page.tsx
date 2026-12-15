import Link from "next/link";
import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getMyListings, getMyReservations } from "@/app/actions/marketplace";
import { ListingCard } from "@/components/marketplace/ListingCard";
export default async function MyMarketplacePage() {
  const userId = await getActionUserId();
  if (!userId) redirect("/login?next=%2Fdashboard%2Fmarketplace");
  const [listings, reservations] = await Promise.all([
    getMyListings(),
    getMyReservations(),
  ]);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-semibold">
            Your marketplace
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            Manage listings and arrange your next pickup.
          </p>
        </div>
        <div className="flex gap-3">
          <Link href="/marketplace" className="secondary-button">
            Browse gear
          </Link>
          <Link href="/dashboard/marketplace/new" className="primary-button">
            Sell an item
          </Link>
        </div>
      </div>
      <section aria-labelledby="reservations-heading">
        <h2
          id="reservations-heading"
          className="mb-4 font-heading text-xl font-semibold"
        >
          Your reservations
        </h2>
        {!reservations.success ? (
          <p role="alert">Reservations could not be loaded. Please refresh.</p>
        ) : reservations.data?.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {reservations.data.map((listing) => (
              <div key={listing.id} className="grid gap-3">
                <ListingCard listing={listing} />
                <Link
                  href={`/marketplace/${listing.id}`}
                  className="secondary-button"
                >
                  Arrange pickup
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <div className="surface p-6">
            <p className="text-sm text-neutral-500">
              No active reservations. Browse used gear to find what you need.
            </p>
          </div>
        )}
      </section>
      <section aria-labelledby="listings-heading">
        <h2
          id="listings-heading"
          className="mb-4 font-heading text-xl font-semibold"
        >
          Your listings
        </h2>
        {!listings.success ? (
          <p role="alert">Listings could not be loaded. Please refresh.</p>
        ) : listings.data?.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listings.data.map((listing) => (
              <div key={listing.id} className="grid gap-3">
                <ListingCard listing={listing} />
                {listing.reservedBy && (
                  <p className="text-sm text-neutral-500">
                    Reserved by{" "}
                    {listing.reservedBy.fullName || listing.reservedBy.username}
                  </p>
                )}
                <Link
                  href={
                    listing.status === "WITHDRAWN"
                      ? `/dashboard/marketplace/new?gear=${encodeURIComponent(listing.gearId || "")}`
                      : `/marketplace/${listing.id}`
                  }
                  className="secondary-button"
                >
                  {listing.status === "WITHDRAWN"
                    ? "Republish item"
                    : "Manage listing"}
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <div className="surface p-6">
            <p className="text-sm text-neutral-500">
              Unused gear deserves another trip. Publish a listing from your
              closet.
            </p>
            <Link
              href="/dashboard/marketplace/new"
              className="primary-button mt-4"
            >
              Create your first listing
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
