import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { prisma } from '@/lib/prisma'
import {
  createTrip,
  inviteUserToTrip,
  respondToTripInvite,
  deleteTrip,
  getTrips,
  getFriendTrips,
  canViewTrip,
} from '@/lib/services/trips'
import { cleanDatabase, createTestUser } from '@/test/db'

const baseTripData = {
  name: 'PCT Section J',
  startDate: '2026-08-01',
  endDate: '2026-08-05',
  type: 'MULTI_DAY' as const,
  difficulty: 'HARD' as const,
}

describe('trips actions', () => {
  let organizer: Awaited<ReturnType<typeof createTestUser>>
  let friend: Awaited<ReturnType<typeof createTestUser>>
  let stranger: Awaited<ReturnType<typeof createTestUser>>

  beforeEach(async () => {
    await cleanDatabase()
    organizer = await createTestUser()
    friend = await createTestUser()
    stranger = await createTestUser()
    await prisma.friendship.create({
      data: { userId: organizer.id, friendId: friend.id, status: 'ACCEPTED' },
    })
  })

  afterAll(async () => {
    await cleanDatabase()
  })

  describe('createTrip', () => {
    it('creates a trip and auto-adds organizer as ACCEPTED ORGANIZER participant', async () => {
      const result = await createTrip(organizer.id, baseTripData)
      expect(result.success).toBe(true)
      expect(result.data?.name).toBe('PCT Section J')

      const participant = await prisma.participant.findUnique({
        where: { userId_tripId: { userId: organizer.id, tripId: result.data!.id } },
      })
      expect(participant?.role).toBe('ORGANIZER')
      expect(participant?.status).toBe('ACCEPTED')
    })

    it('returns success:false when trip type is invalid', async () => {
      const result = await createTrip(organizer.id, {
        ...baseTripData,
        type: 'INVALID_TYPE' as unknown as import('@prisma/client').TripType,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('inviteUserToTrip', () => {
    it('rejects invitations to unrelated users without creating a participant or notification', async () => {
      const trip = (await createTrip(organizer.id, baseTripData)).data!
      expect((await inviteUserToTrip(trip.id, stranger.id, organizer.id)).success).toBe(false)
      expect(await prisma.participant.count({ where: { tripId: trip.id, userId: stranger.id } })).toBe(0)
      expect(await prisma.notification.count({ where: { userId: stranger.id } })).toBe(0)
    })

    it.each(['PENDING', 'BLOCKED'] as const)('rejects a %s relationship at invitation time', async status => {
      const trip = (await createTrip(organizer.id, baseTripData)).data!
      await prisma.friendship.updateMany({ data: { status } })
      expect((await inviteUserToTrip(trip.id, friend.id, organizer.id)).success).toBe(false)
      expect(await prisma.participant.count({ where: { tripId: trip.id, userId: friend.id } })).toBe(0)
      expect(await prisma.notification.count({ where: { userId: friend.id } })).toBe(0)
    })

    it('rejects a reverse block even when an accepted edge remains', async () => {
      const trip = (await createTrip(organizer.id, baseTripData)).data!
      await prisma.friendship.create({
        data: { userId: friend.id, friendId: organizer.id, status: 'BLOCKED' },
      })
      expect((await inviteUserToTrip(trip.id, friend.id, organizer.id)).success).toBe(false)
    })

    it('lets a joined member invite their own accepted friend', async () => {
      const trip = (await createTrip(organizer.id, baseTripData)).data!
      await inviteUserToTrip(trip.id, friend.id, organizer.id)
      await respondToTripInvite(trip.id, friend.id, 'ACCEPTED')
      await prisma.friendship.create({
        data: { userId: stranger.id, friendId: friend.id, status: 'ACCEPTED' },
      })
      expect((await inviteUserToTrip(trip.id, stranger.id, friend.id)).success).toBe(true)
    })

    it('creates an INVITED participant when organizer invites', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const tripId = tripResult.data!.id

      const result = await inviteUserToTrip(tripId, friend.id, organizer.id)
      expect(result.success).toBe(true)

      const participant = await prisma.participant.findUnique({
        where: { userId_tripId: { userId: friend.id, tripId } },
      })
      expect(participant?.status).toBe('INVITED')
    })

    it('blocks a non-member from inviting', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const result = await inviteUserToTrip(tripResult.data!.id, friend.id, stranger.id)
      expect(result.success).toBe(false)
      expect(result.error).toMatch(/unauthorized/i)
    })

    it('acknowledges an existing invitation without duplicating it', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const tripId = tripResult.data!.id
      await inviteUserToTrip(tripId, friend.id, organizer.id)

      const result = await inviteUserToTrip(tripId, friend.id, organizer.id)
      expect(result.success).toBe(true)
      expect(await prisma.participant.count({ where: { tripId, userId: friend.id } })).toBe(1)
      expect(await prisma.notification.count({ where: { userId: friend.id, sourceId: tripId, type: 'TRIP_INVITE' } })).toBe(1)
    })
  })

  describe('respondToTripInvite', () => {
    it('upgrades participant to ACCEPTED MEMBER on accept', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const tripId = tripResult.data!.id
      await inviteUserToTrip(tripId, friend.id, organizer.id)

      const result = await respondToTripInvite(tripId, friend.id, 'ACCEPTED')
      expect(result.success).toBe(true)

      const participant = await prisma.participant.findUnique({
        where: { userId_tripId: { userId: friend.id, tripId } },
      })
      expect(participant?.status).toBe('ACCEPTED')
      expect(participant?.role).toBe('MEMBER')
    })

    it('removes participant record on DECLINED', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const tripId = tripResult.data!.id
      await inviteUserToTrip(tripId, friend.id, organizer.id)

      await respondToTripInvite(tripId, friend.id, 'DECLINED')

      const participant = await prisma.participant.findUnique({
        where: { userId_tripId: { userId: friend.id, tripId } },
      })
      expect(participant).toBeNull()
    })
  })

  describe('getTrips', () => {
    it('keeps unaccepted invitations out of joined trips, then includes them after acceptance', async () => {
      const created = await createTrip(organizer.id, baseTripData)
      const tripId = created.data!.id
      await inviteUserToTrip(tripId, friend.id, organizer.id)
      expect((await getTrips(friend.id)).data).toEqual([])
      expect((await getTrips(organizer.id)).data?.map((trip) => trip.id)).toEqual([tripId])
      await respondToTripInvite(tripId, friend.id, 'ACCEPTED')
      expect((await getTrips(friend.id)).data?.map((trip) => trip.id)).toEqual([tripId])
    })
  })

  describe('getFriendTrips', () => {
    it('discovers accepted friends’ public and friends-only trips while keeping private trips hidden', async () => {
      const publicTrip = (await createTrip(friend.id, { ...baseTripData, visibility: 'PUBLIC' })).data!
      const sharedTrip = (await createTrip(friend.id, { ...baseTripData, visibility: 'FRIENDS_ONLY' })).data!
      await createTrip(friend.id, { ...baseTripData, visibility: 'PRIVATE' })
      expect((await getFriendTrips(organizer.id)).data?.map(trip => trip.id).sort()).toEqual([publicTrip.id, sharedTrip.id].sort())
    })

    it('does not leak a blocked organizer’s trip through a remaining accepted edge', async () => {
      const trip = (await createTrip(friend.id, { ...baseTripData, visibility: 'FRIENDS_ONLY' })).data!
      await prisma.friendship.create({
        data: { userId: friend.id, friendId: organizer.id, status: 'BLOCKED' },
      })
      expect(await canViewTrip(trip.id, organizer.id)).toBe(false)
      expect((await getFriendTrips(organizer.id)).data).toEqual([])
    })
  })

  describe('deleteTrip', () => {
    it('allows organizer to delete the trip', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const tripId = tripResult.data!.id

      const result = await deleteTrip(tripId, organizer.id)
      expect(result.success).toBe(true)

      const check = await prisma.trip.findUnique({ where: { id: tripId } })
      expect(check).toBeNull()
    })

    it('blocks non-organizer from deleting', async () => {
      const tripResult = await createTrip(organizer.id, baseTripData)
      const result = await deleteTrip(tripResult.data!.id, stranger.id)
      expect(result.success).toBe(false)
      expect(result.error).toMatch(/unauthorized/i)
    })
  })
})
