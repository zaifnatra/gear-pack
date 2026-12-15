import { assetBaseUrl } from "./public-assets";
/** Match the image optimizer's configured hosts; other URLs render directly. */
export function canOptimizeImage(source: string) {
  if (source.startsWith("/") && !source.startsWith("//")) return true;
  try {
    const url = new URL(source);
    return (
      url.protocol === "https:" &&
      (url.hostname.endsWith(".supabase.co") ||
        url.hostname === "images.unsplash.com" ||
        (!!assetBaseUrl() && source.startsWith(`${assetBaseUrl()}/`)))
    );
  } catch {
    return false;
  }
}
