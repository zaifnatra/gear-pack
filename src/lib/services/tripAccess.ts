import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

export async function visibleTripsWhere(userId: string): Promise<Prisma.TripWhereInput> {
  const relationships = await prisma.friendship.findMany({
    where: { OR: [{ userId }, { friendId: userId }] },
    select: { userId: true, friendId: true, status: true },
  })
  const otherId = (edge: (typeof relationships)[number]) =>
    edge.userId === userId ? edge.friendId : edge.userId
  const friends = relationships.filter((edge) => edge.status === 'ACCEPTED').map(otherId)
  const blocked = relationships.filter((edge) => edge.status === 'BLOCKED').map(otherId)
  return {
    OR: [
      { organizerId: userId },
      { participants: { some: { userId, status: { in: ['ACCEPTED', 'INVITED'] } } } },
      {
        organizerId: { notIn: blocked },
        OR: [
          { visibility: 'PUBLIC' },
          { visibility: 'FRIENDS_ONLY', organizerId: { in: friends } },
        ],
      },
    ],
  }
}

export async function canViewTrip(tripId: string, userId: string) {
  return (
    (await prisma.trip.count({ where: { id: tripId, AND: [await visibleTripsWhere(userId)] } })) > 0
  )
}
