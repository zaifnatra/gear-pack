"use client";

import { useState } from "react";
import Image from "next/image";
import { Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { canOptimizeImage } from "@/lib/images";

interface SocialAvatarProps {
  src?: string | null;
  name?: string | null;
  isGroup?: boolean;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  className?: string;
}

const sizeClasses = {
  sm: "h-8 w-8 text-[10px]",
  md: "h-9 w-9 text-xs",
  lg: "h-10 w-10 text-sm",
  xl: "h-16 w-16 text-lg",
  "2xl": "h-20 w-20 text-xl",
};

const imageSizes = { sm: 32, md: 36, lg: 40, xl: 64, "2xl": 80 };

const iconSizes = {
  sm: "h-4 w-4",
  md: "h-4 w-4",
  lg: "h-[18px] w-[18px]",
  xl: "h-8 w-8",
  "2xl": "h-10 w-10",
};

function getInitials(name?: string | null) {
  const fallback = "U";
  if (!name) return fallback;

  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SocialAvatar({
  src,
  name,
  isGroup = false,
  size = "md",
  className,
}: SocialAvatarProps) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const showImage = !!src && failedImage !== src;
  const label = name || (isGroup ? "Group avatar" : "User avatar");

  return (
    <div
      className={cn(
        "flex shrink-0 overflow-hidden rounded-full border border-neutral-200 bg-neutral-200 dark:border-neutral-700",
        sizeClasses[size],
        className,
      )}
    >
      {showImage ? (
        <Image
          src={src}
          alt={label}
          width={imageSizes[size]}
          height={imageSizes[size]}
          loading="lazy"
          unoptimized={!canOptimizeImage(src)}
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setFailedImage(src ?? null)}
        />
      ) : (
        <div
          role="img"
          aria-label={label}
          className="flex h-full w-full items-center justify-center bg-emerald-100 font-bold text-emerald-600 dark:bg-emerald-900/30"
        >
          {isGroup ? (
            <Users aria-hidden="true" className={iconSizes[size]} />
          ) : (
            <span aria-hidden="true">{getInitials(name)}</span>
          )}
        </div>
      )}
    </div>
  );
}
