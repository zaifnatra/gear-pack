import Link from "next/link";
import { MapPin } from "lucide-react";
import { ListingCardImage } from "./ListingCardImage";
import type { PublicListing } from "@/lib/services/marketplace";

export function listingPrice(priceCents: number, currency: string) {
  if (priceCents === 0) return "Free";
  return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(
    priceCents / 100,
  );
}
export function listingStatus(status: string) {
  return (
    (
      {
        ACTIVE: "Available",
        RESERVED: "Reserved",
        SOLD: "Sold",
        WITHDRAWN: "Withdrawn",
      } as Record<string, string>
    )[status] || status
  );
}
export function ListingCard({ listing }: { listing: PublicListing }) {
  return (
    <Link
      href={`/marketplace/${listing.id}`}
      className="group block min-w-0 text-neutral-900 dark:text-neutral-100"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-900">
        <ListingCardImage imageUrl={listing.imageUrl} title={listing.title} />
        {listing.status !== "ACTIVE" && (
          <span className="absolute left-3 top-3 rounded-full bg-white px-3 py-1 text-xs font-medium text-neutral-900">
            {listingStatus(listing.status)}
          </span>
        )}
      </div>
      <div className="space-y-1.5 pt-3">
        <div className="space-y-1">
          <h2 className="truncate text-sm font-medium">{listing.title}</h2>
          <p className="font-semibold">
            {listingPrice(listing.priceCents, listing.currency)}{" "}
            <span className="text-xs font-normal text-neutral-500">
              {listing.currency}
            </span>
          </p>
        </div>
        <p className="truncate text-xs text-neutral-500">
          {listing.categoryName || "Gear"} ·{" "}
          {listing.condition.toLowerCase().replaceAll("_", " ")}
        </p>
        <p className="flex min-w-0 items-center gap-1 text-xs text-neutral-500">
          <MapPin size={14} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{listing.pickupArea}</span>
        </p>
      </div>
    </Link>
  );
}
