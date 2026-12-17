import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

export type SharedTripChoiceOptions = { cursor?: string | null; limit?: number }
const forbidden = { success: false as const, data: undefined, error: 'This closet is not available.', code: 'FORBIDDEN' as const }
const invalid = { success: false as const, data: undefined, error: 'Invalid shared trip page or cursor.', code: 'BAD_REQUEST' as const }
const stale = { success: false as const, data: undefined, error: 'Shared trips changed. Refresh to continue.', code: 'CONFLICT' as const }
const optionsSchema = z.object({ cursor: z.string().min(1).max(1000).nullable().optional(), limit: z.number().int().min(1).max(50).optional() }).strict()
type Cursor = { v: 1; viewerId: string; ownerId: string; day: string; startDate: string; id: string }

/** The closet picker only needs ongoing trips both parties have accepted. */
export async function getSharedOngoingTripChoices(viewerId: string, ownerId: string, options: SharedTripChoiceOptions = {}) {
  const parsed = optionsSchema.safeParse(options)
  if (!parsed.success) return invalid
  options = parsed.data
  const limit = options.limit ?? 30, day = new Date().toISOString().slice(0, 10)
  let cursor: Cursor | null = null
  try {
    if (!ownerId || !Number.isInteger(limit) || limit < 1 || limit > 50) return invalid
    if (options.cursor) {
      if (options.cursor.length > 1000 || !/^[\w-]+$/.test(options.cursor)) return invalid
      cursor = JSON.parse(Buffer.from(options.cursor, 'base64url').toString('utf8')) as Cursor
      if (cursor.v !== 1 || cursor.viewerId !== viewerId || cursor.ownerId !== ownerId || typeof cursor.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cursor.day)
        || !Number.isFinite(new Date(`${cursor.day}T00:00:00.000Z`).getTime())
        || new Date(`${cursor.day}T00:00:00.000Z`).toISOString().slice(0, 10) !== cursor.day
        || typeof cursor.id !== 'string' || !cursor.id || cursor.id.length > 100
        || typeof cursor.startDate !== 'string' || !Number.isFinite(new Date(cursor.startDate).getTime())
        || new Date(cursor.startDate).toISOString() !== cursor.startDate) return invalid
      if (cursor.day !== day) return stale
    }
  } catch { return invalid }
  try {
    return await prisma.$transaction(async tx => {
      if (await tx.accountDeletionJob.findFirst({ where: { userId: { in: [viewerId, ownerId] } }, select: { id: true } })) return forbidden
      if (viewerId !== ownerId) {
        const relations = await tx.friendship.findMany({ where: { OR: [
          { userId: viewerId, friendId: ownerId }, { userId: ownerId, friendId: viewerId },
        ] }, select: { status: true } })
        if (!relations.some(row => row.status === 'ACCEPTED') || relations.some(row => row.status === 'BLOCKED')) return forbidden
      }
      const eligible = Prisma.sql`
        EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = t.id AND p."userId" = ${viewerId} AND p.status = 'ACCEPTED')
        AND EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = t.id AND p."userId" = ${ownerId} AND p.status = 'ACCEPTED')
        AND coalesce(t."endDate", t."startDate") >= ${new Date(`${day}T00:00:00.000Z`)}
        AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")
        AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED' AND (
          (f."userId" = t."organizerId" AND f."friendId" IN (${viewerId}, ${ownerId}))
          OR (f."friendId" = t."organizerId" AND f."userId" IN (${viewerId}, ${ownerId}))))`
      const [{ total }] = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int AS total FROM "Trip" t WHERE ${eligible}`)
      const after = cursor ? Prisma.sql`(t."startDate" > ${new Date(cursor.startDate)} OR (t."startDate" = ${new Date(cursor.startDate)} AND t.id > ${cursor.id}))` : Prisma.sql`TRUE`
      const rows = await tx.$queryRaw<{ id: string; name: string; location: string | null; startDate: Date; endDate: Date | null }[]>(Prisma.sql`
        SELECT t.id, t.name, t.location, t."startDate", t."endDate" FROM "Trip" t
        WHERE ${eligible} AND ${after} ORDER BY t."startDate" ASC, t.id ASC LIMIT ${limit + 1}`)
      const data = rows.slice(0, limit), last = data.at(-1)
      const next: Cursor | null = rows.length > limit && last ? { v: 1, viewerId, ownerId, day, startDate: last.startDate.toISOString(), id: last.id } : null
      return { success: true as const, data, total, nextCursor: next ? Buffer.from(JSON.stringify(next)).toString('base64url') : null }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
  } catch (error) {
    console.error('Failed to fetch shared trip choices:', error)
    return { success: false as const, data: undefined, error: 'Could not load shared trips.', code: 'UNAVAILABLE' as const }
  }
}
