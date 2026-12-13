import { isTripParticipant } from './trips'
import { prisma } from '@/lib/prisma'

export async function getTripGear(tripId: string) {
  try {
    const gear = await prisma.tripGear.findMany({
      where: { tripId },
      include: {
        gear: {
          include: { category: true },
        },
        carrier: {
          select: { id: true, fullName: true, avatarUrl: true, username: true },
        },
      },
      orderBy: {
        gear: {
          name: 'asc',
        },
      },
    })
    return { success: true, data: gear }
  } catch (error) {
    console.error('Failed to fetch trip gear:', error)
    return { success: false, error: 'Failed to fetch trip gear' }
  }
}

export async function addGearToTrip(
  tripId: string,
  gearId: string,
  userId: string,
  isShared: boolean = false,
) {
  try {
    if (!(await isTripParticipant(tripId, userId)))
      return { success: false, error: 'Join this trip before adding gear.' }
    const owned = await prisma.gearItem.findFirst({
      where: { id: gearId, userId },
      select: { id: true },
    })
    if (!owned) return { success: false, error: 'You can only add gear from your own closet.' }
    return await prisma.$transaction(async (tx) => {
      // Serialize additions for this trip so simultaneous requests cannot duplicate gear.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`
      const existing = await tx.tripGear.findFirst({ where: { tripId, gearId } })
      if (existing) return { success: false, error: 'Item already added to trip' }
      const tripGear = await tx.tripGear.create({
        data: { tripId, gearId, isShared, carriedById: userId, quantity: 1, isPacked: false },
      })
      return { success: true, data: tripGear }
    })
  } catch (error) {
    console.error('Failed to add gear to trip:', error)
    return { success: false, error: 'Failed to add gear to trip' }
  }
}

export async function togglePacked(tripGearId: string, isPacked: boolean) {
  try {
    await prisma.tripGear.update({
      where: { id: tripGearId },
      data: { isPacked },
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to update packed status:', error)
    return { success: false, error: 'Failed to update status' }
  }
}

export async function removeGearFromTrip(tripGearId: string) {
  try {
    const item = await prisma.tripGear.delete({
      where: { id: tripGearId },
      select: { tripId: true },
    })

    return { success: true, tripId: item.tripId }
  } catch (error) {
    console.error('Failed to remove gear:', error)
    return { success: false, error: 'Failed to remove gear' }
  }
}

export async function addMultipleGearToTrip(
  tripId: string,
  gearIds: string[],
  userId: string,
  isShared: boolean = false,
): Promise<{ success: boolean; error?: string; count?: number; message?: string }> {
  try {
    if (!(await isTripParticipant(tripId, userId)))
      return { success: false, error: 'Join this trip before adding gear.' }
    gearIds = [...new Set(gearIds)]
    const ownedCount = await prisma.gearItem.count({ where: { id: { in: gearIds }, userId } })
    if (ownedCount !== gearIds.length)
      return { success: false, error: 'You can only add gear from your own closet.' }
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`
      const existing = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: gearIds } },
        select: { gearId: true },
      })
      const existingIds = new Set(existing.map((item) => item.gearId))
      const newIds = gearIds.filter((id) => !existingIds.has(id))
      if (!newIds.length)
        return { success: true, count: 0, message: 'All selected items were already in the trip.' }
      const result = await tx.tripGear.createMany({
        data: newIds.map((gearId) => ({
          tripId,
          gearId,
          isShared,
          carriedById: userId,
          quantity: 1,
          isPacked: false,
        })),
      })
      return { success: true, count: result.count }
    })
  } catch (error) {
    console.error('Failed to add multiple gear:', error)
    return { success: false, error: 'Failed to add items' }
  }
}

/**
 * Ownership guard used by the API layer: verifies a trip-gear row belongs to
 * a trip the user has joined before allowing mutations.
 */
export async function isTripGearAccessible(tripGearId: string, userId: string) {
  const item = await prisma.tripGear.findUnique({
    where: { id: tripGearId },
    select: {
      trip: {
        select: {
          participants: { where: { userId, status: 'ACCEPTED' }, select: { userId: true } },
        },
      },
    },
  })

  return !!item && item.trip.participants.length > 0
}
