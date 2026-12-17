'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'
import { getSharedOngoingTripChoices as getChoices, type SharedTripChoiceOptions } from '@/lib/services/sharedTripChoices'

export async function getSharedOngoingTripChoices(viewerId: string, ownerId: string, options: SharedTripChoiceOptions = {}) {
  if (!(await getActionUserId(viewerId))) return { ...unauthorizedAction, code: 'UNAUTHENTICATED' as const }
  return getChoices(viewerId, ownerId, options)
}
