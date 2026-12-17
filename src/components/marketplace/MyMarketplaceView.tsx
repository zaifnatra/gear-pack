"use client";
import Image from "next/image";
import Link from "next/link";

import { getMyListings, getMyReservations } from "@/app/actions/marketplace";
import { useEffect, useRef, useState } from "react";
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
        {buyer && (
          <p className="mt-1 text-xs text-neutral-500">Reserved by {buyer}</p>
        )}
        {listing.status === "RESERVED" && listing.reservedUntil && (
          <div className="mt-1">
            <ReservationDeadline until={listing.reservedUntil} />
          </div>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-medium">
          {listingPrice(listing.priceCents, listing.currency)}
          {listing.priceCents > 0 && (
            <span className="ml-1 text-xs font-normal text-neutral-500">
              {listing.currency}
            </span>
          )}
        </p>
        <p
          className={`mt-1 text-xs ${href ? "text-emerald-700" : "text-neutral-500"}`}
        >
          {action}
        </p>
      </div>
    </>
  );
  const className =
    "flex items-center gap-4 border-b border-neutral-100 py-4 dark:border-neutral-800";
  return href ? (
    <Link
      href={href}
      className={`${className} transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-900`}
    >
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

type Row = PublicListing & {
  gearId?: string | null;
  reservedBy?: { fullName: string | null; username: string } | null;
};
type Page = {
  success: boolean;
  data?: Row[];
  nextCursor?: string | null;
  error?: string;
  code?: string;
};
type Props = { viewerId: string; listings: Page; reservations: Page };
type Stream = {
  rows: Row[];
  cursor: string | null;
  error: boolean;
  loading: boolean;
};
const deniedResult = (page: Page) =>
  page.code === "FORBIDDEN" || page.code === "UNAUTHENTICATED";
const initialStream = (page: Page): Stream => ({
  rows: page.success ? page.data || [] : [],
  cursor: page.nextCursor || null,
  error: !page.success,
  loading: false,
});
export function MyMarketplaceView(props: Props) {
  return (
    <MarketplaceSession
      key={JSON.stringify([props.viewerId, props.listings, props.reservations])}
      {...props}
    />
  );
}
function MarketplaceSession({ viewerId, listings, reservations }: Props) {
  const initialDenied = deniedResult(listings) || deniedResult(reservations);
  const [denied, setDenied] = useState(initialDenied);
  const [streams, setStreams] = useState({
    listings: initialStream(initialDenied ? { success: false } : listings),
    reservations: initialStream(
      initialDenied ? { success: false } : reservations,
    ),
  });
  const busy = useRef({ listings: false, reservations: false });
  const active = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    active.current = true;
    const session = active;
    const revision = generation;
    return () => {
      session.current = false;
      revision.current++;
    };
  }, []);
  async function load(kind: "listings" | "reservations") {
    if (busy.current[kind] || denied) return;
    busy.current[kind] = true;
    const version = generation.current;
    const cursor = streams[kind].cursor;
    setStreams((previous) => ({
      ...previous,
      [kind]: { ...previous[kind], loading: true, error: false },
    }));
    try {
      const result = await (
        kind === "listings" ? getMyListings : getMyReservations
      )({ cursor: cursor || undefined, limit: 30 }, viewerId);
      if (!active.current || version !== generation.current) return;
      if (deniedResult(result)) {
        generation.current++;
        setDenied(true);
        setStreams({
          listings: initialStream({ success: false }),
          reservations: initialStream({ success: false }),
        });
        return;
      }
      if (!result.success) throw new Error("Unavailable");
      setStreams((previous) => ({
        ...previous,
        [kind]: {
          rows: [
            ...new Map(
              [...previous[kind].rows, ...(result.data || [])].map((row) => [
                row.id,
                row,
              ]),
            ).values(),
          ],
          cursor: result.nextCursor || null,
          error: false,
          loading: false,
        },
      }));
    } catch {
      if (active.current && version === generation.current)
        setStreams((previous) => ({
          ...previous,
          [kind]: { ...previous[kind], error: true, loading: false },
        }));
    } finally {
      busy.current[kind] = false;
    }
  }
  function loadListings() {
    void load("listings");
  }
  function loadReservations() {
    void load("reservations");
  }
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
      {denied ? (
        <p role="alert">
          Your marketplace is unavailable for this account. Sign in again or
          finish account recovery.
        </p>
      ) : (
        (["reservations", "listings"] as const).map((kind) => {
          const stream = streams[kind];
          const title = kind === "listings" ? "Listings" : "Reservations";
          const rows = [...stream.rows].sort((a, b) => {
            if (kind === "reservations")
              return (
                new Date(a.reservedUntil || 0).getTime() -
                new Date(b.reservedUntil || 0).getTime()
              );
            const priority = { RESERVED: 0, ACTIVE: 1, SOLD: 2, WITHDRAWN: 3 };
            return priority[a.status] - priority[b.status];
          });
          return (
            <section
              key={kind}
              aria-labelledby={`${kind}-heading`}
              aria-busy={stream.loading}
            >
              <h2
                id={`${kind}-heading`}
                className="border-b border-neutral-200 pb-3 font-heading text-lg font-semibold dark:border-neutral-800"
              >
                {title}
              </h2>
              {rows.map((listing) => (
                <ListingRow
                  key={listing.id}
                  listing={listing}
                  href={
                    kind === "reservations" || listing.status !== "WITHDRAWN"
                      ? `/marketplace/${listing.id}`
                      : listing.gearId
                        ? `/dashboard/marketplace/new?gear=${encodeURIComponent(listing.gearId)}`
                        : undefined
                  }
                  action={
                    kind === "reservations" || listing.status === "RESERVED"
                      ? "Arrange pickup"
                      : listing.status === "WITHDRAWN"
                        ? listing.gearId
                          ? "Republish item"
                          : "Closet item removed"
                        : listing.status === "SOLD"
                          ? "View sale"
                          : "View listing"
                  }
                  buyer={
                    kind === "listings"
                      ? listing.reservedBy?.fullName ||
                        listing.reservedBy?.username
                      : undefined
                  }
                />
              ))}
              {!rows.length && !stream.error && (
                <div className="py-6 text-sm text-neutral-500">
                  <p>
                    {kind === "reservations"
                      ? "No active reservations."
                      : "No listings yet."}
                  </p>
                  {kind === "listings" && (
                    <Link
                      href="/dashboard/marketplace/new"
                      className="mt-3 inline-block font-medium text-emerald-700 hover:underline"
                    >
                      Create your first listing
                    </Link>
                  )}
                </div>
              )}
              {stream.error && (
                <p role="alert" className="py-3 text-sm">
                  {title} could not be loaded. Your current items are still
                  here.
                </p>
              )}
              {(stream.cursor || stream.error) && (
                <button
                  type="button"
                  disabled={stream.loading}
                  onClick={
                    kind === "listings" ? loadListings : loadReservations
                  }
                  className="secondary-button mt-4"
                >
                  {stream.loading
                    ? `Loading ${kind}…`
                    : stream.error
                      ? `Retry ${kind}`
                      : `Load more ${kind}`}
                </button>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
