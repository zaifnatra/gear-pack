import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { Client } from 'pg'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestCategory, createTestUser } from '@/test/db'
import { getTripGear, getTripClosetGear } from '@/lib/services/tripGear'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
async function crew() {
  const organizer = await createTestUser(), owner = await createTestUser(), carrier = await createTestUser(), viewer = await createTestUser()
  const trip = await prisma.trip.create({ data: { organizerId: organizer.id, name: 'Crew camp', startDate: new Date('2027-01-01'), participants: { create: [organizer.id, owner.id, carrier.id, viewer.id].map(userId => ({ userId })) } } })
  const category = await createTestCategory()
  const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Private tent', notes: 'Private note' } })
  const row = await prisma.tripGear.create({ data: { tripId: trip.id, gearId: gear.id, carriedById: carrier.id } })
  await prisma.friendship.create({ data: { userId: viewer.id, friendId: owner.id, status: 'ACCEPTED' } })
  return { organizer, owner, carrier, viewer, trip, gear, row }
}
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('hides ordinary gear for deleting owner, carrier or organizer in %s', async status => {
  const data = await crew()
  for (const person of [data.owner, data.carrier, data.organizer]) {
    const job = await prisma.accountDeletionJob.create({ data: { userId: person.id, status } })
    expect((await getTripGear(data.trip.id, data.viewer.id)).data).toEqual([])
    await prisma.accountDeletionJob.delete({ where: { id: job.id } })
  }
})
it('preserves outstanding loan views for actual parties and hides them after return', async () => {
  const { organizer, owner, carrier, viewer, trip, row } = await crew()
  await prisma.tripGear.update({ where: { id: row.id }, data: { handedOverAt: new Date() } })
  await prisma.accountDeletionJob.create({ data: { userId: organizer.id, status: 'FAILED' } })
  expect((await getTripGear(trip.id, owner.id)).data?.map(item => item.id)).toEqual([row.id])
  expect((await getTripGear(trip.id, carrier.id)).data?.map(item => item.id)).toEqual([row.id])
  expect((await getTripGear(trip.id, viewer.id)).data).toEqual([])
  await prisma.accountDeletionJob.create({ data: { userId: carrier.id, status: 'FAILED' } })
  expect((await getTripGear(trip.id, carrier.id)).success).toBe(false)
  expect((await getTripGear(trip.id, owner.id)).data?.map(item => item.id)).toEqual([row.id])
  await prisma.tripGear.update({ where: { id: row.id }, data: { returnedAt: new Date() } })
  expect((await getTripGear(trip.id, owner.id)).data).toEqual([])
})
it('denies crew closet selection when the organizer is deleting', async () => {
  const { organizer, viewer, trip } = await crew()
  expect((await getTripClosetGear(trip.id, viewer.id)).data).toHaveLength(1)
  await prisma.accountDeletionJob.create({ data: { userId: organizer.id, status: 'FAILED' } })
  expect((await getTripClosetGear(trip.id, viewer.id)).success).toBe(false)
})
it('keeps gear data in the eligibility snapshot when deletion and new gear commit', async () => {
  const { owner, viewer, trip, gear, row } = await crew()
  const original = Client.prototype.query
  let reached!: () => void, resume!: () => void
  const paused = new Promise<void>(resolve => { reached = resolve }), released = new Promise<void>(resolve => { resume = resolve })
  let intercepted = false
  const query = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...args: unknown[]) {
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text
    const result = Reflect.apply(original, this, args)
    if (!intercepted && text?.includes('SELECT tg.id FROM "TripGear"')) {
      intercepted = true
      return Promise.resolve(result).then(async value => { reached(); await released; return value })
    }
    return result
  } as typeof original)
  let reading: ReturnType<typeof getTripGear> | undefined
  try {
    reading = getTripGear(trip.id, viewer.id)
    await paused
    await prisma.accountDeletionJob.create({ data: { userId: owner.id, status: 'FAILED' } })
    await prisma.gearItem.update({ where: { id: gear.id }, data: { name: 'Changed after deletion' } })
    const extra = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: gear.categoryId, name: 'New hidden gear' } })
    await prisma.tripGear.create({ data: { tripId: trip.id, gearId: extra.id } })
    resume()
    expect((await reading).data?.map(item => ({ id: item.id, name: item.gear.name }))).toEqual([{ id: row.id, name: 'Private tent' }])
    expect((await getTripGear(trip.id, viewer.id)).data).toEqual([])
  } finally { resume(); await reading; query.mockRestore() }
})
