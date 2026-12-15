import { beforeEach, afterAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser, createTestCategory } from '@/test/db'
import { getTripClosetGear, getTripGear, addGearToTrip, addMultipleGearToTrip, addGearPlanToTrip } from '@/lib/services/tripGear'
import { updateGearItem, deleteGearItem } from '@/lib/services/gear'
import { getFriends } from '@/lib/services/social'
import { createListing } from '@/lib/services/marketplace'
vi.mock('@/lib/action-auth', () => ({ getActionUserId: vi.fn().mockResolvedValue(null), unauthorizedAction: { success: false, error: 'Sign in to continue.' } }))
import { getGearItems as readCloset } from '@/app/actions/gear'
import * as actions from '@/app/actions/tripGear'
import { getActionUserId } from '@/lib/action-auth'
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

describe('accepted friend crew closet packing', () => {
  let caller: Awaited<ReturnType<typeof createTestUser>>, friend: typeof caller, outsider: typeof caller
  let trip: Awaited<ReturnType<typeof prisma.trip.create>>, gear: Awaited<ReturnType<typeof prisma.gearItem.create>>
  beforeEach(async () => {
    await cleanDatabase(); vi.mocked(getActionUserId).mockResolvedValue(null)
    caller = await createTestUser(); friend = await createTestUser(); outsider = await createTestUser()
    const category = await createTestCategory()
    gear = await prisma.gearItem.create({ data: { userId: friend.id, categoryId: category.id, name: 'Friend tent', notes: 'private note' } })
    trip = await prisma.trip.create({ data: { name: 'Crew trip', organizerId: caller.id, startDate: new Date(Date.now() + 86400000), participants: { create: [{ userId: caller.id }, { userId: friend.id }] } } })
    await prisma.friendship.create({ data: { userId: friend.id, friendId: caller.id, status: 'ACCEPTED' } })
  })
  afterAll(cleanDatabase)
  const plan = () => ({ tripId: trip.id, gearItems: [{ gearId: gear.id, isShared: true }] })
  it('projects eligible friend gear without private notes or identity data', async () => {
    const result = await getTripClosetGear(trip.id, caller.id)
    expect(result.success).toBe(true); expect(result.data?.[0]).toMatchObject({ id: gear.id, user: { id: friend.id } })
    expect(JSON.stringify(result)).not.toMatch(/private note|email|preferences|notes/)
    expect((await getTripClosetGear(trip.id, caller.id, false)).data).toHaveLength(0)
  })
  it.each(['single','bulk','plan'])('allows %s selection while retaining ownership and defaulting carrier to owner', async mode => {
    const result = mode === 'single' ? await addGearToTrip(trip.id, gear.id, caller.id, true) : mode === 'bulk' ? await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true) : await addGearPlanToTrip(caller.id, plan())
    expect(result.success).toBe(true)
    expect(JSON.stringify(await getTripGear(trip.id, caller.id))).not.toContain("private note")
    expect(await prisma.tripGear.findFirst({ where: { tripId: trip.id } })).toMatchObject({ gearId: gear.id, carriedById: friend.id, isShared: true })
    expect(await prisma.gearItem.findUnique({ where: { id: gear.id } })).toMatchObject({ userId: friend.id, notes: 'private note' })
    expect((await updateGearItem(gear.id, caller.id, { name: 'Hijack', categoryId: gear.categoryId })).success).toBe(false)
    expect((await deleteGearItem(gear.id, caller.id)).success).toBe(false)
  })
  it('allows choosing an accepted carrier while rejecting outsiders', async () => {
    expect((await addGearPlanToTrip(caller.id, { ...plan(), gearItems: [{ gearId: gear.id, isShared: true, carriedById: outsider.id }] })).success).toBe(false)
    expect((await addGearPlanToTrip(caller.id, { ...plan(), gearItems: [{ gearId: gear.id, isShared: true, carriedById: caller.id }] })).success).toBe(true)
  })
  it('does not allow another person’s gear in personal packing mode', async () => {
    expect((await addGearToTrip(trip.id, gear.id, caller.id, false)).success).toBe(false)
    expect((await addMultipleGearToTrip(trip.id, [gear.id], caller.id, false)).success).toBe(false)
    expect((await addGearPlanToTrip(caller.id, { ...plan(), gearItems: [{ gearId: gear.id, isShared: false }] })).success).toBe(false)
  })
  it.each(['INVITED','DECLINED'])('hides gear and rejects all additions for a %s gear owner', async status => {
    await prisma.participant.update({ where: { userId_tripId: { userId: friend.id, tripId: trip.id } }, data: { status: status as 'INVITED' | 'DECLINED' } })
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0)
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
    expect((await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true)).success).toBe(false)
    expect((await addGearPlanToTrip(caller.id, plan())).success).toBe(false)
  })
  it('requires accepted membership for the caller even when they are a friend', async () => {
    await prisma.participant.update({ where: { userId_tripId: { userId: caller.id, tripId: trip.id } }, data: { status: 'INVITED' } })
    expect((await getTripClosetGear(trip.id, caller.id)).success).toBe(false)
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
  })
  it.each(['PENDING','BLOCKED','deleted'])('rechecks current friendship at selection when relationship is %s', async status => {
    if (status === 'deleted') await prisma.friendship.deleteMany()
    else await prisma.friendship.updateMany({ data: { status: status as 'PENDING' | 'BLOCKED' } })
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0)
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
    expect((await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true)).success).toBe(false)
    expect((await addGearPlanToTrip(caller.id, plan())).success).toBe(false)
  })
  it('rejects reverse blocks even with an accepted forward relationship', async () => {
    await prisma.friendship.create({ data: { userId: caller.id, friendId: friend.id, status: 'BLOCKED' } })
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0)
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
  })
  it('rejects strangers in the crew and friends outside the crew', async () => {
    await prisma.friendship.deleteMany()
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
    await prisma.friendship.create({ data: { userId: caller.id, friendId: friend.id, status: 'ACCEPTED' } })
    await prisma.participant.delete({ where: { userId_tripId: { userId: friend.id, tripId: trip.id } } })
    expect((await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true)).success).toBe(false)
  })
  it('keeps listed gear unavailable for shared selection', async () => {
    expect((await createListing(friend.id, { gearId: gear.id, description: 'Tent', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto' })).success).toBe(true)
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0)
    expect((await addGearToTrip(trip.id, gear.id, caller.id, true)).success).toBe(false)
  })
  it('redacts private notes in friend closet actions and preserves them for the owner', async () => {
    vi.mocked(getActionUserId).mockResolvedValue(caller.id)
    expect((await readCloset(friend.id)).data?.[0].notes).toBeNull()
    vi.mocked(getActionUserId).mockResolvedValue(friend.id)
    expect((await readCloset(friend.id)).data?.[0].notes).toBe('private note')
    vi.mocked(getActionUserId).mockResolvedValue(caller.id)
    await prisma.friendship.create({ data: { userId: caller.id, friendId: friend.id, status: 'BLOCKED' } })
    expect((await readCloset(friend.id)).success).toBe(false)
  })
  it('excludes blocked friends from discovery even with an accepted reverse relation', async () => {
    expect((await getFriends(caller.id)).data?.map(user => user.id)).toEqual([friend.id])
    await prisma.friendship.create({ data: { userId: caller.id, friendId: friend.id, status: 'BLOCKED' } })
    expect((await getFriends(caller.id)).data).toHaveLength(0)
    expect((await getFriends(friend.id)).data).toHaveLength(0)
  })
  it('guards actions with real session identity and trip membership', async () => {
    expect((await actions.getTripClosetGear(trip.id)).success).toBe(false)
    vi.mocked(getActionUserId).mockResolvedValue(outsider.id)
    expect((await actions.getTripClosetGear(trip.id)).success).toBe(false)
    vi.mocked(getActionUserId).mockResolvedValue(caller.id)
    expect((await actions.getTripClosetGear(trip.id)).data).toHaveLength(1)
  })
})
