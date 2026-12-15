'use server'
import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'
import * as plans from '@/lib/services/tripPlans'
import { revalidatePath } from 'next/cache'
export async function getTripPlanContext(sourceTripId?: string, kitTripId?: string) {
  const userId = await getActionUserId()
  return userId ? plans.getTripPlanContext(userId, sourceTripId, kitTripId) : unauthorizedAction
}
export async function createReviewedTrip(input: unknown) {
  const userId = await getActionUserId()
  if (!userId) return unauthorizedAction
  const result = await plans.createReviewedTrip(userId, input)
  if (result.success) revalidatePath('/dashboard/trips')
  return result
}
export async function applyPlannedKit(tripId: string, gearIds: string[]) {
  const userId = await getActionUserId()
  if (!userId) return unauthorizedAction
  const result = await plans.applyPlannedKit(userId, tripId, gearIds)
  if (result.success) revalidatePath(`/dashboard/trips/${tripId}`)
  return result
}
