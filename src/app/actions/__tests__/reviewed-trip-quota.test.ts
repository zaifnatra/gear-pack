import { afterAll, beforeEach, expect, it } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { createReviewedTrip } from '@/lib/services/tripPlans'
let actor: Awaited<ReturnType<typeof createTestUser>>
const input = () => ({ importKey: randomUUID(), trip: { name: 'Reviewed hike', startDate: '2027-03-01', type: 'DAY_HIKE', difficulty: 'EASY', visibility: 'PRIVATE' }, friendIds: [], gearIds: [] })
const bucket = () => prisma.rateLimitBucket.findUnique({ where: { key: createHash('sha256').update(`trip:${actor.id}`).digest('hex') } })
beforeEach(async () => { await cleanDatabase(); actor = await createTestUser() })
afterAll(cleanDatabase)
it('charges concurrent retries once and returns one reviewed trip', async () => {
  const draft = input()
  const results = await Promise.all(Array.from({ length: 15 }, () => createReviewedTrip(actor.id, draft)))
  expect(results.every(result => result.success)).toBe(true)
  expect(new Set(results.map(result => 'tripId' in result ? result.tripId : null)).size).toBe(1)
  expect(await prisma.trip.count({ where: { organizerId: actor.id } })).toBe(1)
  expect(await bucket()).toMatchObject({ count: 1 })
})
it('preserves quota for invalid friends, gear, dates and inaccessible source trips', async () => {
  const stranger = await createTestUser()
  const drafts = [
    { ...input(), friendIds: [stranger.id] },
    { ...input(), gearIds: [randomUUID()] },
    { ...input(), sourceTripId: randomUUID() },
    { ...input(), trip: { ...input().trip, startDate: '2020-01-01' } },
  ]
  for (const draft of drafts) expect((await createReviewedTrip(actor.id, draft)).success).toBe(false)
  expect(await bucket()).toBeNull()
})
it('enforces quota for new reviewed trips while allowing an existing retry', async () => {
  const firstDraft = input()
  const first = await createReviewedTrip(actor.id, firstDraft)
  for (let count = 1; count < 10; count++) expect((await createReviewedTrip(actor.id, input())).success).toBe(true)
  expect(await createReviewedTrip(actor.id, input())).toMatchObject({ success: false, code: 'RATE_LIMITED' })
  expect(await createReviewedTrip(actor.id, firstDraft)).toEqual(first)
  expect(await prisma.trip.count({ where: { organizerId: actor.id } })).toBe(10)
})
