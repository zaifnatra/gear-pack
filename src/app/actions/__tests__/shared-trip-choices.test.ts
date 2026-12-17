import { afterAll, beforeEach, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { getSharedOngoingTripChoices } from '@/lib/services/sharedTripChoices'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
async function setup() {
  const viewer = await createTestUser(), owner = await createTestUser(), organizer = await createTestUser()
  await prisma.friendship.create({ data: { userId: owner.id, friendId: viewer.id, status: 'ACCEPTED' } })
  const make = (name: string, startDate = '2100-01-01', ownerStatus: 'ACCEPTED' | 'INVITED' | 'DECLINED' = 'ACCEPTED', organizerId = organizer.id) => prisma.trip.create({ data: {
    name, startDate: new Date(startDate), organizerId, description: 'Private itinerary', plannedKit: { secret: true },
    participants: { create: [{ userId: viewer.id, status: 'ACCEPTED' }, { userId: owner.id, status: ownerStatus }] },
  } })
  return { viewer, owner, organizer, make }
}
it('keeps every shared choice reachable with stable tied-date ordering and narrow fields', async () => {
  const { viewer, owner, make } = await setup()
  for (let i = 0; i < 35; i++) await make(`Trip ${i}`)
  const expected = await prisma.trip.findMany({ orderBy: { id: 'asc' }, select: { id: true } })
  const seen: string[] = []; let cursor: string | null = null
  do {
    const result = await getSharedOngoingTripChoices(viewer.id, owner.id, { cursor })
    if (!result.success) throw new Error(result.error)
    expect(result.total).toBe(35); expect(result.data.length).toBeLessThanOrEqual(30)
    result.data.forEach(row => { seen.push(row.id); expect(Object.keys(row).sort()).toEqual(['endDate', 'id', 'location', 'name', 'startDate']) })
    cursor = result.nextCursor
  } while (cursor)
  expect(seen).toEqual(expected.map(row => row.id))
})
it('applies ongoing, both accepted and organizer deletion/block filters before the limit', async () => {
  const { viewer, owner, organizer, make } = await setup()
  const deleting = await createTestUser(), blocked = await createTestUser()
  await prisma.accountDeletionJob.create({ data: { userId: deleting.id, status: 'COMPLETE' } })
  await prisma.friendship.create({ data: { userId: blocked.id, friendId: owner.id, status: 'BLOCKED' } })
  for (let i = 0; i < 3; i++) await make(`Deleting ${i}`, '2099-01-01', 'ACCEPTED', deleting.id)
  await make('Blocked', '2099-01-01', 'ACCEPTED', blocked.id)
  await make('Past', '2000-01-01'); await make('Invited', '2099-01-01', 'INVITED'); await make('Declined', '2099-01-01', 'DECLINED')
  const visible = await make('Visible')
  const ongoing = await make('Spanning', '2000-01-01')
  await prisma.trip.update({ where: { id: ongoing.id }, data: { endDate: new Date('2101-01-01') } })
  const result = await getSharedOngoingTripChoices(viewer.id, owner.id, { limit: 1 })
  expect(result).toMatchObject({ success: true, total: 2, data: [{ id: ongoing.id }], nextCursor: expect.any(String) })
  if (!result.success) throw new Error(result.error)
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id, { cursor: result.nextCursor })).toMatchObject({ data: [{ id: visible.id }], nextCursor: null })
  await prisma.friendship.create({ data: { userId: viewer.id, friendId: organizer.id, status: 'BLOCKED' } })
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id)).toMatchObject({ total: 0, data: [] })
})
it('requires accepted friendship and denies a reverse block', async () => {
  const { viewer, owner, make } = await setup(); await make('Shared')
  await prisma.friendship.updateMany({ data: { status: 'PENDING' } })
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id)).toMatchObject({ code: 'FORBIDDEN' })
  await prisma.friendship.updateMany({ data: { status: 'ACCEPTED' } })
  await prisma.friendship.create({ data: { userId: viewer.id, friendId: owner.id, status: 'BLOCKED' } })
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id)).toMatchObject({ code: 'FORBIDDEN' })
})
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies deleting viewer and owner for %s', async status => {
  const { viewer, owner } = await setup()
  const job = await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status } })
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id)).toMatchObject({ code: 'FORBIDDEN' })
  await prisma.accountDeletionJob.delete({ where: { id: job.id } })
  await prisma.accountDeletionJob.create({ data: { userId: owner.id, status } })
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id)).toMatchObject({ code: 'FORBIDDEN' })
})
it('binds cursors to both parties/day and validates limits', async () => {
  const { viewer, owner, organizer, make } = await setup(); await make('A'); await make('B')
  const result = await getSharedOngoingTripChoices(viewer.id, owner.id, { limit: 1 })
  if (!result.success) throw new Error(result.error)
  const cursor = result.nextCursor
  for (const value of [
    await getSharedOngoingTripChoices(viewer.id, organizer.id, { cursor }),
    await getSharedOngoingTripChoices(organizer.id, owner.id, { cursor }),
    await getSharedOngoingTripChoices(viewer.id, owner.id, { cursor: 'bad' }),
    await getSharedOngoingTripChoices(viewer.id, owner.id, { limit: 0 }),
    await getSharedOngoingTripChoices(viewer.id, owner.id, { limit: 51 }),
  ]) expect(value).toMatchObject({ code: 'BAD_REQUEST' })
})
it('supports your own closet without a friendship record', async () => {
  const { viewer, make } = await setup(); const trip = await make('Mine')
  expect(await getSharedOngoingTripChoices(viewer.id, viewer.id)).toMatchObject({ success: true, data: [{ id: trip.id }] })
})

it.each([null, 'bad', 1, [], { cursor: 1 }, { cursor: '' }, { limit: '1' }, { extra: true }])('returns BAD_REQUEST for malformed runtime choice options %j', async options => {
  expect(await getSharedOngoingTripChoices('actor', 'owner', options as never)).toMatchObject({ success: false, code: 'BAD_REQUEST' })
})
it('returns a refresh conflict only for a valid cursor whose UTC day expired', async () => {
  const { viewer, owner, make } = await setup(); await make('A'); await make('B')
  const result = await getSharedOngoingTripChoices(viewer.id, owner.id, { limit: 1 })
  if (!result.success) throw new Error(result.error)
  const decoded = JSON.parse(Buffer.from(result.nextCursor!, 'base64url').toString('utf8'))
  decoded.day = '2000-01-01'
  const cursor = Buffer.from(JSON.stringify(decoded)).toString('base64url')
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id, { cursor })).toMatchObject({ code: 'CONFLICT' })
  expect(await getSharedOngoingTripChoices(owner.id, viewer.id, { cursor })).toMatchObject({ code: 'BAD_REQUEST' })
  decoded.startDate = 'malformed'
  expect(await getSharedOngoingTripChoices(viewer.id, owner.id, { cursor: Buffer.from(JSON.stringify(decoded)).toString('base64url') })).toMatchObject({ code: 'BAD_REQUEST' })
})
