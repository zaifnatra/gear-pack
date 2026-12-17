"use client";

import Image from "next/image";
import { useState } from "react";
import { canOptimizeImage } from "@/lib/images";
import { LISTING_CARD_IMAGE_SIZES } from "@/lib/card-image-sizes";

export function ListingCardImage({
  imageUrl,
  title,
}: {
  imageUrl: string | null;
  title: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (!imageUrl || imageUrl === failedImage) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-neutral-500">
        {imageUrl ? "Photo unavailable" : "No photo yet"}
      </div>
    );
  }

  return (
    <Image
      src={imageUrl}
      alt={title}
      fill
      sizes={LISTING_CARD_IMAGE_SIZES}
      unoptimized={!canOptimizeImage(imageUrl)}
      onError={() => setFailedImage(imageUrl)}
      className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}
