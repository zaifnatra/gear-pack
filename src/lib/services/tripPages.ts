import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

export type TripPageOptions = {
  filter?: 'all' | 'upcoming' | 'past'
  query?: string
  cursor?: string | null
  limit?: number
}
export type TripInvitePageOptions = Pick<TripPageOptions, 'cursor' | 'limit'>

const cardSelect = {
  id: true, name: true, location: true, latitude: true, longitude: true,
  startDate: true, endDate: true, type: true, difficulty: true,
  distance: true, elevationGain: true, organizerId: true, imageUrl: true,
} satisfies Prisma.TripSelect
const denied = { success: false as const, data: undefined, error: 'This account is being removed.', code: 'FORBIDDEN' as const }
const invalid = { success: false as const, data: undefined, error: 'Invalid trip page options or cursor.', code: 'BAD_REQUEST' as const }
const stale = { success: false as const, data: undefined, error: 'Trips changed. Refresh to continue.', code: 'CONFLICT' as const }
const pageSchema = z.object({ filter: z.enum(['all', 'upcoming', 'past']).optional(), query: z.string().max(120).optional(), cursor: z.string().min(1).max(1000).nullable().optional(), limit: z.number().int().min(1).max(50).optional() }).strict()
const inviteSchema = pageSchema.pick({ cursor: true, limit: true })
type Cursor = { v: 1; actor: string; scope: string; query: string; day: string; date: string; id: string; past: boolean }
function decode(value: string | null | undefined, binding: Pick<Cursor, 'actor' | 'scope' | 'query' | 'day'>): Cursor | null {
  if (!value) return null
  if (value.length > 1000 || !/^[\w-]+$/.test(value)) throw new Error('Invalid cursor')
  const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Cursor
  if (parsed.v !== 1 || Object.entries(binding).some(([key, item]) => key !== 'day' && parsed[key as keyof Cursor] !== item)
    || typeof parsed.day !== 'string' || (binding.scope === 'invites' ? parsed.day !== '' : (!/^\d{4}-\d{2}-\d{2}$/.test(parsed.day) || !Number.isFinite(new Date(`${parsed.day}T00:00:00.000Z`).getTime()) || new Date(`${parsed.day}T00:00:00.000Z`).toISOString().slice(0, 10) !== parsed.day))
    || typeof parsed.id !== 'string' || !parsed.id || parsed.id.length > 100
    || typeof parsed.past !== 'boolean' || typeof parsed.date !== 'string'
    || !Number.isFinite(new Date(parsed.date).getTime()) || new Date(parsed.date).toISOString() !== parsed.date) throw new Error('Invalid cursor')
  return parsed
}
function encode(cursor: Cursor) { return Buffer.from(JSON.stringify(cursor)).toString('base64url') }
function pageLimit(limit: number | undefined) {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50)) throw new Error('Invalid limit')
  return limit ?? 30
}

