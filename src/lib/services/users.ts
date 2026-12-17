import {
  lockImageAccounts,
  validateGearUpload,
} from "@/lib/services/gear-uploads";
import { prisma } from "@/lib/prisma";
import { lockProjectImage, projectImageUrl } from "@/lib/services/gear-uploads";
import { randomUUID } from "node:crypto";
import { createDefaultPreferenceStore } from "@/lib/ai/preferences";
import { requestAccountDeletion } from "@/lib/services/accountDeletion";
import { Prisma } from "@prisma/client";
import {
  createClient as createSupabaseClient,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { fileTypeFromBuffer } from "file-type";
import {
  downloadGoogleAvatar,
  isGoogleHostedAvatar,
} from "@/lib/avatar-download";

const AVATAR_BUCKET = "avatars";
const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
]);

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  fullName: true,
  avatarUrl: true,
  bio: true,
  location: true,
  isPaid: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

function createAuthenticatedStorageClient(accessToken: string) {
  const deadline = AbortSignal.timeout(10_000);
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => {
          const signal = AbortSignal.any([deadline, ...(init?.signal ? [init.signal] : [])]);
          signal.throwIfAborted();
          return fetch(input, { ...init, signal });
        },
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    },
  );
}

type CachedAvatar = { path: string; url: string };

/** Keep tombstones after removal so a delayed upload cannot be used by a later save. */
async function discardCachedAvatar(
  supabase: SupabaseClient,
  userId: string,
  path: string,
) {
  try {
    const removable = await prisma.$transaction(async (tx) => {
      await lockProjectImage(tx, AVATAR_BUCKET, path);
      const url = projectImageUrl(AVATAR_BUCKET, path);
      const [user, gear, trip, listing] = await Promise.all([
        tx.user.findFirst({ where: { avatarUrl: url }, select: { id: true } }),
        tx.gearItem.findFirst({
          where: { imageUrl: url },
          select: { id: true },
        }),
        tx.trip.findFirst({ where: { imageUrl: url }, select: { id: true } }),
        tx.marketplaceListing.findFirst({
          where: { imageUrl: url },
          select: { id: true },
        }),
      ]);
      if (user || gear || trip || listing) return false;
      await tx.discardedUpload.upsert({
        where: { bucket_path: { bucket: AVATAR_BUCKET, path } },
        create: { bucket: AVATAR_BUCKET, path },
        update: {},
      });
      return true;
    });
    if (
      removable &&
      (await supabase.storage.from(AVATAR_BUCKET).remove([path])).error
    )
      console.error("Failed to remove unused provider avatar.");
  } catch {
    console.error("Failed to discard unused provider avatar.");
  }
}

async function retryDiscardedAvatars(supabase: SupabaseClient, userId: string) {
  try {
    // Only existing objects need retry; completed tombstones cannot crowd out work.
    const rows = await prisma.$queryRaw<{ path: string }[]>`
      SELECT d.path FROM "DiscardedUpload" d JOIN storage.objects o
        ON o.bucket_id = d.bucket AND o.name = d.path
      WHERE d.bucket = 'avatars' AND o.owner_id = ${userId}
        AND starts_with(d.path, ${`${userId}/`})
      ORDER BY d."discardedAt", d.path LIMIT 20
    `;
    for (const row of rows)
      await discardCachedAvatar(supabase, userId, row.path);
  } catch {
    console.error("Failed to retry unused provider avatars.");
  }
}

async function cacheProviderAvatar(
  supabase: SupabaseClient,
  userId: string,
  avatarUrl: string | null | undefined,
): Promise<CachedAvatar | null> {
  if (!avatarUrl || !isGoogleHostedAvatar(avatarUrl)) return null;
  let path: string | null = null;
  try {
    const avatarBuffer = await downloadGoogleAvatar(avatarUrl);
    const imageType = await fileTypeFromBuffer(avatarBuffer);
    if (!imageType || !ALLOWED_AVATAR_MIME_TYPES.has(imageType.mime))
      return null;
    // Immutable names prevent overlapping syncs from replacing a committed photo.
    path = `${userId}/${randomUUID()}.${imageType.ext}`;
    const { error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, avatarBuffer, {
        contentType: imageType.mime,
        upsert: false,
      });
    if (error) throw error;
    return { path, url: projectImageUrl(AVATAR_BUCKET, path) };
  } catch {
    if (path) await discardCachedAvatar(supabase, userId, path);
    console.error("Failed to cache provider avatar.");
    return null;
  }
}

/**
 * Idempotent find-or-create of the Prisma User row for an authenticated
 * Supabase user. The web OAuth callback and the native app's post-sign-in
 * `POST /api/v1/auth/sync` both go through here, so a first-time Google or
 * Apple sign-in from any client always ends up with a User row.
 *
 * Tolerates missing metadata (Sign in with Apple often provides no name and
 * a private-relay email): the username falls back to the email prefix.
 */
