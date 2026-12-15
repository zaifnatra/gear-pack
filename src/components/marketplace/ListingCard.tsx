import Image from "next/image";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { canOptimizeImage } from "@/lib/images";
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
  const image = listing.imageUrl;
  return (
    <Link
      href={`/marketplace/${listing.id}`}
      className="group block min-w-0 text-neutral-900 dark:text-neutral-100"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-900">
        {image ? (
          <Image
            src={image}
            alt={listing.title}
            fill
            sizes="(min-width:1024px) 25vw, (min-width:640px) 33vw, 50vw"
            unoptimized={!canOptimizeImage(image)}
            className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500">
            No photo yet
          </div>
        )}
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
        <p className="flex items-center gap-1 text-xs text-neutral-500">
          <MapPin size={14} aria-hidden="true" />
          {listing.pickupArea}
        </p>
      </div>
    </Link>
  );
}
