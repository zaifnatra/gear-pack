import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
config({ path: resolve(root, ".env.local"), quiet: true });
const bucket = "site-assets";
const mime = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
};
const paths = [
  "signinpicture.jpeg",
  "header1.jpg",
  "header2.jpg",
  "header3.jpg",
  "header4.jpg",
  ...(await readdir(resolve(root, "public/categories")))
    .sort()
    .map((name) => `categories/${name}`),
];
const assets = await Promise.all(
  paths.map(async (path) => {
    const type = mime[path.slice(path.lastIndexOf(".")).toLowerCase()];
    if (!type) throw new Error(`Unsupported site asset: ${path}`);
    const bytes = await readFile(resolve(root, "public", path));
    if (bytes.length > 10 * 1024 * 1024)
      throw new Error(`Site asset exceeds 10 MB: ${path}`);
    return { path, bytes, type };
  }),
);
const hash = createHash("sha256");
for (const asset of assets)
  hash.update(asset.path).update("\0").update(asset.bytes);
const version = hash.digest("hex").slice(0, 20);
console.log(
  `${assets.length} public site photos, ${(assets.reduce((sum, a) => sum + a.bytes.length, 0) / 1024 / 1024).toFixed(2)} MB, version ${version}`,
);
if (!process.argv.includes("--upload")) {
  console.log(
    "Dry run. Use --upload after configuring the target Supabase project and server-only admin key.",
  );
  process.exit(0);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key)
  throw new Error(
    "Configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
const project = new URL(url);
if (project.protocol !== "https:")
  throw new Error("The target Supabase project must use HTTPS.");
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const existing = await supabase.storage.getBucket(bucket);
if (!existing.error && !existing.data.public)
  throw new Error(
    "Existing site-assets bucket is private. Review its contents before making it public.",
  );
if (existing.error) {
  const missing =
    String(existing.error.statusCode) === "404" ||
    /^bucket not found$/i.test(existing.error.message.trim());
  if (!missing)
    throw new Error(
      `Bucket lookup failed (status ${Number(existing.error.statusCode) || "unknown"}). Wait for project readiness and verify access before retrying.`,
    );
  const created = await supabase.storage.createBucket(bucket, {
    public: true,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: [...new Set(Object.values(mime))],
  });
  if (created.error)
    throw new Error(
      "Unable to create the site-assets bucket. Check project access and bucket configuration.",
    );
}
for (const { path, bytes, type } of assets) {
  const object = `${version}/${path}`;
  const result = await supabase.storage.from(bucket).upload(object, bytes, {
    contentType: type,
    cacheControl: "31536000",
    upsert: false,
  });
  // Re-running is safe: versioned content is immutable, and existing bytes are verified below.
  if (
    result.error &&
    !["Duplicate", "409"].includes(String(result.error.statusCode)) &&
    !/already exists/i.test(result.error.message)
  ) {
    throw new Error(
      `Upload failed for ${path}. Check Storage access and limits.`,
    );
  }
  const { data } = supabase.storage.from(bucket).getPublicUrl(object);
  const response = await fetch(data.publicUrl, {
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith(type))
    throw new Error(`Public image response failed for ${path}.`);
  const downloaded = Buffer.from(await response.arrayBuffer());
  if (!downloaded.equals(bytes))
    throw new Error(`Public image bytes do not match for ${path}.`);
  console.log(`Verified ${path}`);
}
console.log(
  `NEXT_PUBLIC_ASSET_BASE_URL=${url.replace(/\/$/, "")}/storage/v1/object/public/${bucket}/${version}`,
);
console.log(
  "Set this public URL in Vercel and rebuild. Keep the admin key server-only. Local photo fallbacks remain available.",
);
