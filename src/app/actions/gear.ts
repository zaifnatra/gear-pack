"use server";

import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";

import { getFriendClosetPage as closetPage } from "@/lib/services/friendCloset";
import * as gearService from "@/lib/services/gear";
import type { GearItemInput } from "@/lib/services/gear";
import { discardGearUploads as discardUploads } from "@/lib/services/gear-uploads";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/rate-limit";

export async function discardGearUploads(paths: string[]) {
  const userId = await getActionUserId();
  if (!userId) return unauthorizedAction;
  if (
    !(
      await checkRateLimit(`gear-upload-discard:${userId}`, 120, 60 * 60 * 1000)
    ).allowed
  )
    return {
      success: false,
      error: "Please wait before removing more images.",
      code: "RATE_LIMITED" as const,
    };
  const client = await createClient({ timeoutMs: 10_000 });
  return discardUploads(userId, paths, (selected) =>
    client.storage.from("gear").remove(selected),
  );
}

export async function getGearItems(userId: string) {
  const callerId = await getActionUserId();
  if (!callerId) return unauthorizedAction;
  return gearService.getGearItems(userId, callerId === userId, callerId);
}

export async function createGearItem(userId: string, data: GearItemInput) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return gearService.createGearItem(userId, data);
}

export async function updateGearItem(
  gearId: string,
  userId: string,
  data: GearItemInput,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return gearService.updateGearItem(gearId, userId, data);
}

export async function deleteGearItem(gearId: string, userId: string) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return gearService.deleteGearItem(gearId, userId);
}

export async function getFriendClosetPage(
  targetUserId: string,
  cursor?: string,
  options: import('@/lib/services/friendCloset').FriendClosetOptions = {},
) {
  const callerId = await getActionUserId();
  if (!callerId)
    return {
      ...unauthorizedAction,
      nextCursor: null,
      code: "UNAUTHENTICATED" as const,
    };
  return closetPage(targetUserId, callerId, cursor, options);
}
