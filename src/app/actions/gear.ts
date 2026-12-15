'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'

import { areFriends } from '@/lib/services/social'
import * as gearService from '@/lib/services/gear'
import type { GearItemInput } from '@/lib/services/gear'

export async function getGearItems(userId: string) {
  const callerId = await getActionUserId()
  if (!callerId || !(await areFriends(callerId, userId))) return unauthorizedAction
  return gearService.getGearItems(userId, callerId === userId)
}

export async function createGearItem(userId: string, data: GearItemInput) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return gearService.createGearItem(userId, data)
}

export async function updateGearItem(gearId: string, userId: string, data: GearItemInput) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return gearService.updateGearItem(gearId, userId, data)
}

export async function deleteGearItem(gearId: string, userId: string) {
  if (!(await getActionUserId(userId))) return unauthorizedAction
  return gearService.deleteGearItem(gearId, userId)
}