type AuthSyncResult = {
  success: boolean;
  created?: boolean;
  data?: Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }>;
  error?: string;
  code?: "UNAVAILABLE";
};
export async function syncAuthUser(params: {
  userId: string;
  email: string | null | undefined;
  fullName?: string | null;
  avatarUrl?: string | null;
  accessToken?: string | null;
  username?: string | null;
}): Promise<AuthSyncResult> {
  let cached: CachedAvatar | null = null;
  let storage: SupabaseClient | null = null;
  let retained = false;
  try {
    if (
      await prisma.accountDeletionJob.findUnique({
        where: { userId: params.userId },
        select: { id: true },
      })
    )
      return { success: false, error: "This account is being deleted." };
    const dbUser = await prisma.user.findUnique({
      where: { id: params.userId },
    });
    const originalAvatar = dbUser?.avatarUrl ?? null;
    if (
      params.accessToken &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      try {
        storage = createAuthenticatedStorageClient(params.accessToken);
      } catch {
        console.error("Provider avatar Storage is unavailable.");
      }
    }
    if (storage) {
      await retryDiscardedAvatars(storage, params.userId);
      if (
        (!originalAvatar || isGoogleHostedAvatar(originalAvatar)) &&
        isGoogleHostedAvatar(params.avatarUrl)
      )
        cached = await cacheProviderAvatar(
          storage,
          params.userId,
          params.avatarUrl,
        );
    }
    if (!dbUser && !params.email)
      return {
        success: false,
        error: "Cannot create profile without an email address",
      };
    const base =
      params.fullName?.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() ||
      params.email?.split("@")[0]?.replace(/[^a-zA-Z0-9]/g, "") ||
      "user";
    for (let attempt = 0; attempt < (params.username ? 2 : 10); attempt++) {
      const username =
        params.username ??
        `${base.slice(0, 19)}${Math.floor(Math.random() * 1_000_000)
          .toString()
          .padStart(6, "0")}`;
      try {
        const result = await prisma.$transaction(async (tx) => {
          // Downloads and Storage calls occur outside this account lock.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${params.userId}`}, 0))`;
          if (
            await tx.accountDeletionJob.findUnique({
              where: { userId: params.userId },
              select: { id: true },
            })
          )
            return { success: false, error: "This account is being deleted." };
          const existing = await tx.user.findUnique({
            where: { id: params.userId },
            select: PUBLIC_USER_SELECT,
          });
          let avatar = cached;
          if (avatar) {
            await lockProjectImage(tx, AVATAR_BUCKET, avatar.path);
            const discarded = await tx.discardedUpload.findUnique({
              where: {
                bucket_path: { bucket: AVATAR_BUCKET, path: avatar.path },
              },
              select: { path: true },
            });
            const objects = await tx.$queryRaw<
              { present: boolean }[]
            >`SELECT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'avatars' AND name = ${avatar.path} AND owner_id = ${params.userId}) AS present`;
            if (discarded || !objects[0]?.present) avatar = null;
          }
          if (existing) {
            // Preserve a manual photo or a provider cache committed by another sync.
            const data =
              avatar && existing.avatarUrl === originalAvatar
                ? await tx.user.update({
                    where: { id: params.userId },
                    data: { avatarUrl: avatar.url },
                    select: PUBLIC_USER_SELECT,
                  })
                : existing;
            return { success: true, created: false, data };
          }
          if (!params.email)
            return {
              success: false,
              error: "Cannot create profile without an email address",
            };
          const taken = await tx.user.findUnique({
            where: { username },
            select: { id: true },
          });
          if (taken)
            return params.username
              ? { success: false, error: "Username already taken" }
              : { retry: true as const };
          const created = await tx.user.create({
            data: {
              id: params.userId,
              email: params.email,
              username,
              fullName: params.fullName ?? null,
              avatarUrl: avatar?.url ?? null,
              preferences:
                createDefaultPreferenceStore() as unknown as Prisma.InputJsonValue,
            },
            select: PUBLIC_USER_SELECT,
          });
          return { success: true, created: true, data: created };
        });
        if (!("retry" in result)) {
          retained = !!(
            result.success &&
            cached &&
            result.data?.avatarUrl === cached.url
          );
          return result;
        }
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2002"
        )
          throw error;
      }
    }
    return {
      success: false,
      error: params.username
        ? "Username already taken"
        : "Could not choose a username. Please try again.",
    };
  } catch (error) {
    console.error("Failed to sync auth user to Prisma:", error);
    return {
      success: false,
      error: "Failed to sync user profile",
      code: "UNAVAILABLE" as const,
    };
  } finally {
    // The reference check protects a transaction that committed before a lost response.
    if (cached && storage && !retained)
      await discardCachedAvatar(storage, params.userId, cached.path);
  }
}

export async function getMe(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return {
            success: false,
            data: undefined,
            error: "This account is being removed.",
            code: "FORBIDDEN" as const,
          };
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: PUBLIC_USER_SELECT,
        });
        if (!user)
          return {
            success: false,
            data: undefined,
            error: "Profile not found",
            code: "NOT_FOUND" as const,
          };
        return { success: true, data: user };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to fetch profile:", error);
    return {
      success: false,
      error: "Failed to fetch profile",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function updateProfile(
  userId: string,
  data: {
    fullName?: string;
    bio?: string;
    avatarUrl?: string;
    location?: string;
  },
) {
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await lockImageAccounts(tx, userId, data.avatarUrl)))
        return {
          success: false,
          data: undefined,
          error: "An account for this image is being deleted.",
          code: "FORBIDDEN" as const,
        };
      const existing = await tx.user.findUnique({
        where: { id: userId },
        select: { avatarUrl: true },
      });
      const imageError = await validateGearUpload(
        tx,
        userId,
        data.avatarUrl,
        existing?.avatarUrl,
        true,
      );
      if (imageError)
        return {
          success: false,
          data: undefined,
          error: imageError,
          code: "BAD_REQUEST" as const,
        };
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          ...(data.fullName !== undefined
            ? { fullName: data.fullName || null }
            : {}),
          ...(data.bio !== undefined ? { bio: data.bio || null } : {}),
          ...(data.avatarUrl !== undefined
            ? { avatarUrl: data.avatarUrl || null }
            : {}),
          ...(data.location !== undefined
            ? { location: data.location || null }
            : {}),
        },
        select: PUBLIC_USER_SELECT,
      });

      return { success: true, data: user };
    });
  } catch (error) {
    console.error("Failed to update profile:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to update profile",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function deleteAccount(userId: string) {
  return requestAccountDeletion(userId);
}
