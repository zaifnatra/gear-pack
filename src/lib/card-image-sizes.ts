// Match the grids and shell padding so the browser can request an image near
// the rendered card width instead of the source photo's intrinsic dimensions.
// Dashboard sidebar: 80px at md, 224px at lg; content caps at 1280px.
export const TRIP_CARD_IMAGE_SIZES =
  "(min-width: 1568px) 414px, (min-width: 1280px) calc((100vw - 328px) / 3), (min-width: 1024px) calc((100vw - 308px) / 2), (min-width: 768px) calc((100vw - 148px) / 2), (min-width: 640px) calc((100vw - 68px) / 2), calc(100vw - 32px)";

export const GEAR_CARD_IMAGE_SIZES =
  "(min-width: 1568px) 247px, (min-width: 1024px) calc((100vw - 336px) / 5), (min-width: 768px) calc((100vw - 164px) / 4), (min-width: 640px) calc((100vw - 72px) / 3), calc((100vw - 44px) / 2)";

// Friends' closets have a narrower 1152px content cap.
export const FRIEND_CLOSET_IMAGE_SIZES =
  "(min-width: 1440px) 276px, (min-width: 1280px) calc((100vw - 336px) / 4), (min-width: 1024px) calc((100vw - 320px) / 3), (min-width: 768px) calc((100vw - 160px) / 3), (min-width: 640px) calc((100vw - 64px) / 2), calc((100vw - 48px) / 2)";

// Public marketplace sidebar: 224px from md; content caps at 1152px.
export const LISTING_CARD_IMAGE_SIZES =
  "(min-width: 1448px) 276px, (min-width: 1024px) calc((100vw - 344px) / 4), (min-width: 768px) calc((100vw - 296px) / 3), calc((100vw - 56px) / 2)";
