"use server";
import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";
import * as plans from "@/lib/services/tripPlans";
import { revalidatePath } from "next/cache";
export async function getTripPlanContext(
  sourceTripId?: string,
  kitTripId?: string,
) {
  const userId = await getActionUserId();
  return userId
    ? plans.getTripPlanContext(userId, sourceTripId, kitTripId)
    : unauthorizedAction;
}
export async function createReviewedTrip(
  input: unknown,
  expectedActorId: string,
) {
  if (typeof expectedActorId !== "string" || !expectedActorId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const userId = await getActionUserId(expectedActorId);
  if (!userId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await plans.createReviewedTrip(userId, input);
  if (result.success) revalidatePath("/dashboard/trips");
  return result;
}
export async function applyPlannedKit(
  tripId: string,
  gearIds: string[],
  expectedActorId: string,
) {
  if (typeof expectedActorId !== "string" || !expectedActorId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const userId = await getActionUserId(expectedActorId);
  if (!userId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await plans.applyPlannedKit(userId, tripId, gearIds);
  if (result.success) revalidatePath(`/dashboard/trips/${tripId}`);
  return result;
}
