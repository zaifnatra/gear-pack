import { validateGearUpload } from "@/lib/services/gear-uploads";
import { prisma } from "@/lib/prisma";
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
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    },
  );
}

async function cacheProviderAvatar(
  supabase: SupabaseClient,
  userId: string,
  avatarUrl: string | null | undefined,
) {
  if (!avatarUrl || !isGoogleHostedAvatar(avatarUrl)) {
    return null;
  }

  try {
    const avatarBuffer = await downloadGoogleAvatar(avatarUrl);
    const imageType = await fileTypeFromBuffer(avatarBuffer);

    if (!imageType || !ALLOWED_AVATAR_MIME_TYPES.has(imageType.mime)) {
      console.warn(
        `Google avatar for ${userId} did not match an allowed image signature.`,
      );
      return null;
    }

    const filePath = `${userId}/google-avatar.${imageType.ext}`;

    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(filePath, avatarBuffer, {
        contentType: imageType.mime,
        upsert: true,
      });

    if (uploadError) {
      console.error(
        `Failed to upload cached avatar for ${userId}:`,
        uploadError,
      );
      return null;
    }

    const { data } = supabase.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(filePath);

    return data.publicUrl;
  } catch (error) {
    console.error(`Failed to cache Google avatar for ${userId}:`, error);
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
export async function syncAuthUser(params: {
  userId: string;
  email: string | null | undefined;
  fullName?: string | null;
  avatarUrl?: string | null;
  accessToken?: string | null;
  username?: string | null;
}) {
  try {
    if (await prisma.accountDeletionJob.findUnique({ where: { userId: params.userId }, select: { id: true } })) {
      return { success: false, error: "This account is being deleted." };
    }
    const dbUser = await prisma.user.findUnique({
      where: { id: params.userId },
    });

    const shouldCacheAvatar =
      !dbUser?.avatarUrl || isGoogleHostedAvatar(dbUser.avatarUrl);
    // Only build the storage client when there is actually something to cache
    const cachedAvatarUrl =
      params.accessToken &&
      shouldCacheAvatar &&
      isGoogleHostedAvatar(params.avatarUrl)
        ? await cacheProviderAvatar(
            createAuthenticatedStorageClient(params.accessToken),
            params.userId,
            params.avatarUrl,
          )
        : null;

    if (dbUser) {
      if (cachedAvatarUrl) {
        const updated = await prisma.user.update({
          where: { id: params.userId },
          data: { avatarUrl: cachedAvatarUrl },
          select: PUBLIC_USER_SELECT,
        });
        return { success: true, created: false, data: updated };
      }

      const existing = await prisma.user.findUnique({
        where: { id: params.userId },
        select: PUBLIC_USER_SELECT,
      });
      return { success: true, created: false, data: existing };
    }

    if (!params.email) {
      return {
        success: false,
        error: "Cannot create profile without an email address",
      };
    }

    const base = params.fullName?.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() ||
      params.email.split("@")[0]?.replace(/[^a-zA-Z0-9]/g, "") || "user";
    for (let attempt = 0; attempt < (params.username ? 2 : 10); attempt++) {
      const username = params.username ?? `${base.slice(0, 19)}${Math.floor(Math.random() * 1_000_000).toString().padStart(6, "0")}`;
      try {
        const result = await prisma.$transaction(async tx => {
          // Coordinate first sync with deletion intent and other syncs for this ID.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${params.userId}`}, 0))`;
          if (await tx.accountDeletionJob.findUnique({ where: { userId: params.userId }, select: { id: true } }))
            return { success: false, error: "This account is being deleted." };
          const existing = await tx.user.findUnique({ where: { id: params.userId }, select: PUBLIC_USER_SELECT });
          if (existing) return { success: true, created: false, data: existing };
          const taken = await tx.user.findUnique({ where: { username }, select: { id: true } });
          if (taken) return params.username ? { success: false, error: "Username already taken" } : { retry: true as const };
          const created = await tx.user.create({ data: {
            id: params.userId, email: params.email!, username,
            fullName: params.fullName ?? null, avatarUrl: cachedAvatarUrl,
            preferences: createDefaultPreferenceStore() as unknown as Prisma.InputJsonValue,
          }, select: PUBLIC_USER_SELECT });
          return { success: true, created: true, data: created };
        });
        if (!("retry" in result)) return result;
      } catch (error) {
        // A different account can claim this name after the pre-check. Retry
        // in a fresh transaction because PostgreSQL aborts the failed one.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      }
    }
    return { success: false, error: params.username ? "Username already taken" : "Could not choose a username. Please try again." };

  } catch (error) {
    console.error("Failed to sync auth user to Prisma:", error);
    return { success: false, error: "Failed to sync user profile", code: "UNAVAILABLE" as const };
  }
}

export async function getMe(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_USER_SELECT,
    });

    if (!user) {
      return { success: false, error: "Profile not found" };
    }

    return { success: true, data: user };
  } catch (error) {
    console.error("Failed to fetch profile:", error);
    return { success: false, error: "Failed to fetch profile", code: "UNAVAILABLE" as const };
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
    return await prisma.$transaction(async tx => {
      const existing = await tx.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } });
      const imageError = await validateGearUpload(tx, userId, data.avatarUrl, existing?.avatarUrl, true);
      if (imageError) return { success: false, data: undefined, error: imageError, code: "BAD_REQUEST" as const };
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
    return { success: false, data: undefined, error: "Failed to update profile", code: "UNAVAILABLE" as const };
  }
}

export async function deleteAccount(userId: string) {
  return requestAccountDeletion(userId);
}
