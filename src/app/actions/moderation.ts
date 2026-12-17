'use server'

import { getActionUserId, unauthorizedAction } from '@/lib/action-auth'
import * as moderation from '@/lib/services/moderation'
import type { ReportStatus } from '@prisma/client'
import { revalidatePath } from 'next/cache'

export async function createReport(input: moderation.ReportInput) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  return moderation.createReport(actorId, input)
}
export async function blockUser(targetId: string) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  const result = await moderation.blockUser(actorId, targetId)
  if (result.success) revalidatePath('/dashboard', 'layout')
  return result
}
export async function unblockUser(targetId: string) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  const result = await moderation.unblockUser(actorId, targetId)
  if (result.success) revalidatePath('/dashboard', 'layout')
  return result
}
export async function getBlockState(targetId: string) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  return moderation.getBlockState(actorId, targetId)
}
export async function getBlockedUsers() {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  return moderation.getBlockedUsers(actorId)
}
export async function getModerationReports(status: ReportStatus = 'OPEN', cursor?: string) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  return moderation.getModerationReports(actorId, status, cursor)
}
export async function updateReportStatus(reportId: string, status: ReportStatus) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  const result = await moderation.updateReportStatus(actorId, reportId, status)
  if (result.success) revalidatePath('/dashboard/moderation')
  return result
}
export async function withdrawReportedListing(reportId: string) {
  const actorId = await getActionUserId()
  if (!actorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const }
  const result = await moderation.withdrawReportedListing(actorId, reportId)
  if (result.success) {
    revalidatePath('/dashboard/moderation')
    revalidatePath('/marketplace', 'layout')
    revalidatePath('/dashboard', 'layout')
  }
  return result
}
