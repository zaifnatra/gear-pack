import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { Client } from 'pg'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { getTripPage, getTripInvitePage } from '@/lib/services/tripPages'
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn(async () => session.userId ? { user: { id: session.userId } } : null) }))
import { GET } from '@/app/api/v1/trips/route'
import { GET as getInvites } from '@/app/api/v1/trips/invites/route'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
async function setup() {
  const viewer = await createTestUser(), organizer = await createTestUser()
  const make = (name: string, startDate: string, status: 'ACCEPTED' | 'INVITED' = 'ACCEPTED', ownerId = organizer.id) => prisma.trip.create({ data: {
    name, startDate: new Date(startDate), organizerId: ownerId,
    description: 'Private itinerary', plannedKit: { secret: true }, importKey: name,
    participants: { create: { userId: viewer.id, status, joinedAt: new Date('2026-01-01') } },
  } })
  return { viewer, organizer, make }
}
it('pages all trips deterministically through tied dates and both time groups, with complete counts', async () => {
  const { viewer, make } = await setup()
  for (let i = 0; i < 7; i++) await make(`Future ${i}`, '2100-01-01')
  for (let i = 0; i < 6; i++) await make(`Past ${i}`, '2000-01-01')
  const seen: string[] = []; let cursor: string | null = null
  do {
    const result = await getTripPage(viewer.id, { cursor, limit: 3 })
    expect(result.success).toBe(true)
    if (!result.success) throw new Error(result.error)
    expect(result.counts).toEqual({ all: 13, upcoming: 7, past: 6 })
    expect(result.data.length).toBeLessThanOrEqual(3)
    for (const row of result.data) {
      seen.push(row.id)
      expect(row.participants).toEqual([]); expect(row._count.participants).toBe(1)
      expect(row).not.toHaveProperty('plannedKit'); expect(row).not.toHaveProperty('description')
    }
    cursor = result.nextCursor
  } while (cursor)
  expect(seen).toHaveLength(13); expect(new Set(seen).size).toBe(13)
  const expected = await prisma.trip.findMany({ orderBy: { id: 'asc' } })
  expect(seen.slice(0, 7)).toEqual(expected.filter(row => row.name.startsWith('Future')).map(row => row.id))
  expect(seen.slice(7)).toEqual(expected.filter(row => row.name.startsWith('Past')).reverse().map(row => row.id))
})
it('searches the entire eligible history before the limit and counts the search across filters', async () => {
  const { viewer, make } = await setup()
  for (let i = 0; i < 35; i++) await make(`Other ${i}`, '2100-01-01')
  const match = await make('Needle 100%_', '2000-01-01')
  const result = await getTripPage(viewer.id, { query: 'needle 100%_', filter: 'past', limit: 2 })
  expect(result).toMatchObject({ success: true, counts: { all: 1, upcoming: 0, past: 1 }, nextCursor: null })
  expect(result.data?.map(row => row.id)).toEqual([match.id])
  await prisma.trip.update({ where: { id: match.id }, data: { type: 'DAY_HIKE', endDate: new Date('2101-01-01') } })
  expect(await getTripPage(viewer.id, { query: 'day hike', filter: 'upcoming' })).toMatchObject({ counts: { all: 1, upcoming: 1, past: 0 } })
})
it('excludes deleting organizers and nonaccepted membership before LIMIT and omits deleting crew from counts', async () => {
  const { viewer, organizer, make } = await setup()
  const deleting = await createTestUser()
  await prisma.accountDeletionJob.create({ data: { userId: deleting.id, status: 'COMPLETE' } })
  for (let i = 0; i < 4; i++) await make(`Hidden ${i}`, '2099-01-01', 'ACCEPTED', deleting.id)
  await make('Invitation', '2099-01-01', 'INVITED')
  const visible = await make('Visible', '2100-01-01')
  await prisma.participant.createMany({ data: [
    { userId: organizer.id, tripId: visible.id }, { userId: deleting.id, tripId: visible.id },
  ] })
  const result = await getTripPage(viewer.id, { limit: 1 })
  expect(result).toMatchObject({ counts: { all: 1, upcoming: 1, past: 0 }, nextCursor: null })
  expect(result.data?.[0]).toMatchObject({ id: visible.id, _count: { participants: 2 } })
})
it('binds cursors to actor, search, filter and UTC day and rejects invalid options', async () => {
  const { viewer, organizer, make } = await setup()
  await make('A', '2100-01-01'); await make('B', '2100-01-01')
  const first = await getTripPage(viewer.id, { limit: 1 }); const cursor = first.success ? first.nextCursor : null
  expect(cursor).toBeTruthy()
  for (const result of [
    await getTripPage(organizer.id, { cursor }), await getTripPage(viewer.id, { cursor, query: 'a' }),
    await getTripPage(viewer.id, { cursor, filter: 'past' }), await getTripPage(viewer.id, { cursor: 'garbage' }),
    await getTripPage(viewer.id, { limit: 0 }), await getTripPage(viewer.id, { limit: 51 }),
    await getTripPage(viewer.id, { query: 'a'.repeat(121) }),
  ]) expect(result).toMatchObject({ success: false, code: 'BAD_REQUEST' })
  const decoded = JSON.parse(Buffer.from(cursor!, 'base64url').toString('utf8')); decoded.day = '2000-01-01'
  expect(await getTripPage(viewer.id, { cursor: Buffer.from(JSON.stringify(decoded)).toString('base64url') })).toMatchObject({ code: 'CONFLICT' })
})
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies deleting callers in feed and invitations for %s', async status => {
  const { viewer } = await setup()
  await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status } })
  expect(await getTripPage(viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await getTripInvitePage(viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
})
it('pages the invitation queue with deleting organizers filtered before LIMIT', async () => {
  const { viewer, make } = await setup(); const deleting = await createTestUser()
  await prisma.accountDeletionJob.create({ data: { userId: deleting.id } })
  for (let i = 0; i < 4; i++) await make(`Hidden ${i}`, '2100-01-01', 'INVITED', deleting.id)
  const expected = []
  for (let i = 0; i < 5; i++) expected.push((await make(`Invite ${i}`, '2100-01-01', 'INVITED')).id)
  const seen: string[] = []; let cursor: string | null = null
  do {
    const result = await getTripInvitePage(viewer.id, { cursor, limit: 2 })
    if (!result.success) throw new Error(result.error)
    expect(result.total).toBe(5); expect(result.data.length).toBeLessThanOrEqual(2)
    result.data.forEach(row => { seen.push(row.id); expect(row).not.toHaveProperty('plannedKit'); expect(row.organizer).toHaveProperty('username') })
    cursor = result.nextCursor
  } while (cursor)
  expect(new Set(seen)).toEqual(new Set(expected)); expect(seen).toHaveLength(5)
})
it('native API preserves all as default, accepts search/paging and maps invalid filters/limits to 400', async () => {
  const { viewer, make } = await setup(); session.userId = viewer.id
  await make('Past', '2000-01-01'); await make('Future', '2100-01-01')
  const response = await GET(new Request('http://localhost/api/v1/trips?limit=1'))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ counts: { all: 2, upcoming: 1, past: 1 }, data: [{ name: 'Future' }], nextCursor: expect.any(String) })
  expect(await (await GET(new Request('http://localhost/api/v1/trips?filter=past&query=Past'))).json()).toMatchObject({ data: [{ name: 'Past' }], nextCursor: null })
  for (const params of ['filter=invalid', 'limit=0', 'limit=no', 'cursor=bad']) expect((await GET(new Request(`http://localhost/api/v1/trips?${params}`))).status).toBe(400)
  session.userId = null; expect((await GET(new Request('http://localhost/api/v1/trips'))).status).toBe(401)
})

