"use server";

import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";
import { isTripParticipant } from "@/lib/services/trips";

import * as tripGearService from "@/lib/services/tripGear";
import { revalidatePath } from "next/cache";

export async function getTripGear(tripId: string) {
  const callerId = await getActionUserId();
  if (!callerId || !(await isTripParticipant(tripId, callerId)))
    return unauthorizedAction;
  return tripGearService.getTripGear(tripId, callerId);
}

export async function addGearToTrip(
  tripId: string,
  gearId: string,
  userId: string,
  isShared: boolean = false,
) {
  const callerId = await getActionUserId(userId);
  if (!callerId || !(await isTripParticipant(tripId, callerId)))
    return unauthorizedAction;
  const result = await tripGearService.addGearToTrip(
    tripId,
    gearId,
    userId,
    isShared,
  );
  if (result.success) {
    revalidatePath(`/dashboard/trips/${tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function togglePacked(tripGearId: string, isPacked: boolean) {
  const callerId = await getActionUserId();
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (!(await tripGearService.isTripGearAccessible(tripGearId, callerId)))
    return { ...unauthorizedAction, code: "FORBIDDEN" as const };
  const result = await tripGearService.togglePacked(
    tripGearId,
    isPacked,
    callerId,
  );
  if (result.success && result.tripId) {
    revalidatePath(`/dashboard/trips/${result.tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function removeGearFromTrip(tripGearId: string) {
  const callerId = await getActionUserId();
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (!(await tripGearService.isTripGearAccessible(tripGearId, callerId)))
    return { ...unauthorizedAction, code: "FORBIDDEN" as const };
  const result = await tripGearService.removeGearFromTrip(tripGearId, callerId);
  if (result.success && result.tripId) {
    revalidatePath(`/dashboard/trips/${result.tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function addMultipleGearToTrip(
  tripId: string,
  gearIds: string[],
  userId: string,
  isShared: boolean = false,
) {
  const callerId = await getActionUserId(userId);
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (!(await isTripParticipant(tripId, callerId)))
    return { ...unauthorizedAction, code: "FORBIDDEN" as const };
  const result = await tripGearService.addMultipleGearToTrip(
    tripId,
    gearIds,
    userId,
    isShared,
  );
  if (result.success) {
    revalidatePath(`/dashboard/trips/${tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function getTripClosetGear(
  tripId: string,
  isShared: boolean = true,
) {
  const callerId = await getActionUserId();
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return tripGearService.getTripClosetGear(tripId, callerId, isShared);
}

export async function updateTripGear(
  tripGearId: string,
  input: tripGearService.TripGearUpdate,
) {
  const callerId = await getActionUserId();
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (!(await tripGearService.isTripGearAccessible(tripGearId, callerId)))
    return { ...unauthorizedAction, code: "FORBIDDEN" as const };
  const result = await tripGearService.updateTripGear(
    tripGearId,
    callerId,
    input,
  );
  if (result.success && result.tripId) {
    revalidatePath(`/dashboard/trips/${result.tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function setGearCommitment(
  tripGearId: string,
  action: tripGearService.GearCommitmentAction,
) {
  const callerId = await getActionUserId();
  if (!callerId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  if (!(await tripGearService.isTripGearAccessible(tripGearId, callerId, action)))
    return { ...unauthorizedAction, code: "FORBIDDEN" as const };
  const result = await tripGearService.setGearCommitment(
    tripGearId,
    callerId,
    action,
  );
  if (result.success && result.tripId) {
    revalidatePath(`/dashboard/trips/${result.tripId}`);
    revalidatePath("/dashboard");
  }
  return result;
}