/** Bounded card feed. Search, membership and organizer deletion are applied before LIMIT. */
export async function getTripPage(userId: string, options: TripPageOptions = {}) {
  const parsed = pageSchema.safeParse(options)
  if (!parsed.success) return invalid
  options = parsed.data
  let limit: number, cursor: Cursor | null
  const filter = options.filter ?? 'all', query = (options.query ?? '').trim().toLowerCase()
  const day = new Date().toISOString().slice(0, 10)
  const binding = { actor: userId, scope: filter, query, day }
  try {
    if (!['all', 'upcoming', 'past'].includes(filter) || query.length > 120) return invalid
    limit = pageLimit(options.limit); cursor = decode(options.cursor, binding)
    if (cursor && filter !== 'all' && cursor.past !== (filter === 'past')) return invalid
    if (cursor && cursor.day !== day) return stale
  } catch { return invalid }
  try {
    return await prisma.$transaction(async tx => {
      if (await tx.accountDeletionJob.findUnique({ where: { userId }, select: { id: true } })) return denied
      // POSITION treats user input literally, including SQL wildcard characters.
      const eligible = Prisma.sql`
        EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = t.id AND p."userId" = ${userId} AND p.status = 'ACCEPTED')
        AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")
        AND (${query} = '' OR position(${query} in lower(t.name)) > 0
          OR position(${query} in lower(coalesce(t.location, ''))) > 0
          OR position(${query} in lower(replace(t.type::text, '_', ' '))) > 0)`
      const past = Prisma.sql`coalesce(t."endDate", t."startDate") < ${new Date(`${day}T00:00:00.000Z`)}`
      const [counts] = await tx.$queryRaw<{ all: number; upcoming: number; past: number }[]>(Prisma.sql`
        SELECT count(*)::int AS all, count(*) FILTER (WHERE NOT (${past}))::int AS upcoming,
          count(*) FILTER (WHERE ${past})::int AS past FROM "Trip" t WHERE ${eligible}`)
      const timeFilter = filter === 'all' ? Prisma.sql`TRUE` : filter === 'past' ? past : Prisma.sql`NOT (${past})`
      const after = !cursor ? Prisma.sql`TRUE` : Prisma.sql`
        (CASE WHEN ${past} THEN 1 ELSE 0 END > ${cursor.past ? 1 : 0}
        OR ((${past}) = ${cursor.past} AND (
          t."startDate" ${cursor.past ? Prisma.sql`<` : Prisma.sql`>`} ${new Date(cursor.date)}
          OR (t."startDate" = ${new Date(cursor.date)} AND t.id ${cursor.past ? Prisma.sql`<` : Prisma.sql`>`} ${cursor.id}))))`
      const rows = await tx.$queryRaw<{ id: string; startDate: Date; past: boolean }[]>(Prisma.sql`
        SELECT t.id, t."startDate", (${past}) AS past FROM "Trip" t
        WHERE ${eligible} AND ${timeFilter} AND ${after}
        ORDER BY (${past}) ASC, CASE WHEN NOT (${past}) THEN t."startDate" END ASC,
          CASE WHEN ${past} THEN t."startDate" END DESC,
          CASE WHEN NOT (${past}) THEN t.id END ASC, CASE WHEN ${past} THEN t.id END DESC
        LIMIT ${limit + 1}`)
      const page = rows.slice(0, limit), ids = page.map(row => row.id)
      const cards = await tx.trip.findMany({ where: { id: { in: ids } }, select: { ...cardSelect, _count: { select: { gearList: true } } } })
      const roster = ids.length ? await tx.$queryRaw<{ tripId: string; total: number }[]>(Prisma.sql`
        SELECT p."tripId", count(*)::int AS total FROM "Participant" p
        WHERE p."tripId" IN (${Prisma.join(ids)}) AND p.status = 'ACCEPTED'
          AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = p."userId")
        GROUP BY p."tripId"`) : []
      const byId = new Map(cards.map(card => [card.id, card])), totals = new Map(roster.map(row => [row.tripId, row.total]))
      const last = page.at(-1)
      return { success: true as const, data: page.map(row => {
        const card = byId.get(row.id)!
        return { ...card, participants: [], _count: { ...card._count, participants: totals.get(row.id) ?? 0 } }
      }), counts, nextCursor: rows.length > limit && last ? encode({ v: 1, ...binding, date: last.startDate.toISOString(), id: last.id, past: last.past }) : null }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
  } catch (error) {
    console.error('Failed to fetch trip page:', error)
    return { success: false as const, data: undefined, error: 'Failed to fetch trip page', code: 'UNAVAILABLE' as const }
  }
}

/** Invitation queue uses joinedAt/id ordering; deleting organizers are excluded before paging. */
export async function getTripInvitePage(userId: string, options: TripInvitePageOptions = {}) {
  const parsed = inviteSchema.safeParse(options)
  if (!parsed.success) return invalid
  options = parsed.data
  let limit: number, cursor: Cursor | null
  const binding = { actor: userId, scope: 'invites', query: '', day: '' }
  try { limit = pageLimit(options.limit); cursor = decode(options.cursor, binding) } catch { return invalid }
  try {
    return await prisma.$transaction(async tx => {
      if (await tx.accountDeletionJob.findUnique({ where: { userId }, select: { id: true } })) return denied
      const eligible = Prisma.sql`p."userId" = ${userId} AND p.status = 'INVITED'
        AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")`
      const [{ total }] = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`
        SELECT count(*)::int AS total FROM "Participant" p JOIN "Trip" t ON t.id = p."tripId" WHERE ${eligible}`)
      const after = cursor ? Prisma.sql`(p."joinedAt" < ${new Date(cursor.date)} OR (p."joinedAt" = ${new Date(cursor.date)} AND p.id < ${cursor.id}))` : Prisma.sql`TRUE`
      const rows = await tx.$queryRaw<{ id: string; tripId: string; joinedAt: Date }[]>(Prisma.sql`
        SELECT p.id, p."tripId", p."joinedAt" FROM "Participant" p JOIN "Trip" t ON t.id = p."tripId"
        WHERE ${eligible} AND ${after} ORDER BY p."joinedAt" DESC, p.id DESC LIMIT ${limit + 1}`)
      const page = rows.slice(0, limit)
      const trips = await tx.trip.findMany({ where: { id: { in: page.map(row => row.tripId) } }, select: {
        ...cardSelect, organizer: { select: { fullName: true, username: true, avatarUrl: true } },
      } })
      const byId = new Map(trips.map(trip => [trip.id, trip])), last = page.at(-1)
      return { success: true as const, data: page.map(row => byId.get(row.tripId)!), total,
        nextCursor: rows.length > limit && last ? encode({ v: 1, ...binding, date: last.joinedAt.toISOString(), id: last.id, past: false }) : null }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
  } catch (error) {
    console.error('Failed to fetch trip invitation page:', error)
    return { success: false as const, data: undefined, error: 'Failed to fetch trip invitation page', code: 'UNAVAILABLE' as const }
  }
}
