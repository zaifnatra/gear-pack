"use client";

import { useState } from "react";
import Image from "next/image";
import { canOptimizeImage } from "@/lib/images";
import { GEAR_CARD_IMAGE_SIZES } from "@/lib/card-image-sizes";
import { getCategoryDefaultImage } from "@/lib/constants/category-images";
import type { ClosetItem } from "@/lib/gear";

export function GearCard({
  item,
  onEdit,
  onSell,
  onReport,
  showWeight = true,
  readOnly = false,
}: {
  item: ClosetItem;
  onEdit?: (item: ClosetItem) => void;
  onSell?: (item: ClosetItem) => void;
  onReport?: (item: ClosetItem) => void;
  showWeight?: boolean;
  readOnly?: boolean;
}) {
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const uploadedImage =
    item.imageUrl && !failedImages.has(item.imageUrl) ? item.imageUrl : null;
  const displayImage =
    uploadedImage || getCategoryDefaultImage(item.category?.name);

  return (
    <article className="group relative min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900">
      <button
        type="button"
        disabled={readOnly || !onEdit}
        aria-label={!readOnly && onEdit ? `Edit ${item.name}` : item.name}
        onClick={() => !readOnly && onEdit?.(item)}
        className="block w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-default"
      >
        <div className="relative aspect-square w-full overflow-hidden bg-neutral-100 dark:bg-neutral-800">
          {!failedImages.has(displayImage) ? (
            <Image
              width={512}
              height={512}
              sizes={GEAR_CARD_IMAGE_SIZES}
              unoptimized={!canOptimizeImage(displayImage)}
              src={displayImage}
              alt={
                uploadedImage
                  ? item.name
                  : `${item.category?.name || "Gear"} example image`
              }
              loading="lazy"
              onError={() =>
                setFailedImages(
                  (previous) => new Set([...previous, displayImage]),
                )
              }
              className={`h-full w-full ${uploadedImage ? "object-cover" : "object-contain p-4"}`}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-neutral-500">
              Photo unavailable
            </div>
          )}
          {!uploadedImage && !failedImages.has(displayImage) && (
            <span className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-1 text-[10px] text-neutral-600">
              Category image
            </span>
          )}

          {showWeight && (
            <div className="absolute top-2 right-2 flex gap-1">
              <div className="flex h-6 items-center justify-center rounded-full bg-black/60 px-2 text-[10px] font-medium text-white backdrop-blur-sm">
                {item.weightGrams === null
                  ? "Weight not set"
                  : `${item.weightGrams}g`}
              </div>
            </div>
          )}
        </div>

        <div className="p-3">
          <h3 className="truncate font-medium text-neutral-900 dark:text-neutral-100">
            {item.name}
          </h3>
          <p className="truncate text-xs text-neutral-500">
            {item.brand || "Unknown Brand"}
          </p>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex max-w-full break-words rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
              {item.category?.name || "Uncategorized"}
            </span>
            <span
              className={`text-[10px] uppercase font-semibold ${
                item.condition === "NEW"
                  ? "text-green-600"
                  : item.condition === "POOR"
                    ? "text-red-500"
                    : "text-neutral-500"
              }`}
            >
              {item.condition}
            </span>
          </div>
        </div>
      </button>
      {readOnly && onReport && (
        <details className="border-t border-neutral-100 px-3 text-xs dark:border-neutral-800">
          <summary
            aria-label={`Options for ${item.name}`}
            className="min-h-11 cursor-pointer py-3 text-neutral-500"
          >
            Options
          </summary>
          <button
            className="min-h-11 text-neutral-600 dark:text-neutral-300"
            type="button"
            onClick={(event) => {
              onReport(item);
              event.currentTarget.closest("details")?.removeAttribute("open");
            }}
          >
            Report gear
          </button>
        </details>
      )}
      {!readOnly && onSell && (
        <div className="border-t border-neutral-100 px-3 py-2 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => onSell(item)}
            className="min-h-11 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Sell this item
          </button>
        </div>
      )}
    </article>
  );
}
