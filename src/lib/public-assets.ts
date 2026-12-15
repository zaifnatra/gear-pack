/** Public, administrator-managed site photography. User uploads use their own buckets. */
export function assetBaseUrl(value = process.env.NEXT_PUBLIC_ASSET_BASE_URL) {
  if (!value) return null;
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "NEXT_PUBLIC_ASSET_BASE_URL must be a public HTTPS directory URL without credentials, query, or fragment.",
    );
  }
  return url.toString().replace(/\/$/, "");
}

export function publicAsset(path: string, base = assetBaseUrl()) {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.split("/").some((part) => part === ".." || part === ".")
  ) {
    throw new Error(
      "Site asset paths must be absolute local paths without traversal.",
    );
  }
  return base
    ? `${base}${path.split("/").map(encodeURIComponent).join("/")}`
    : path;
}
