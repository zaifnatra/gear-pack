"use client";
import Image from "next/image";
import { useState } from "react";
import { canOptimizeImage } from "@/lib/images";

export const LISTING_DETAIL_IMAGE_SIZES =
  "(min-width: 1448px) 552px, (min-width: 1024px) calc((100vw - 344px) / 2), (min-width: 768px) calc((100vw - 296px) / 2), calc(100vw - 40px)";

export function ListingPhoto({
  imageUrl,
  title,
  thumbnail = false,
}: {
  imageUrl: string | null;
  title: string;
  thumbnail?: boolean;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const photo = imageUrl && imageUrl !== failedImage;
  return (
    <div
      className={
        thumbnail
          ? "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900"
          : `relative overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900 ${imageUrl ? "aspect-square" : "h-32 md:h-48"}`
      }
    >
      {photo ? (
        <Image
          src={imageUrl}
          alt={thumbnail ? "" : title}
          fill
          sizes={thumbnail ? "64px" : LISTING_DETAIL_IMAGE_SIZES}
          unoptimized={!canOptimizeImage(imageUrl)}
          onError={() => setFailedImage(imageUrl)}
          className="object-cover"
        />
      ) : (
        <div
          className={`flex h-full items-center justify-center text-center text-neutral-500 ${thumbnail ? "p-1 text-[10px]" : "text-sm"}`}
        >
          {imageUrl ? "Photo unavailable" : "No photo yet"}
        </div>
      )}
    </div>
  );
}