it('keeps counts, authorization and page cards in one snapshot during concurrent deletion', async () => {
  const { viewer, organizer, make } = await setup()
  const before = await make('Before', '2100-01-01')
  const original = Client.prototype.query
  let reached!: () => void, resume!: () => void
  const paused = new Promise<void>(resolve => { reached = resolve }), released = new Promise<void>(resolve => { resume = resolve })
  let intercepted = false
  const query = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...args: unknown[]) {
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text
    const result = Reflect.apply(original, this, args)
    if (!intercepted && text?.startsWith('SELECT') && text.includes('"AccountDeletionJob"')) {
      intercepted = true
      return Promise.resolve(result).then(async value => { reached(); await released; return value })
    }
    return result
  } as typeof original)
  let reading: ReturnType<typeof getTripPage> | undefined
  try {
    reading = getTripPage(viewer.id)
    await paused
    await prisma.accountDeletionJob.create({ data: { userId: organizer.id, status: 'FAILED' } })
    await make('After', '2100-01-01')
    resume()
    expect(await reading).toMatchObject({ success: true, counts: { all: 1 }, data: [{ id: before.id }] })
    expect(await getTripPage(viewer.id)).toMatchObject({ success: true, counts: { all: 0 }, data: [] })
  } finally { resume(); await reading; query.mockRestore() }
})
it('native invitations expose total/cursor and use stable errors', async () => {
  const { viewer, make } = await setup(); session.userId = viewer.id
  await make('A', '2100-01-01', 'INVITED'); await make('B', '2100-01-01', 'INVITED')
  const response = await getInvites(new Request('http://localhost/api/v1/trips/invites?limit=1'))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ total: 2, data: [expect.any(Object)], nextCursor: expect.any(String) })
  expect((await getInvites(new Request('http://localhost/api/v1/trips/invites?limit=51'))).status).toBe(400)
  await prisma.accountDeletionJob.create({ data: { userId: viewer.id } })
  expect((await getInvites(new Request('http://localhost/api/v1/trips/invites'))).status).toBe(403)
})

it.each([null, 'bad', 1, [], { query: null }, { query: 1 }, { cursor: 1 }, { filter: 1 }, { limit: '1' }, { extra: true }])('returns BAD_REQUEST for malformed runtime trip options %j', async options => {
  expect(await getTripPage('actor', options as never)).toMatchObject({ success: false, code: 'BAD_REQUEST' })
})
it.each([null, 'bad', [], { cursor: 1 }, { limit: '1' }, { filter: 'all' }])('returns BAD_REQUEST for malformed runtime invite options %j', async options => {
  expect(await getTripInvitePage('actor', options as never)).toMatchObject({ success: false, code: 'BAD_REQUEST' })
})

it('rejects malformed or cross-scope expired cursors before returning a refresh conflict', async () => {
  const { viewer, make } = await setup(); await make('A', '2100-01-01'); await make('B', '2100-01-01')
  const result = await getTripPage(viewer.id, { limit: 1 })
  if (!result.success) throw new Error(result.error)
  const decoded = JSON.parse(Buffer.from(result.nextCursor!, 'base64url').toString('utf8'))
  decoded.day = '2000-01-01'; decoded.query = 'wrong'
  expect(await getTripPage(viewer.id, { cursor: Buffer.from(JSON.stringify(decoded)).toString('base64url') })).toMatchObject({ code: 'BAD_REQUEST' })
  decoded.query = ''; decoded.day = '2026-02-30'
  expect(await getTripPage(viewer.id, { cursor: Buffer.from(JSON.stringify(decoded)).toString('base64url') })).toMatchObject({ code: 'BAD_REQUEST' })
})
