'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'

import * as socialService from '@/lib/services/social'
import { revalidatePath } from 'next/cache'

export async function searchUsers(query: string, currentUserId: string) {
  if (!(await getActionUserId(currentUserId))) return unauthorizedAction
  return socialService.searchUsers(query, currentUserId)
}

export async function sendFriendRequest(senderId: string, receiverId: string) {
  if (!(await getActionUserId(senderId))) return unauthorizedAction
  const result = await socialService.sendFriendRequest(senderId, receiverId)
  if (result.success) {
    revalidatePath('/dashboard') // notification badge
    revalidatePath('/dashboard/social', 'layout')
  }
  return result
}

export async function respondToFriendRequest(requestId: string, status: 'ACCEPTED' | 'DECLINED', expectedActorId?: string) {
  if (!expectedActorId) return unauthorizedAction
  const userId = await getActionUserId(expectedActorId)
  if (!userId || !(await socialService.isFriendRequestRecipient(requestId, userId)))
    return unauthorizedAction
  const result = await socialService.respondToFriendRequest(requestId, status)
  if (result.success) {
    revalidatePath('/dashboard') // notification badge
    revalidatePath('/dashboard/social', 'layout')
  }
  return result
}

export async function getFriends(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return socialService.getFriends(userId)
}

export async function getPendingRequests(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return socialService.getPendingRequests(userId)
}

export async function getSentRequests(userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return socialService.getSentRequests(userId)
}

export async function cancelFriendRequest(requestId: string, userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  const result = await socialService.cancelFriendRequest(requestId, userId)
  if (result.success) revalidatePath('/dashboard/social', 'layout')
  return result
}
