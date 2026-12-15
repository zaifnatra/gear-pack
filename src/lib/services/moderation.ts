import { prisma } from '@/lib/prisma'
import { ReportTargetType, ReportStatus, type Prisma } from '@prisma/client'
import { checkRateLimit } from '@/lib/rate-limit'
import { canAccessMessage } from './messages'
import { canViewTrip } from './tripAccess'
import { areFriends } from './social'
import { z } from 'zod'
import { lockFriendshipPair } from './friendship-lock'

export const ReportInputSchema = z.object({
  targetType: z.enum(ReportTargetType),
  targetId: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
}).strict()
export type ReportInput = z.infer<typeof ReportInputSchema>
export const ReportStatusSchema = z.enum(ReportStatus)
const publicIdentity = { id: true, username: true, fullName: true, avatarUrl: true } as const

/** Moderator access is server-configured and denied when no immutable IDs are listed. */
export async function isModerator(userId: string) {
  const configured = (process.env.GEARPACK_MODERATOR_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean)
  if (!configured.includes(userId)) return false
  try { return !!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })) }
  catch { return false }
}

async function canReportTarget(reporterId: string, input: ReportInput) {
  switch (input.targetType) {
    case 'USER':
      return input.targetId !== reporterId && !!(await prisma.user.findUnique({ where: { id: input.targetId }, select: { id: true } }))
    case 'MESSAGE': {
      const message = await prisma.message.findUnique({ where: { id: input.targetId }, select: { deletedAt: true, senderId: true } })
      return !!message && !message.deletedAt && message.senderId !== reporterId && await canAccessMessage(input.targetId, reporterId)
    }
    case 'TRIP': return await canViewTrip(input.targetId, reporterId)
    case 'GEAR_ITEM': {
      const gear = await prisma.gearItem.findUnique({ where: { id: input.targetId }, select: { userId: true } })
      return !!gear && await areFriends(reporterId, gear.userId)
    }
    case 'MARKETPLACE_LISTING': {
      const listing = await prisma.marketplaceListing.findUnique({ where: { id: input.targetId }, select: { sellerId: true, status: true } })
      return !!listing && (listing.sellerId === reporterId || listing.status !== 'WITHDRAWN')
    }
  }
}

