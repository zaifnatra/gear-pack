"use server";

import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";

import * as tripsService from "@/lib/services/trips";
import type { TripInput } from "@/lib/services/trips";
import { revalidatePath } from "next/cache";
import * as tripPages from "@/lib/services/tripPages";

export async function getTripPage(userId: string, options: Parameters<typeof tripPages.getTripPage>[1] = {}) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return tripPages.getTripPage(userId, options);
}

export async function getTripInvitePage(userId: string, options: Parameters<typeof tripPages.getTripInvitePage>[1] = {}) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return tripPages.getTripInvitePage(userId, options);
}

export async function createTrip(userId: string, data: TripInput) {
  if (!(await getActionUserId(userId))) return unauthorizedAction;
  const result = await tripsService.createTrip(userId, data);
  if (result.success) {
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/trips");
  }
  return result;
}

export async function inviteUserToTrip(
  tripId: string,
  friendId: string,
  performerId: string,
) {
  if (!(await getActionUserId(performerId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await tripsService.inviteUserToTrip(
    tripId,
    friendId,
    performerId,
  );
  if (result.success) {
    revalidatePath("/dashboard"); // notification badge
    revalidatePath("/dashboard/trips");
  }
  return result;
}

export async function respondToTripInvite(
  tripId: string,
  userId: string,
  status: "ACCEPTED" | "DECLINED",
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await tripsService.respondToTripInvite(tripId, userId, status);
  if (result.success) {
    revalidatePath("/dashboard"); // notification badge
    revalidatePath("/dashboard/trips");
  }
  return result;
}

export async function getTripInvites(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction;
  return tripsService.getTripInvites(userId);
}

export async function getTrips(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction;
  return tripsService.getTrips(userId);
}

export async function getTrip(tripId: string) {
  const userId = await getActionUserId();
  if (!userId) return { ...unauthorizedAction, trip: null };
  return tripsService.getTrip(tripId, userId);
}

export async function deleteTrip(tripId: string, userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction;
  const result = await tripsService.deleteTrip(tripId, userId);
  if (result.success) {
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/trips");
  }
  return result;
}

export async function getFriendTrips(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction;
  return tripsService.getFriendTrips(userId);
}

export async function updateTripImage(
  tripId: string,
  imageUrl: string,
  userId: string,
  expectedImageUrl: string | null,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (expectedImageUrl === undefined)
    return { success: false, error: "Refresh the trip before changing its cover.", code: "BAD_REQUEST" as const };
  const result = await tripsService.updateTripImage(tripId, imageUrl, userId, expectedImageUrl);
  if (result.success) {
    revalidatePath("/dashboard/trips");
    revalidatePath("/dashboard");
  }
  return result;
}
