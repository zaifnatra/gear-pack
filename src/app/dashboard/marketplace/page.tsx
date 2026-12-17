import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getMyListings, getMyReservations } from "@/app/actions/marketplace";
import {
  listingPrice,
  listingStatus,
} from "@/components/marketplace/ListingCard";
import { canOptimizeImage } from "@/lib/images";
import type { PublicListing } from "@/lib/services/marketplace";
import { ReservationDeadline } from "@/components/marketplace/ReservationDeadline";
function ListingRow({
  listing,
  href,
  action,
  buyer,
}: {
  listing: PublicListing;
  href?: string;
  action: string;
  buyer?: string;
}) {
  const content = (
    <>
      {listing.imageUrl && (
        <Image
          src={listing.imageUrl}
          alt=""
          width={64}
          height={64}
          unoptimized={!canOptimizeImage(listing.imageUrl)}
          className="h-16 w-16 rounded-lg object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-medium">{listing.title}</h3>
        <p className="mt-1 text-xs text-neutral-500">
          {listingStatus(listing.status)} · {listing.pickupArea}
        </p>
        {buyer && <p className="mt-1 text-xs text-neutral-500">Reserved by {buyer}</p>}
        {listing.status === "RESERVED" && listing.reservedUntil && (
          <div className="mt-1"><ReservationDeadline until={listing.reservedUntil} /></div>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-medium">
          {listingPrice(listing.priceCents, listing.currency)}
          {listing.priceCents > 0 && (
            <span className="ml-1 text-xs font-normal text-neutral-500">{listing.currency}</span>
          )}
        </p>
        <p className={`mt-1 text-xs ${href ? "text-emerald-700" : "text-neutral-500"}`}>{action}</p>
      </div>
    </>
  );
  const className = "flex items-center gap-4 border-b border-neutral-100 py-4 dark:border-neutral-800";
  return href ? (
    <Link href={href} className={`${className} transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-900`}>
      {content}
    </Link>
  ) : <div className={className}>{content}</div>;
}
export default async function MyMarketplacePage() {
  const userId = await getActionUserId();
  if (!userId) redirect("/login?next=%2Fdashboard%2Fmarketplace");
  const [listings, reservations] = await Promise.all([
    getMyListings(),
    getMyReservations(),
  ]);
  return (
    <div className="mx-auto max-w-4xl space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">
          Your marketplace
        </h1>
        <div className="flex items-center gap-4">
          <Link
            href="/marketplace"
            className="text-sm text-neutral-500 hover:text-emerald-700"
          >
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
          className="border-b border-neutral-200 pb-3 font-heading text-lg font-semibold dark:border-neutral-800"
        >
          Reservations
        </h2>
        {!reservations.success ? (
          <p role="alert" className="py-6 text-sm">
            Reservations could not be loaded. Please refresh.
          </p>
        ) : reservations.data?.length ? (
          [...reservations.data].sort((a, b) => (a.reservedUntil?.getTime() || 0) - (b.reservedUntil?.getTime() || 0)).map((listing) => (
            <ListingRow
              key={listing.id}
              listing={listing}
              href={`/marketplace/${listing.id}`}
              action="Arrange pickup"
            />
          ))
        ) : (
          <p className="py-6 text-sm text-neutral-500">
            No active reservations.
          </p>
        )}
      </section>
      <section aria-labelledby="listings-heading">
        <h2
          id="listings-heading"
          className="border-b border-neutral-200 pb-3 font-heading text-lg font-semibold dark:border-neutral-800"
        >
          Listings
        </h2>
        {!listings.success ? (
          <p role="alert" className="py-6 text-sm">
            Listings could not be loaded. Please refresh.
          </p>
        ) : listings.data?.length ? (
          [...listings.data].sort((a, b) => {
            const priority = { RESERVED: 0, ACTIVE: 1, SOLD: 2, WITHDRAWN: 3 };
            return priority[a.status] - priority[b.status];
          }).map((listing) => (
            <ListingRow
              key={listing.id}
              listing={listing}
              href={
                listing.status === "WITHDRAWN"
                  ? listing.gearId ? `/dashboard/marketplace/new?gear=${encodeURIComponent(listing.gearId)}` : undefined
                  : `/marketplace/${listing.id}`
              }
              action={
                listing.status === "WITHDRAWN"
                  ? listing.gearId ? "Republish item" : "Closet item removed"
                  : listing.status === "RESERVED" ? "Arrange pickup" : listing.status === "SOLD" ? "View sale" : "View listing"
              }
              buyer={
                listing.reservedBy?.fullName || listing.reservedBy?.username
              }
            />
          ))
        ) : (
          <div className="py-6">
            <p className="text-sm text-neutral-500">No listings yet.</p>
            <Link
              href="/dashboard/marketplace/new"
              className="mt-3 inline-block text-sm font-medium text-emerald-700 hover:underline"
            >
              Create your first listing
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
