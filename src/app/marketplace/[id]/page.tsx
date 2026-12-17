import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import {
  getListing,
  getMyReservation,
  getSaleConfirmation,
} from "@/app/actions/marketplace";
import { getActionUserId } from "@/lib/action-auth";
import { ListingControls } from "@/components/marketplace/ListingControls";
import { listingPrice } from "@/components/marketplace/ListingCard";
import { ListingPhoto } from "@/components/marketplace/ListingPhoto";
import { ReportButton } from "@/components/safety/ReportDialog";
export const dynamic = "force-dynamic";
export default async function ListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [result, viewerId] = await Promise.all([
    getListing(id),
    getActionUserId().catch(error => { unstable_rethrow(error); return undefined; }),
  ]);
  if (!result.success)
    return (
      <>
        <div className="mx-auto max-w-5xl p-8">
          <p role="alert">
            We couldn’t load this listing. Please try again shortly.
          </p>
          <Link href="/marketplace" className="secondary-button mt-4">
            Back to used gear
          </Link>
        </div>
      </>
    );
  if (!result.data) notFound();
  const listing = result.data;
  const ownReservation =
    viewerId && viewerId !== listing.seller.id
      ? await getMyReservation(id).catch(error => { unstable_rethrow(error); return { success: false as const, data: null }; })
      : null;
  const sale =
    viewerId === listing.seller.id ? await getSaleConfirmation(id).catch(error => { unstable_rethrow(error); return { success: false as const, data: null }; }) : null;
  const saleConfirmation =
    sale?.data &&
    sale.data.updatedAt === listing.updatedAt.toISOString() &&
    sale.data.reservedUntil === listing.reservedUntil?.toISOString()
      ? sale.data
      : null;
  const image = listing.imageUrl;
  return (
    <>
      <div className="">
        <Link href="/marketplace" className="text-sm text-emerald-700">
          Used gear
        </Link>
        <div className="mt-8 grid gap-8 md:grid-cols-2 md:gap-12">
          <div>
            <ListingPhoto imageUrl={image} title={listing.title} />
          </div>
          <div>
            <h1 className="mt-2 font-heading text-3xl font-semibold">
              {listing.title}
            </h1>
            {viewerId && viewerId !== listing.seller.id && (
              <ReportButton
                targetType="MARKETPLACE_LISTING"
                targetId={id}
                targetLabel="this listing"
                label="Report listing"
              />
            )}
            <p className="mt-4 text-2xl font-semibold">
              {listingPrice(listing.priceCents, listing.currency)}{" "}
              <span className="text-sm font-normal text-neutral-500">
                {listing.currency}
              </span>
            </p>
            <p className="mt-3 text-sm text-neutral-500">
              {[
                listing.brand,
                listing.categoryName,
                listing.condition.toLowerCase().replaceAll("_", " "),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <dl className="my-6 space-y-3 border-y border-neutral-200 py-5 text-sm dark:border-neutral-800">
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Pickup</dt>
                <dd className="text-right">{listing.pickupArea}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-500">Seller</dt>
                <dd className="text-right">
                  {listing.seller.fullName || listing.seller.username}
                </dd>
              </div>
            </dl>
            {viewerId === undefined || (sale && !sale.success) ? (
              <p role="alert" className="mb-4 text-sm text-neutral-500">Account options couldn’t load. <Link href={`/marketplace/${encodeURIComponent(id)}`} className="underline">Try again</Link></p>
            ) : ownReservation && !ownReservation.success ? (
              <p role="alert" className="mb-4 text-sm text-red-700">
                We couldn’t check your reservation.{" "}
                <Link href={`/marketplace/${encodeURIComponent(id)}`} className="underline">
                  Try again
                </Link>
              </p>
            ) : (
              <ListingControls
                key={`${listing.id}:${listing.updatedAt}:${listing.status}:${listing.reservedUntil || ""}`}
                listing={listing}
                viewerId={viewerId}
                reservation={ownReservation?.data || null}
                saleConfirmation={saleConfirmation}
              />
            )}
          </div>
          <section className="border-t border-neutral-200 pt-6 dark:border-neutral-800 md:col-span-2">
            <h2 className="font-semibold">Details</h2>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-600 dark:text-neutral-400">
              {listing.description}
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
