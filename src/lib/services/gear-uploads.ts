import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const filename =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$/i;
function storageOrigin() {
  return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
}
export function gearUploadUrl(path: string) {
  return projectImageUrl("gear", path);
}
export function projectImageUrl(bucket: string, path: string) {
  return `${storageOrigin()}/storage/v1/object/public/${bucket}/${path}`;
}
export function projectImageReference(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== storageOrigin()) return null;
    const match =
      /^\/storage\/v1\/object\/public\/(gear|avatars|trips)\/(.+)$/.exec(
        url.pathname,
      );
    if (!match || value !== projectImageUrl(match[1], match[2])) return null;
    return { bucket: match[1], path: match[2] };
  } catch {
    return null;
  }
}
/** Acquire every account before resource/upload locks; no provider calls occur here. */
export async function lockImageAccounts(
  tx: Prisma.TransactionClient,
  actorId: string,
  imageUrl?: string | null,
) {
  const reference = projectImageReference(imageUrl);
  if (imageUrl && !reference) {
    try {
      const url = new URL(imageUrl);
      if (url.origin === storageOrigin()) {
        let pathname: string;
        try {
          pathname = decodeURIComponent(url.pathname);
        } catch {
          return false;
        }
        if (
          /^\/storage\/v1\/(?:object|render\/image)\/public\/(gear|avatars|trips)(?:\/|$)/.test(
            pathname,
          )
        )
          return false;
      }
    } catch {
      /* External URLs are handled by the existing image validator. */
    }
  }
  let sourceOwner: string | undefined;
  let sourceUnavailable = false;
  if (reference) {
    const rows = await tx.$queryRaw<
      { owner_id: string | null }[]
    >`SELECT owner_id FROM storage.objects WHERE bucket_id = ${reference.bucket} AND name = ${reference.path}`;
    sourceOwner = rows[0]?.owner_id ?? undefined;
    sourceUnavailable = !sourceOwner;
    // Folder identity also fences an object that deletion has already removed.
    if (!sourceOwner && reference.path.includes("/"))
      sourceOwner = reference.path.split("/")[0];
  }
  const ids = [
    ...new Set([actorId, ...(sourceOwner ? [sourceOwner] : [])]),
  ].sort();
  for (const id of ids)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${id}`}, 0))`;
  if (sourceUnavailable) return false;
  if (
    await tx.accountDeletionJob.findFirst({
      where: { userId: { in: ids } },
      select: { id: true },
    })
  )
    return false;
  if ((await tx.user.count({ where: { id: { in: ids } } })) !== ids.length)
    return false;
  if (reference) {
    await lockProjectImage(tx, reference.bucket, reference.path);
    if (
      await tx.discardedUpload.findUnique({
        where: { bucket_path: reference },
        select: { path: true },
      })
    )
      return false;
    const rows = await tx.$queryRaw<
      { owner_id: string | null }[]
    >`SELECT owner_id FROM storage.objects WHERE bucket_id = ${reference.bucket} AND name = ${reference.path}`;
    if (rows[0]?.owner_id !== sourceOwner) return false;
  }
  return true;
}
export async function lockProjectImage(
  tx: Prisma.TransactionClient,
  bucket: string,
  path: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`upload:${bucket}:${path}`}, 0))`;
}
export function ownedGearUploadPath(userId: string, path: string) {
  const [owner, file, extra] = path.split("/");
  return owner === userId && !extra && filename.test(file ?? "");
}
export function isGearStorageUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.origin === storageOrigin() &&
      url.pathname.startsWith("/storage/v1/object/public/gear/")
    );
  } catch {
    return false;
  }
}
export async function lockGearUpload(
  tx: Prisma.TransactionClient,
  path: string,
) {
  await lockProjectImage(tx, "gear", path);
}
/** External images remain supported; project gear uploads must belong to this user and still exist. */
export async function validateGearUpload(
  tx: Prisma.TransactionClient,
  userId: string,
  imageUrl?: string,
  existingUrl?: string | null,
  allowPublicReuse = false,
) {
  if (!imageUrl || !isGearStorageUrl(imageUrl)) return null;
  const path = imageUrl.slice(gearUploadUrl("").length);
  // Cleanup accepts only new UUID uploads, so unchanged legacy paths cannot be discarded.
  if (imageUrl === existingUrl && !filename.test(path.split("/")[1] ?? ""))
    return null;
  const ownerId = allowPublicReuse ? path.split("/")[0] : userId;
  if (
    !ownerId ||
    !ownedGearUploadPath(ownerId, path) ||
    gearUploadUrl(path) !== imageUrl
  )
    return "Choose an image uploaded to your own closet.";
  await lockGearUpload(tx, path);
  if (
    await tx.discardedUpload.findUnique({
      where: { bucket_path: { bucket: "gear", path } },
      select: { path: true },
    })
  )
    return "This image was discarded. Please upload it again.";
  const rows = await tx.$queryRaw<
    { present: boolean }[]
  >`SELECT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'gear' AND name = ${path} AND owner_id = ${ownerId}) AS present`;
  return rows[0]?.present
    ? null
    : "This image is no longer available. Please upload it again.";
}

type RemoveUploads = (paths: string[]) => Promise<{ error: unknown }>;
/** Commit discard intent before calling Storage: even an eventual delete cannot race a later save. */
export async function discardGearUploads(
  userId: string,
  paths: string[],
  remove: RemoveUploads,
) {
  if (
    !Array.isArray(paths) ||
    paths.length > 20 ||
    paths.some(
      (path) => typeof path !== "string" || !ownedGearUploadPath(userId, path),
    )
  ) {
    return {
      success: false,
      error: "Invalid uploaded images.",
      code: "BAD_REQUEST" as const,
    };
  }
  try {
    const removable = await prisma.$transaction(async (tx) => {
      const selected: string[] = [];
      for (const path of [...new Set(paths)].sort()) {
        await lockGearUpload(tx, path);
        const url = gearUploadUrl(path);
        const [gear, listing, trip, avatar] = await Promise.all([
          tx.gearItem.findFirst({
            where: { imageUrl: url },
            select: { id: true },
          }),
          tx.marketplaceListing.findFirst({
            where: { imageUrl: url },
            select: { id: true },
          }),
          tx.trip.findFirst({ where: { imageUrl: url }, select: { id: true } }),
          tx.user.findFirst({
            where: { avatarUrl: url },
            select: { id: true },
          }),
        ]);
        if (gear || listing || trip || avatar) continue;
        const rows = await tx.$queryRaw<
          { present: boolean }[]
        >`SELECT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'gear' AND name = ${path} AND owner_id = ${userId}) AS present`;
        if (!rows[0]?.present) continue;
        await tx.discardedUpload.upsert({
          where: { bucket_path: { bucket: "gear", path } },
          create: { bucket: "gear", path },
          update: {},
        });
        selected.push(path);
      }
      return selected;
    });
    if (removable.length && (await remove(removable)).error)
      return {
        success: false,
        error: "Could not remove unused images. Please try again.",
        code: "UNAVAILABLE" as const,
      };
    return { success: true };
  } catch (error) {
    console.error("Failed to discard gear uploads:", error);
    return {
      success: false,
      error: "Could not remove unused images. Please try again.",
      code: "UNAVAILABLE" as const,
    };
  }
}
