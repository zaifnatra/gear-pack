import { prisma } from '@/lib/prisma'
import { ReportTargetType, ReportStatus, type Prisma } from '@prisma/client'
import { checkRateLimit } from '@/lib/rate-limit'
import { visibleTripsWhere } from './tripAccess'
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

type ModerationDb = Prisma.TransactionClient

async function lockAccounts(tx: ModerationDb, ids: string[]) {
  for (const id of [...new Set(ids)].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${id}`}, 0))`
}
async function accountActive(tx: ModerationDb, userId: string) {
  return !(await tx.accountDeletionJob.findUnique({ where: { userId }, select: { id: true } })) &&
    !!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))
}
async function moderatorActive(tx: ModerationDb, userId: string) {
  const configured = (process.env.GEARPACK_MODERATOR_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean)
  return configured.includes(userId) && await accountActive(tx, userId)
}

/** Moderator access is server-configured and denied once deletion intent exists. */
export async function isModerator(userId: string) {
  try { return await moderatorActive(prisma, userId) }
  catch { return false }
}

async function canReportTarget(tx: ModerationDb, reporterId: string, input: ReportInput) {
  switch (input.targetType) {
    case 'USER':
      return input.targetId !== reporterId && !!(await tx.user.findUnique({ where: { id: input.targetId }, select: { id: true } }))
    case 'MESSAGE': {
      // Read mutable message and conversation access together at the report's
      // serialization point, without reversing the inbox/account lock order.
      const message = await tx.message.findFirst({ where: {
        id: input.targetId, deletedAt: null, senderId: { not: reporterId },
        conversation: {
          participants: { some: { userId: reporterId } },
          AND: [
            { OR: [{ tripId: null }, { trip: { participants: { some: { userId: reporterId, status: 'ACCEPTED' } } } }] },
            { OR: [{ isGroup: true }, { participants: { none: { user: {
              OR: [
                { sentRequests: { some: { friendId: reporterId, status: 'BLOCKED' } } },
                { receivedRequests: { some: { userId: reporterId, status: 'BLOCKED' } } },
              ],
            } } } }] },
          ],
        },
      }, select: { id: true } })
      return !!message
    }
    case 'TRIP': return (await tx.trip.count({ where: { id: input.targetId, AND: [visibleTripsWhere(reporterId)] } })) > 0
    case 'GEAR_ITEM':
      return !!(await tx.gearItem.findFirst({ where: { id: input.targetId, OR: [
        { userId: reporterId },
        { user: {
          AND: [
            { OR: [
              { sentRequests: { some: { friendId: reporterId, status: 'ACCEPTED' } } },
              { receivedRequests: { some: { userId: reporterId, status: 'ACCEPTED' } } },
            ] },
            { sentRequests: { none: { friendId: reporterId, status: 'BLOCKED' } } },
            { receivedRequests: { none: { userId: reporterId, status: 'BLOCKED' } } },
          ],
        } },
      ] }, select: { id: true } }))
    case 'MARKETPLACE_LISTING':
      return !!(await tx.marketplaceListing.findFirst({ where: { id: input.targetId, OR: [{ sellerId: reporterId }, { status: { not: 'WITHDRAWN' } }] }, select: { id: true } }))
  }
}