export async function createReport(reporterId: string, input: ReportInput): Promise<{success:boolean;code?:"UNAVAILABLE"|"FORBIDDEN";error?:string;data?:{id:string}}> {
  const parsed = ReportInputSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Choose an accessible item and describe the issue in 500 characters or fewer.' }
  try {
    const { allowed } = await checkRateLimit(`report:${reporterId}`, 10, 24 * 60 * 60 * 1000)
    if (!allowed) return { success: false, error: 'You have submitted too many reports recently. Please try again later.' }
    if (!(await canReportTarget(reporterId, parsed.data))) return { success: false, error: 'This content is unavailable or cannot be reported from your account.' }
    return await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`report:${reporterId}:${parsed.data.targetType}:${parsed.data.targetId}`}, 0))`
      const existing = await tx.report.findFirst({ where: { reporterId, targetType: parsed.data.targetType, targetId: parsed.data.targetId, status: 'OPEN' }, select: { id: true } })
      if (existing) return { success: true, data: existing }
      const report = await tx.report.create({ data: { reporterId, ...parsed.data }, select: { id: true } })
      return { success: true, data: report }
    })
  } catch (error) {
    console.error('Failed to create report:', error)
    return { success: false, error: 'Failed to submit report', code: 'UNAVAILABLE' as const }
  }
}

async function reportedPreview(targetType: ReportTargetType, targetId: string): Promise<{ preview: string | null; targetUrl: string | null; canWithdrawListing?: boolean }> {
  switch (targetType) {
    case 'USER': {
      const row = await prisma.user.findUnique({ where: { id: targetId }, select: { username: true, fullName: true } })
      return { preview: row ? `${row.fullName || row.username} (@${row.username})` : null, targetUrl: row ? `/dashboard/social/${targetId}/closet` : null }
    }
    case 'MESSAGE': {
      const row = await prisma.message.findUnique({ where: { id: targetId }, select: { content: true, deletedAt: true } })
      return { preview: row ? row.deletedAt ? 'Message removed' : row.content.slice(0, 500) : null, targetUrl: null }
    }
    case 'TRIP': {
      const row = await prisma.trip.findUnique({ where: { id: targetId }, select: { name: true } })
      return { preview: row?.name ?? null, targetUrl: row ? `/dashboard/trips/${targetId}` : null }
    }
    case 'GEAR_ITEM': {
      const row = await prisma.gearItem.findUnique({ where: { id: targetId }, select: { name: true } })
      return { preview: row?.name ?? null, targetUrl: null }
    }
    case 'MARKETPLACE_LISTING': {
      const row = await prisma.marketplaceListing.findUnique({ where: { id: targetId }, select: { title: true, status: true } })
      return { preview: row?.title ?? null, targetUrl: row && row.status !== 'WITHDRAWN' ? `/marketplace/${targetId}` : null, canWithdrawListing: !!row && (row.status === 'ACTIVE' || row.status === 'RESERVED') }
    }
  }
}

export type ModerationReport = Prisma.ReportGetPayload<{include:{reporter:{select:typeof publicIdentity}}}> & {preview:string|null;targetUrl:string|null;canWithdrawListing?:boolean}
export async function getModerationReports(actorId: string, status: ReportStatus = 'OPEN', cursor?: string): Promise<{success:boolean;authorized:boolean;code?:"UNAVAILABLE"|"FORBIDDEN";error?:string;data?:ModerationReport[];nextCursor?:string|null;operationalCounts?:{failedAccountDeletions:number;pendingAccountDeletions:number}}> {
  try {
    if (!(await isModerator(actorId))) return { success: false, authorized: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
    if (!ReportStatusSchema.safeParse(status).success || (cursor !== undefined && !z.string().min(1).max(100).safeParse(cursor).success))
      return { success: false, authorized: true, error: 'Choose a valid queue filter.' }
    const reports = await prisma.report.findMany({ where: { status }, include: { reporter: { select: publicIdentity } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) })
    const data = await Promise.all(reports.slice(0, 25).map(async report => ({ ...report, ...await reportedPreview(report.targetType, report.targetId) })))
    const jobs = await prisma.accountDeletionJob.groupBy({ by: ['status'], where: { status: { in: ['FAILED', 'PENDING', 'RUNNING'] } }, _count: { _all: true } })
    const operationalCounts = { failedAccountDeletions: jobs.find(job => job.status === 'FAILED')?._count._all ?? 0,
      pendingAccountDeletions: jobs.filter(job => job.status !== 'FAILED').reduce((sum, job) => sum + job._count._all, 0) }
    return { success: true, authorized: true, data, nextCursor: reports.length > 25 ? data.at(-1)?.id ?? null : null, operationalCounts }
  } catch (error) {
    console.error('Failed to load reports:', error)
    return { success: false, authorized: true, error: 'Could not load the review queue.', code: 'UNAVAILABLE' as const }
  }
}

export async function updateReportStatus(actorId: string, reportId: string, status: ReportStatus) {
  try {
    if (!(await isModerator(actorId))) return { success: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
    if (!z.string().min(1).max(100).safeParse(reportId).success || !ReportStatusSchema.safeParse(status).success)
      return { success: false, error: 'Choose a valid review status.' }
    const report = await prisma.report.findUnique({ where: { id: reportId }, select: { id: true } })
    if (!report) return { success: false, error: 'Report not found.' }
    await prisma.report.update({ where: { id: reportId }, data: { status } })
    return { success: true }
  } catch (error) {
    console.error('Failed to update report:', error)
    return { success: false, error: 'Could not save the review decision.', code: 'UNAVAILABLE' as const }
  }
}

export async function withdrawReportedListing(actorId: string, reportId: string) {
  try {
    if (!(await isModerator(actorId))) return { success: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
    if (!z.string().min(1).max(100).safeParse(reportId).success) return { success: false, error: 'Choose a valid report.' }
    return await prisma.$transaction(async tx => {
      const report = await tx.report.findUnique({ where: { id: reportId }, select: { targetId: true, targetType: true } })
      if (!report || report.targetType !== 'MARKETPLACE_LISTING') return { success: false, error: 'Choose a marketplace listing report.' }
      const reference = await tx.marketplaceListing.findUnique({ where: { id: report.targetId }, select: { gearId: true } })
      if (reference?.gearId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${reference.gearId}`}, 0))`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:${report.targetId}`}, 0))`
      const listing = await tx.marketplaceListing.findUnique({ where: { id: report.targetId } })
      if (!listing) return { success: false, error: 'Listing not found.' }
      if (listing.status === 'SOLD') return { success: false, error: 'A completed sale cannot be withdrawn.' }
      if (listing.status !== 'WITHDRAWN') {
        await tx.marketplaceListing.update({ where: { id: listing.id }, data: { status: 'WITHDRAWN', reservedById: null, reservedUntil: null } })
        const recipients = [{ userId: listing.sellerId, message: `Your ${listing.title} listing was removed following review.` },
          ...(listing.reservedById ? [{ userId: listing.reservedById, message: `Your reservation for ${listing.title} was cancelled following listing review.` }] : [])]
        await tx.notification.createMany({ data: recipients.map(recipient => ({ ...recipient, type: 'SYSTEM', sourceId: listing.id, link: '/marketplace' })) })
      }
      await tx.report.update({ where: { id: reportId }, data: { status: 'REVIEWED' } })
      return { success: true }
    })
  } catch (error) {
    console.error('Failed to withdraw reported listing:', error)
    return { success: false, error: 'Could not remove this listing. Try again.', code: 'UNAVAILABLE' as const }
  }
}

export async function getBlockState(userId: string, targetId: string) {
  try {
    const edges = await prisma.friendship.findMany({ where: { status: 'BLOCKED', OR: [{ userId, friendId: targetId }, { userId: targetId, friendId: userId }] }, select: { userId: true } })
    return { success: true, data: { blockedByYou: edges.some(edge => edge.userId === userId), blockedByOther: edges.some(edge => edge.userId === targetId) } }
  } catch { return { success: false, data: undefined, error: 'Could not load blocking status.' } }
}

export async function getBlockedUsers(userId: string) {
  try {
    const edges = await prisma.friendship.findMany({ where: { userId, status: 'BLOCKED' }, include: { friend: { select: publicIdentity } }, orderBy: { createdAt: 'desc' }, take: 100 })
    return { success: true, data: edges.map(edge => edge.friend) }
  } catch { return { success: false, data: undefined, error: 'Could not load blocked users.' } }
}

export async function blockUser(blockerId: string, targetId: string) {
  try {
    if (blockerId === targetId) {
      return { success: false, error: 'You cannot block yourself' }
    }

    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    })

    if (!target) {
      return { success: false, error: 'User not found' }
    }

    // Replace any existing relationship (friendship, pending request)
    // with a single BLOCKED edge owned by the blocker
    await prisma.$transaction(async tx => {
      await lockFriendshipPair(tx, blockerId, targetId)
      const previous = await tx.friendship.findMany({ where: { OR: [
        { userId: blockerId, friendId: targetId }, { userId: targetId, friendId: blockerId },
      ] }, select: { id: true } })
      await tx.friendship.deleteMany({
        where: {
          OR: [
            { userId: blockerId, friendId: targetId, status: { not: 'BLOCKED' } },
            { userId: targetId, friendId: blockerId, status: { not: 'BLOCKED' } },
          ],
        },
      })
      await tx.friendship.upsert({
        where: { userId_friendId: { userId: blockerId, friendId: targetId } },
        update: { status: 'BLOCKED' },
        create: {
          userId: blockerId,
          friendId: targetId,
          status: 'BLOCKED',
        },
      })
      if (previous.length) await tx.notification.updateMany({
        where: { type: 'FRIEND_REQUEST', sourceId: { in: previous.map(edge => edge.id) }, userId: { in: [blockerId, targetId] }, isRead: false },
        data: { isRead: true },
      })
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to block user:', error)
    return { success: false, error: 'Failed to block user', code: 'UNAVAILABLE' as const }
  }
}

export async function unblockUser(blockerId: string, targetId: string) {
  try {
    await prisma.$transaction(async tx => {
      await lockFriendshipPair(tx, blockerId, targetId)
      await tx.friendship.deleteMany({
      where: {
        userId: blockerId,
        friendId: targetId,
        status: 'BLOCKED',
      },
      })
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to unblock user:', error)
    return { success: false, error: 'Failed to unblock user', code: 'UNAVAILABLE' as const }
  }
}
