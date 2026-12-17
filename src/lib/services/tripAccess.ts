import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export function visibleTripsWhere(userId: string): Prisma.TripWhereInput {
  return {
    OR: [
      { organizerId: userId },
      {
        participants: {
          some: { userId, status: { in: ["ACCEPTED", "INVITED"] } },
        },
      },
      {
        // Evaluate access in the trip query, without loading the caller's friendship graph.
        organizer: {
          sentRequests: { none: { friendId: userId, status: "BLOCKED" } },
          receivedRequests: { none: { userId, status: "BLOCKED" } },
        },
        OR: [
          { visibility: "PUBLIC" },
          {
            visibility: "FRIENDS_ONLY",
            organizer: {
              OR: [
                {
                  sentRequests: {
                    some: { friendId: userId, status: "ACCEPTED" },
                  },
                },
                { receivedRequests: { some: { userId, status: "ACCEPTED" } } },
              ],
            },
          },
        ],
      },
    ],
  };
}

export async function canViewTrip(tripId: string, userId: string) {
  return (
    (await prisma.trip.count({
      where: { id: tripId, AND: [visibleTripsWhere(userId)] },
    })) > 0
  );
}
