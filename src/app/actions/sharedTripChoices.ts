'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'
import { getSharedOngoingTripChoices as getChoices, type SharedTripChoiceOptions } from '@/lib/services/sharedTripChoices'

export async function getSharedOngoingTripChoices(viewerId: string, ownerId: string, options: SharedTripChoiceOptions = {}) {
  if (!(await getActionUserId(viewerId))) return unauthorizedAction
  return getChoices(viewerId, ownerId, options)
}
