import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { getFriends } from '@/lib/services/social'
import { getFriendTrips, createTrip } from '@/lib/services/trips'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
async function crew() {
  const viewer = await createTestUser(), friend = await createTestUser()
  await prisma.friendship.create({ data: { userId: friend.id, friendId: viewer.id, status: 'ACCEPTED' } })
  const trip = await prisma.trip.create({ data: { organizerId: friend.id, name: 'Friends camp', startDate: new Date('2027-01-01'), visibility: 'FRIENDS_ONLY' } })
  return { viewer, friend, trip }
}
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies deleting callers and hides deleting friends for %s intent', async status => {
  const { viewer, friend } = await crew()
  await prisma.accountDeletionJob.create({ data: { userId: friend.id, status } })
  expect((await getFriends(viewer.id)).data).toEqual([])
  expect((await getFriendTrips(viewer.id)).data).toEqual([])
  await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status } })
  expect(await getFriends(viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await getFriendTrips(viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
})
it('checks friendship, block and deleting organizers before the trip limit', async () => {
  const { viewer, friend, trip } = await crew()
  const blocked = await createTestUser(), deleting = await createTestUser()
  await prisma.friendship.createMany({ data: [{ userId: viewer.id, friendId: blocked.id, status: 'ACCEPTED' }, { userId: blocked.id, friendId: viewer.id, status: 'BLOCKED' }, { userId: viewer.id, friendId: deleting.id, status: 'ACCEPTED' }] })
  await prisma.accountDeletionJob.create({ data: { userId: deleting.id, status: 'FAILED' } })
  for (let i = 0; i < 21; i++) await prisma.trip.create({ data: { organizerId: i % 2 ? blocked.id : deleting.id, name: 'Hidden', startDate: new Date('2028-01-01'), visibility: 'FRIENDS_ONLY' } })
  await prisma.trip.create({ data: { organizerId: friend.id, name: 'Private', startDate: new Date('2028-01-01'), visibility: 'PRIVATE' } })
  expect((await getFriendTrips(viewer.id)).data?.map(row => row.id)).toEqual([trip.id])
})
it.each(['friends', 'trips'] as const)('does not mix new data with earlier authorization in %s reads', async kind => {
  const { viewer, friend, trip } = await crew()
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
  let reading: ReturnType<typeof getFriends> | ReturnType<typeof getFriendTrips> | undefined
  try {
    reading = kind === 'friends' ? getFriends(viewer.id) : getFriendTrips(viewer.id)
    await paused
    if (kind === 'friends') {
      await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status: 'FAILED' } })
      const extra = await createTestUser()
      await prisma.friendship.create({ data: { userId: viewer.id, friendId: extra.id, status: 'ACCEPTED' } })
    } else {
      await prisma.friendship.updateMany({ data: { status: 'BLOCKED' } })
      await prisma.trip.create({ data: { organizerId: friend.id, name: 'After block', startDate: new Date('2028-01-01'), visibility: 'FRIENDS_ONLY' } })
    }
    resume()
    expect((await reading).data?.map(row => row.id)).toEqual([kind === 'friends' ? friend.id : trip.id])
    if (kind === 'friends') expect(await getFriends(viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    else expect((await getFriendTrips(viewer.id)).data).toEqual([])
  } finally { resume(); await reading; query.mockRestore() }
})

const tripInput = { name: 'New camp', startDate: '2027-01-01', type: 'OVERNIGHT' as const, difficulty: 'MODERATE' as const }
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies trip creation for %s intent without rows', async status => {
  const user = await createTestUser()
  await prisma.accountDeletionJob.create({ data: { userId: user.id, status } })
  expect(await createTrip(user.id, tripInput)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.trip.count()).toBe(0); expect(await prisma.participant.count()).toBe(0)
})
it('waits for queued deletion before creating trip rows', async () => {
  const user = await createTestUser()
  const control = new Client({ connectionString: process.env.DATABASE_URL })
  await control.connect()
  let creating: ReturnType<typeof createTrip> | undefined
  try {
    await control.query('BEGIN')
    await control.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`account-delete:${user.id}`])
    await control.query('INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)', [randomUUID(), user.id])
    const { rows: [{ pid }] } = await control.query('SELECT pg_backend_pid() AS pid')
    let settled = false
    creating = createTrip(user.id, tripInput).finally(() => { settled = true })
    let waiting = false; const deadline = Date.now() + 2000
    while (!settled && !waiting && Date.now() < deadline) {
      await control.query('SELECT pg_stat_clear_snapshot()')
      waiting = (await control.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10))
    }
    expect(waiting).toBe(true)
    await control.query('COMMIT')
    expect(await creating).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await prisma.trip.count()).toBe(0); expect(await prisma.participant.count()).toBe(0)
  } finally { await control.query('ROLLBACK'); await control.end(); await creating }
})
