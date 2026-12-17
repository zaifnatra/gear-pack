import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { createTrip } from '@/lib/services/trips'
import { createReviewedTrip } from '@/lib/services/tripPlans'
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn(async () => session.userId ? { user: { id: session.userId } } : null) }))
import { POST } from '@/app/api/v1/trips/route'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
const input = () => ({ createKey: randomUUID(), name: 'Retry hike', startDate: '2028-01-01', type: 'DAY_HIKE' as const, difficulty: 'EASY' as const })
it('serializes concurrent retries with one trip, participant and quota entry', async () => {
  const user = await createTestUser(), data = input()
  const results = await Promise.all(Array.from({ length: 6 }, () => createTrip(user.id, data)))
  expect(results.every(result => result.success)).toBe(true)
  expect(new Set(results.map(result => result.data?.id)).size).toBe(1)
  expect(await prisma.trip.count()).toBe(1); expect(await prisma.participant.count()).toBe(1)
  const bucket = await prisma.rateLimitBucket.findUniqueOrThrow({ where: { key: createHash('sha256').update(`trip:${user.id}`).digest('hex') } })
  expect(bucket.count).toBe(1)
  await prisma.rateLimitBucket.update({ where: { key: bucket.key }, data: { count: 11 } })
  expect(await createTrip(user.id, data)).toMatchObject({ success: true, data: { id: results[0].data?.id } })
  expect((await prisma.rateLimitBucket.findUniqueOrThrow({ where: { key: bucket.key } })).count).toBe(11)
})
it('rejects key reuse for changed details without changing the original trip or quota', async () => {
  const user = await createTestUser(), data = input()
  await createTrip(user.id, data)
  expect(await createTrip(user.id, { ...data, name: 'Changed' })).toMatchObject({ success: false, code: 'CONFLICT' })
  expect((await prisma.trip.findFirstOrThrow()).name).toBe('Retry hike')
  expect((await prisma.rateLimitBucket.findFirstOrThrow()).count).toBe(1)
})
it('compares canonical dates and defaults and treats UUID casing as the same key', async () => {
  const user = await createTestUser(), data = input()
  const first = await createTrip(user.id, data)
  expect(await createTrip(user.id, { ...data, createKey: data.createKey.toUpperCase(), startDate: '2028-01-01T00:00:00Z', location: '', visibility: 'FRIENDS_ONLY' })).toMatchObject({ success: true, data: { id: first.data?.id } })
})
it('isolates keys by actor and from reviewed import keys', async () => {
  const first = await createTestUser(), second = await createTestUser(), data = input()
  await prisma.trip.create({ data: { organizerId: first.id, importKey: data.createKey, name: 'Reviewed', startDate: new Date(data.startDate) } })
  expect((await createTrip(first.id, data)).success).toBe(true)
  expect((await createTrip(second.id, data)).success).toBe(true)
  expect(await prisma.trip.count()).toBe(3)
})
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies existing retries after %s deletion intent', async status => {
  const user = await createTestUser(), data = input(); await createTrip(user.id, data)
  await prisma.accountDeletionJob.create({ data: { userId: user.id, status } })
  expect(await createTrip(user.id, data)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.trip.count()).toBe(1)
})
it('native API validates keys and returns conflict for changed retries', async () => {
  const user = await createTestUser(), data = input(); session.userId = user.id
  const request = (body: object) => new Request('http://localhost/api/v1/trips', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  expect((await POST(request({ ...data, createKey: 'bad' }))).status).toBe(400)
  expect(await prisma.trip.count()).toBe(0)
  const first = await POST(request(data)); expect(first.status).toBe(200)
  const body = await first.json()
  expect(await (await POST(request(data))).json()).toMatchObject({ data: { id: body.data.id } })
  expect((await POST(request({ ...data, distance: 1 }))).status).toBe(409)
  expect(await prisma.trip.count()).toBe(1)
})

it('strips the normal creation key when importing a reviewed trip', async () => {
  const user = await createTestUser(), data = input(), importKey = randomUUID()
  expect(await createReviewedTrip(user.id, { importKey, trip: data, friendIds: [], gearIds: [] })).toMatchObject({ success: true })
  expect(await prisma.trip.findFirstOrThrow()).toMatchObject({ importKey, name: data.name })
})
