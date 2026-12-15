import { prisma } from "@/lib/prisma";
import { createDefaultPreferenceStore } from "@/lib/ai/preferences";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Prisma } from "@prisma/client";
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

    let username: string | undefined;
    if (params.username) {
      const taken = await prisma.user.findUnique({
        where: { username: params.username },
      });
      if (taken) {
        return { success: false, error: "Username already taken" };
      }
      username = params.username;
    } else {
      // Generate unique username
      const base =
        params.fullName?.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() ||
        params.email.split("@")[0]?.replace(/[^a-zA-Z0-9]/g, "") ||
        "user";
      // Keep the suffix even for long provider names, and retry existing names.
      for (let attempt = 0; attempt < 10; attempt++) {
        const suffix = Math.floor(Math.random() * 1_000_000)
          .toString()
          .padStart(6, "0");
        const candidate = `${base.slice(0, 19)}${suffix}`;
        if (!(await prisma.user.findUnique({ where: { username: candidate }, select: { id: true } }))) {
          username = candidate;
          break;
        }
      }
      if (!username)
        return { success: false, error: "Could not choose a username. Please try again." };
    }

    const created = await prisma.user.create({
      data: {
        id: params.userId,
        email: params.email,
        username,
        fullName: params.fullName ?? null,
        avatarUrl: cachedAvatarUrl,
        preferences:
          createDefaultPreferenceStore() as unknown as Prisma.InputJsonValue,
      },
      select: PUBLIC_USER_SELECT,
    });

    return { success: true, created: true, data: created };
  } catch (error) {
    console.error("Failed to sync auth user to Prisma:", error);
    return { success: false, error: "Failed to sync user profile" };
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
    return { success: false, error: "Failed to fetch profile" };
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
    const user = await prisma.user.update({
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
  } catch (error) {
    console.error("Failed to update profile:", error);
    return { success: false, error: "Failed to update profile" };
  }
}

/**
 * Deletes the user's application data AND the Supabase auth user.
 * Deleting only the Prisma row would leave a login-able auth account behind
 * — Apple's account-deletion guideline (5.1.1(v)) requires the real thing.
 */
export async function deleteAccount(userId: string) {
  try {
    const admin = createAdminClient();
    if (!admin)
      return {
        success: false,
        error:
          "Account deletion is not configured. Your account has not been changed.",
      };
    // Supabase will not delete an Auth user who still owns Storage objects.
    // Read authoritative ownership instead of trusting user-supplied image URLs
    // or folder names, including legacy uploads outside the current folder layout.
    try {
      for (let batch = 0; batch < 100; batch++) {
        const objects = await prisma.$queryRaw<{ bucket_id: string; name: string }[]>`
          SELECT bucket_id, name FROM storage.objects
          WHERE owner_id = ${userId} AND bucket_id IN ('gear', 'avatars', 'trips')
          ORDER BY bucket_id, name LIMIT 100
        `;
        if (!objects.length) break;
        for (const bucket of new Set(objects.map((object) => object.bucket_id))) {
          const names = objects.filter((object) => object.bucket_id === bucket).map((object) => object.name);
          const { error: removalError } = await admin.storage.from(bucket).remove(names);
          if (removalError) throw new Error("Storage removal failed");
        }
        if (batch === 99) throw new Error("Storage cleanup needs another attempt");
      }
    } catch {
      return {
        success: false,
        error: "Could not finish removing your photos. Please retry account deletion. Your sign-in account and profile have not been deleted.",
      };
    }
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error)
      return {
        success: false,
        error:
          "Could not remove your sign-in account. Please retry or contact support. Your profile has not been deleted.",
      };
    await prisma.$transaction(async (tx) => {
      // Remove live listings before cascading gear deletion (live listings
      // require a gear reference), and release reservations held by the buyer.
      await tx.marketplaceListing.deleteMany({ where: { sellerId: userId } });
      await tx.marketplaceListing.updateMany({
        where: { reservedById: userId, status: "RESERVED" },
        data: { status: "ACTIVE", reservedById: null, reservedUntil: null },
      });
      await tx.user.delete({ where: { id: userId } });
    });
    return { success: true };
  } catch (error) {
    console.error("Failed to delete account:", error);
    return {
      success: false,
      error:
        "Could not finish account deletion. Contact the app administrator to complete removal.",
    };
  }
}