export async function createReport(reporterId: string, input: ReportInput): Promise<{success:boolean;code?:"UNAVAILABLE"|"FORBIDDEN"|"RATE_LIMITED";error?:string;data?:{id:string}}> {
  const parsed = ReportInputSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Choose an accessible item and describe the issue in 500 characters or fewer.' }
  try {
    return await prisma.$transaction(async tx => {
      await lockAccounts(tx, [reporterId])
      if (!(await accountActive(tx, reporterId))) return { success: false, error: 'This account is unavailable.', code: 'FORBIDDEN' as const }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`report:${reporterId}:${parsed.data.targetType}:${parsed.data.targetId}`}, 0))`
      if (!(await canReportTarget(tx, reporterId, parsed.data))) return { success: false, error: 'This content is unavailable or cannot be reported from your account.', code: 'FORBIDDEN' as const }
      const existing = await tx.report.findFirst({ where: { reporterId, targetType: parsed.data.targetType, targetId: parsed.data.targetId, status: 'OPEN' }, select: { id: true } })
      if (existing) return { success: true, data: existing }
      const { allowed } = await checkRateLimit(`report:${reporterId}`, 10, 24 * 60 * 60 * 1000, tx)
      if (!allowed) return { success: false, error: 'You have submitted too many reports recently. Please try again later.', code: 'RATE_LIMITED' as const }
      const report = await tx.report.create({ data: { reporterId, ...parsed.data }, select: { id: true } })
      return { success: true, data: report }
    })
  } catch (error) {
    console.error('Failed to create report:', error)
    return { success: false, error: 'Failed to submit report', code: 'UNAVAILABLE' as const }
  }
}

async function reportedPreview(tx: ModerationDb, targetType: ReportTargetType, targetId: string): Promise<{ preview: string | null; targetUrl: string | null; canWithdrawListing?: boolean }> {
  switch (targetType) {
    case 'USER': {
      const row = await tx.user.findUnique({ where: { id: targetId }, select: { username: true, fullName: true } })
      return { preview: row ? `${row.fullName || row.username} (@${row.username})` : null, targetUrl: row ? `/dashboard/social/${targetId}/closet` : null }
    }
    case 'MESSAGE': {
      const row = await tx.message.findUnique({ where: { id: targetId }, select: { content: true, deletedAt: true } })
      return { preview: row ? row.deletedAt ? 'Message removed' : row.content.slice(0, 500) : null, targetUrl: null }
    }
    case 'TRIP': {
      const row = await tx.trip.findUnique({ where: { id: targetId }, select: { name: true } })
      return { preview: row?.name ?? null, targetUrl: row ? `/dashboard/trips/${targetId}` : null }
    }
    case 'GEAR_ITEM': {
      const row = await tx.gearItem.findUnique({ where: { id: targetId }, select: { name: true } })
      return { preview: row?.name ?? null, targetUrl: null }
    }
    case 'MARKETPLACE_LISTING': {
      const row = await tx.marketplaceListing.findUnique({ where: { id: targetId }, select: { title: true, status: true } })
      return { preview: row?.title ?? null, targetUrl: row && row.status !== 'WITHDRAWN' ? `/marketplace/${targetId}` : null, canWithdrawListing: !!row && (row.status === 'ACTIVE' || row.status === 'RESERVED') }
    }
  }
}

const moderationCursorSchema = z.object({
  v: z.literal(1), actor: z.string().min(1), status: ReportStatusSchema,
  id: z.string().uuid(), createdAt: z.iso.datetime(),
}).strict()

export type ModerationReport = Prisma.ReportGetPayload<{include:{reporter:{select:typeof publicIdentity}}}> & {preview:string|null;targetUrl:string|null;canWithdrawListing?:boolean}
export async function getModerationReports(actorId: string, status: ReportStatus = 'OPEN', cursor?: string): Promise<{success:boolean;authorized:boolean;code?:"UNAVAILABLE"|"FORBIDDEN"|"BAD_REQUEST"|"CONFLICT";error?:string;data?:ModerationReport[];nextCursor?:string|null;operationalCounts?:{failedAccountDeletions:number;pendingAccountDeletions:number}}> {
  try {
    return await prisma.$transaction(async tx => {
      await lockAccounts(tx, [actorId])
      if (!(await moderatorActive(tx, actorId))) return { success: false, authorized: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
      if (!ReportStatusSchema.safeParse(status).success || (cursor !== undefined && !z.string().min(1).max(500).safeParse(cursor).success))
        return { success: false, authorized: true, error: 'Choose a valid queue filter or cursor.', code: 'BAD_REQUEST' as const }
      let after: { id: string; createdAt: Date } | undefined
      if (cursor) {
        if (z.string().uuid().safeParse(cursor).success) {
          // Existing native clients used report IDs. Preserve their anchor date,
          // including when the report has since moved to another queue.
          const anchor = await tx.report.findUnique({ where: { id: cursor }, select: { id: true, createdAt: true } })
          if (!anchor) return { success: false, authorized: true, error: 'The review queue changed. Refresh to continue.', code: 'CONFLICT' as const }
          after = anchor
        } else {
          try {
            if (!/^[\w-]+$/.test(cursor)) throw new Error('Invalid cursor')
            const parsed = moderationCursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
            if (parsed.actor !== actorId || parsed.status !== status || new Date(parsed.createdAt).toISOString() !== parsed.createdAt) throw new Error('Invalid cursor')
            after = { id: parsed.id, createdAt: new Date(parsed.createdAt) }
          } catch { return { success: false, authorized: true, error: 'Choose a valid review cursor.', code: 'BAD_REQUEST' as const } }
        }
      }
      const reports = await tx.report.findMany({ where: { status, ...(after ? { OR: [
        { createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } },
      ] } : {}) }, include: { reporter: { select: publicIdentity } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26 })
      const data = await Promise.all(reports.slice(0, 25).map(async report => ({ ...report, ...await reportedPreview(tx, report.targetType, report.targetId) })))
      const jobs = await tx.accountDeletionJob.groupBy({ by: ['status'], where: { status: { in: ['FAILED', 'PENDING', 'RUNNING'] } }, _count: { _all: true } })
      const operationalCounts = { failedAccountDeletions: jobs.find(job => job.status === 'FAILED')?._count._all ?? 0,
        pendingAccountDeletions: jobs.filter(job => job.status !== 'FAILED').reduce((sum, job) => sum + job._count._all, 0) }
      return { success: true, authorized: true, data, nextCursor: reports.length > 25 ? Buffer.from(JSON.stringify({ v: 1, actor: actorId, status, id: data.at(-1)!.id, createdAt: data.at(-1)!.createdAt.toISOString() })).toString('base64url') : null, operationalCounts }
    })
  } catch (error) {
    console.error('Failed to load reports:', error)
    return { success: false, authorized: true, error: 'Could not load the review queue.', code: 'UNAVAILABLE' as const }
  }
}

export async function updateReportStatus(actorId: string, reportId: string, status: ReportStatus) {
  try {
    return await prisma.$transaction(async tx => {
      await lockAccounts(tx, [actorId])
      if (!(await moderatorActive(tx, actorId))) return { success: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
      if (!z.string().min(1).max(100).safeParse(reportId).success || !ReportStatusSchema.safeParse(status).success)
        return { success: false, error: 'Choose a valid review status.' }
      const report = await tx.report.findUnique({ where: { id: reportId }, select: { id: true } })
      if (!report) return { success: false, error: 'Report not found.' }
      await tx.report.update({ where: { id: reportId }, data: { status } })
      return { success: true }
    })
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
      const reference = await tx.marketplaceListing.findUnique({ where: { id: report.targetId }, select: { gearId: true, sellerId: true, reservedById: true } })
      const accountIds = [actorId, ...(reference ? [reference.sellerId, ...(reference.reservedById ? [reference.reservedById] : [])] : [])]
      await lockAccounts(tx, accountIds)
      if (!(await moderatorActive(tx, actorId))) return { success: false, error: 'Moderator access required.', code: 'FORBIDDEN' as const }
      if (reference?.gearId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${reference.gearId}`}, 0))`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:${report.targetId}`}, 0))`
      const listing = await tx.marketplaceListing.findUnique({ where: { id: report.targetId } })
      if (!listing) return { success: false, error: 'Listing not found.' }
      if (listing.sellerId !== reference?.sellerId || listing.reservedById !== reference?.reservedById || listing.gearId !== reference?.gearId)
        return { success: false, error: 'The listing changed. Refresh and try again.' }
      if (listing.status === 'SOLD') return { success: false, error: 'A completed sale cannot be withdrawn.' }
      if (listing.status !== 'WITHDRAWN') {
        await tx.marketplaceListing.update({ where: { id: listing.id }, data: { status: 'WITHDRAWN', reservedById: null, reservedUntil: null } })
        const recipients = [{ userId: listing.sellerId, message: `Your ${listing.title} listing was removed following review.` },
          ...(listing.reservedById ? [{ userId: listing.reservedById, message: `Your reservation for ${listing.title} was cancelled following listing review.` }] : [])]
        const activeRecipients = []
        for (const recipient of recipients) if (await accountActive(tx, recipient.userId)) activeRecipients.push(recipient)
        if (activeRecipients.length) await tx.notification.createMany({ data: activeRecipients.map(recipient => ({ ...recipient, type: 'SYSTEM', sourceId: listing.id, link: '/marketplace' })) })
      }
      await tx.report.update({ where: { id: reportId }, data: { status: 'REVIEWED' } })
      return { success: true }
    })
  } catch (error) {
    console.error('Failed to withdraw reported listing:', error)
    return { success: false, error: 'Could not remove this listing. Try again.', code: 'UNAVAILABLE' as const }
  }
}

const inactiveCaller = { success: false as const, data: undefined, error: 'This account is unavailable.', code: 'FORBIDDEN' as const }

export async function getBlockState(userId: string, targetId: string) {
  try {
    return await prisma.$transaction(async tx => {
      if (!(await accountActive(tx, userId))) return inactiveCaller
      const edges = await tx.friendship.findMany({ where: { status: 'BLOCKED', OR: [{ userId, friendId: targetId }, { userId: targetId, friendId: userId }] }, select: { userId: true } })
      return { success: true as const, data: { blockedByYou: edges.some(edge => edge.userId === userId), blockedByOther: edges.some(edge => edge.userId === targetId) } }
    }, { isolationLevel: 'RepeatableRead' })
  } catch { return { success: false, data: undefined, error: 'Could not load blocking status.' } }
}

export async function getBlockedUsers(userId: string) {
  try {
    return await prisma.$transaction(async tx => {
      if (!(await accountActive(tx, userId))) return inactiveCaller
      const edges = await tx.friendship.findMany({ where: { userId, status: 'BLOCKED' }, include: { friend: { select: publicIdentity } }, orderBy: { createdAt: 'desc' }, take: 100 })
      return { success: true as const, data: edges.map(edge => edge.friend) }
    }, { isolationLevel: 'RepeatableRead' })
  } catch { return { success: false, data: undefined, error: 'Could not load blocked users.' } }
}

export async function blockUser(blockerId: string, targetId: string) {
  try {
    // Account locks precede the friendship pair, matching lifecycle writers.
    return await prisma.$transaction(async tx => {
      await lockAccounts(tx, [blockerId, targetId])
      if (!(await accountActive(tx, blockerId))) return inactiveCaller
      if (blockerId === targetId) return { success: false as const, error: 'You cannot block yourself' }
      if (!(await tx.user.findUnique({ where: { id: targetId }, select: { id: true } })))
        return { success: false, error: 'User not found' }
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
      return { success: true as const }
    })
  } catch (error) {
    console.error('Failed to block user:', error)
    return { success: false, error: 'Failed to block user', code: 'UNAVAILABLE' as const }
  }
}

export async function unblockUser(blockerId: string, targetId: string) {
  try {
    return await prisma.$transaction(async tx => {
      await lockAccounts(tx, [blockerId, targetId])
      if (!(await accountActive(tx, blockerId))) return inactiveCaller
      await lockFriendshipPair(tx, blockerId, targetId)
      await tx.friendship.deleteMany({
      where: {
        userId: blockerId,
        friendId: targetId,
        status: 'BLOCKED',
      },
      })
      return { success: true as const }
    })
  } catch (error) {
    console.error('Failed to unblock user:', error)
    return { success: false, error: 'Failed to unblock user', code: 'UNAVAILABLE' as const }
  }
}
