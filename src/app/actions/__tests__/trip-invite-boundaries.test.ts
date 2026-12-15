import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { createTrip, inviteUserToTrip, respondToTripInvite, getTripInvites } from '@/lib/services/trips'
import { blockUser } from '@/lib/services/moderation'

describe('trip invitation trust boundaries', () => {
  let organizer: Awaited<ReturnType<typeof createTestUser>>, member: typeof organizer, invitee: typeof organizer
  let tripId: string
  beforeEach(async () => {
    await cleanDatabase()
    organizer = await createTestUser(); member = await createTestUser(); invitee = await createTestUser()
    const trip = await createTrip(organizer.id, { name: 'Friends overnight', startDate: '2027-01-01', type: 'OVERNIGHT', difficulty: 'EASY' })
    tripId = trip.data!.id
    await prisma.participant.create({ data: { userId: member.id, tripId, status: 'ACCEPTED', role: 'MEMBER' } })
    await prisma.friendship.createMany({ data: [{ userId: organizer.id, friendId: invitee.id, status: 'ACCEPTED' }, { userId: member.id, friendId: invitee.id, status: 'ACCEPTED' }] })
  })
  afterAll(cleanDatabase)
  it('prevents members from inviting someone blocked by the organizer', async () => {
    await blockUser(organizer.id, invitee.id)
    expect((await inviteUserToTrip(tripId, invitee.id, member.id)).success).toBe(false)
    expect(await prisma.participant.count({ where: { tripId, userId: invitee.id } })).toBe(0)
    expect(await prisma.notification.count({ where: { userId: invitee.id } })).toBe(0)
  })
  it.each(['organizer', 'invitee'] as const)('denies accepting a prior invitation after the %s blocks, but permits decline', async blocker => {
    expect((await inviteUserToTrip(tripId, invitee.id, organizer.id)).success).toBe(true)
    await blockUser(blocker === 'invitee' ? invitee.id : organizer.id, blocker === 'invitee' ? organizer.id : invitee.id)
    expect((await respondToTripInvite(tripId, invitee.id, 'ACCEPTED')).success).toBe(false)
    expect((await prisma.participant.findUnique({ where: { userId_tripId: { userId: invitee.id, tripId } } }))?.status).toBe('INVITED')
    expect((await respondToTripInvite(tripId, invitee.id, 'DECLINED')).success).toBe(true)
    expect(await prisma.notification.count({ where: { userId: invitee.id, isRead: false } })).toBe(0)
  })
  it('does not expose organizer-only kit/import metadata through the invitation list', async () => {
    await prisma.trip.update({ where: { id: tripId }, data: { plannedKit: [{ private: 'organizer only' }], importKey: 'secret-import', sourceTripId: 'private-source' } })
    await inviteUserToTrip(tripId, invitee.id, organizer.id)
    const result = await getTripInvites(invitee.id)
    expect(result.data).toHaveLength(1)
    expect(JSON.stringify(result)).not.toMatch(/organizer only|secret-import|private-source|plannedKit|importKey|sourceTripId/)
  })
  it('serializes concurrent invitations so exactly one participant and notification exist', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => inviteUserToTrip(tripId, invitee.id, member.id)))
    expect(results.filter(result => result.success)).toHaveLength(1)
    expect(results.filter(result => !result.success).every(result => /already/i.test(result.error ?? ''))).toBe(true)
    expect(await prisma.participant.count({ where: { tripId, userId: invitee.id } })).toBe(1)
    expect(await prisma.notification.count({ where: { userId: invitee.id, type: 'TRIP_INVITE' } })).toBe(1)
  })
})
