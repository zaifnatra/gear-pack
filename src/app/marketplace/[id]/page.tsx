import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getListing, getMyReservation } from "@/app/actions/marketplace";
import { getActionUserId } from "@/lib/action-auth";
import { ListingControls } from "@/components/marketplace/ListingControls";
import {
  listingPrice,
  listingStatus,
} from "@/components/marketplace/ListingCard";
import { MarketplaceHeader } from "@/components/marketplace/MarketplaceHeader";
import { canOptimizeImage } from "@/lib/images";
export const dynamic = "force-dynamic";
export default async function ListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [result, viewerId] = await Promise.all([
    getListing(id),
    getActionUserId(),
  ]);
  if (!result.success)
    return (
      <>
        <MarketplaceHeader signedIn={!!viewerId} />
        <main className="mx-auto max-w-5xl p-8">
          <p role="alert">
            We couldn’t load this listing. Please try again shortly.
          </p>
          <Link href="/marketplace" className="secondary-button mt-4">
            Back to used gear
          </Link>
        </main>
      </>
    );
  if (!result.data) notFound();
  const listing = result.data;
  const ownReservation =
    viewerId && viewerId !== listing.seller.id
      ? await getMyReservation(id)
      : null;
  const image = listing.imageUrl;
  return (
    <>
      <MarketplaceHeader signedIn={!!viewerId} />
      <main className="mx-auto max-w-5xl px-5 py-8">
        <Link href="/marketplace" className="text-sm text-emerald-700">
          ← Back to used gear
        </Link>
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <div>
            <div
              className={`relative overflow-hidden rounded-2xl bg-neutral-100 ${image ? "aspect-square" : "h-32 md:h-48"}`}
            >
              {image ? (
                <Image
                  src={image}
                  alt={listing.title}
                  fill
                  sizes="(min-width:768px) 50vw, 100vw"
                  unoptimized={!canOptimizeImage(image)}
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-neutral-500">
                  The seller hasn’t added a photo yet.
                </div>
              )}
            </div>
          </div>
          <div>
            <p className="text-sm text-emerald-700">
              {listingStatus(listing.status)}
            </p>
            <h1 className="mt-2 font-heading text-3xl font-semibold">
              {listing.title}
            </h1>
            <p className="mt-4 text-2xl font-semibold">
              {listingPrice(listing.priceCents, listing.currency)}{" "}
              <span className="text-sm font-normal text-neutral-500">
                {listing.currency}
              </span>
            </p>
            <dl className="my-6 space-y-3 border-y border-neutral-200 py-5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Pickup area</dt>
                <dd>{listing.pickupArea}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Condition</dt>
                <dd>{listing.condition.toLowerCase().replaceAll("_", " ")}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Category</dt>
                <dd>{listing.categoryName || "Uncategorized"}</dd>
              </div>
              {listing.brand && (
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500">Brand</dt>
                  <dd>{listing.brand}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Seller</dt>
                <dd>{listing.seller.fullName || listing.seller.username}</dd>
              </div>
            </dl>
            {listing.status === "RESERVED" && listing.reservedUntil && (
              <p className="mb-4 text-xs text-neutral-500">
                Reservation ends{" "}
                {new Date(listing.reservedUntil).toLocaleString("en-CA", {
                  timeZone: "UTC",
                })}{" "}
                UTC
              </p>
            )}
            {ownReservation && !ownReservation.success ? (
              <p role="alert" className="mb-4 text-sm text-red-700">
                We couldn’t check your reservation. Refresh before reserving
                again.
              </p>
            ) : (
              <ListingControls
                key={`${listing.id}:${listing.updatedAt}`}
                listing={listing}
                viewerId={viewerId}
                reservation={ownReservation?.data || null}
              />
            )}
          </div>
          <section className="md:col-span-2">
            <h2 className="mt-6 font-semibold">About this item</h2>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-600 dark:text-neutral-400">
              {listing.description}
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
