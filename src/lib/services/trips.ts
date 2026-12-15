import { validateGearUpload } from "@/lib/services/gear-uploads";
export { canViewTrip } from "./tripAccess";
import { TripSchema } from "@/lib/api/schemas";
import { prisma } from "@/lib/prisma";
import {
  TripType,
  Difficulty,
  TripVisibility,
  NotificationType,
} from "@prisma/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { areFriends, getFriends } from "./social";

function tripForViewer<T extends { organizerId: string }>(trip: T, viewerId?: string): T {
  if (trip.organizerId === viewerId) return trip;
  const projected = { ...trip };
  for (const field of ["plannedKit", "importKey", "sourceTripId"])
    Reflect.deleteProperty(projected, field);
  return projected;
}

export type TripInput = {
  name: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  startDate: string | Date;
  endDate?: string | Date;
  type: TripType;
  difficulty: Difficulty;
  distance?: number;
  elevationGain?: number;
  description?: string;
  externalUrl?: string;
  visibility?: TripVisibility;
};

export async function createTrip(userId: string, data: TripInput) {
  try {
    const serializeDate = (value: string | Date) =>
      value instanceof Date
        ? Number.isFinite(value.getTime())
          ? value.toISOString()
          : ""
        : value;
    const parsed = TripSchema.safeParse({
      ...data,
      startDate: serializeDate(data.startDate),
      endDate: data.endDate ? serializeDate(data.endDate) : undefined,
    });
    if (!parsed.success)
      return { success: false, error: parsed.error.issues[0].message };
    data = parsed.data;
    const { allowed } = await checkRateLimit(`trip:${userId}`, 10, 60 * 60 * 1000);
    if (!allowed) {
      return {
        success: false,
        error:
          "You have created too many trips recently. Please wait before creating another.",
      };
    }

    const trip = await prisma.trip.create({
      data: {
        organizer: { connect: { id: userId } },
        name: data.name,
        location: data.location || null,
        latitude: parsed.data.latitude ?? null,
        longitude: parsed.data.longitude ?? null,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        type: data.type,
        difficulty: data.difficulty,
        distance: data.distance ?? null,
        elevationGain: data.elevationGain ?? null,
        description: data.description || null,
        externalUrl: data.externalUrl || null,
        visibility: data.visibility || "FRIENDS_ONLY",

        // Add organizer as a participant automatically
        participants: {
          create: {
            userId: userId,
            role: "ORGANIZER",
            status: "ACCEPTED",
          },
        },
      },
    });
    return { success: true, data: trip };
  } catch (error) {
    console.error("Failed to create trip:", error);
    return { success: false, error: "Failed to create trip" };
  }
}

export async function inviteUserToTrip(
  tripId: string,
  friendId: string,
  performerId: string,
) {
  try {
    // Validation: Verify the person inviting is actually part of the trip
    const performerEntry = await prisma.participant.findUnique({
      where: {
        userId_tripId: {
          userId: performerId,
          tripId: tripId,
        },
      },
    });

    if (!performerEntry || performerEntry.status !== "ACCEPTED") {
      return {
        success: false,
        error:
          "Unauthorized: You must be a joined member of this trip to invite others.",
      };
    }

    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
    });

    if (!trip) {
      return { success: false, error: "Trip not found" };
    }

    if (!(await areFriends(performerId, friendId))) {
      return {
        success: false,
        error: "You can only invite your accepted friends to this trip.",
      };
    }

    // Check if already invited or joined
    const existingParticipant = await prisma.participant.findUnique({
      where: {
        userId_tripId: {
          userId: friendId,
          tripId: tripId,
        },
      },
    });

    if (existingParticipant) {
      return {
        success: false,
        error: "User is already a participant or invited",
      };
    }

    await prisma.$transaction([
      prisma.participant.create({
        data: { tripId, userId: friendId, role: "GUEST", status: "INVITED" },
      }),
      prisma.notification.create({
        data: {
          userId: friendId,
          type: NotificationType.TRIP_INVITE,
          sourceId: tripId,
          message: `You've been invited to join the trip "${trip.name}"`,
          link: `/dashboard/trips/${tripId}`,
        },
      }),
    ]);

    return { success: true };
  } catch (error) {
    console.error("Failed to invite user:", error);
    return { success: false, error: "Failed to invite user" };
  }
}

export async function respondToTripInvite(
  tripId: string,
  userId: string,
  status: "ACCEPTED" | "DECLINED",
) {
  try {
    const participant = await prisma.participant.findUnique({
      where: {
        userId_tripId: {
          userId: userId,
          tripId: tripId,
        },
      },
    });

    if (!participant || participant.status !== "INVITED") {
      return { success: false, error: "Invalid invitation" };
    }

    if (!["ACCEPTED", "DECLINED"].includes(status))
      return { success: false, error: "Invalid response" };
    await prisma.$transaction(async (tx) => {
      if (status === "DECLINED")
        await tx.participant.delete({
          where: { userId_tripId: { userId, tripId }, status: "INVITED" },
        });
      else {
        const joined = await tx.participant.update({
          where: { userId_tripId: { userId, tripId }, status: "INVITED" },
          data: { status: "ACCEPTED", role: "MEMBER" },
          include: { trip: { include: { conversation: true } }, user: true },
        });
        if (joined.trip.conversation)
          await tx.conversationParticipant.upsert({
            where: {
              userId_conversationId: {
                userId,
                conversationId: joined.trip.conversation.id,
              },
            },
            create: { userId, conversationId: joined.trip.conversation.id },
            update: { isArchived: false },
          });
        if (joined.trip.organizerId !== userId)
          await tx.notification.create({
            data: {
              userId: joined.trip.organizerId,
              type: NotificationType.SYSTEM,
              sourceId: tripId,
              message: `${joined.user.fullName || joined.user.username} joined your trip "${joined.trip.name}"`,
              link: `/dashboard/trips/${tripId}`,
            },
          });
      }
      await tx.notification.updateMany({
        where: { userId, type: NotificationType.TRIP_INVITE, sourceId: tripId },
        data: { isRead: true },
      });
    });

    return { success: true };
  } catch (error) {
    console.error("Failed to respond to invite:", error);
    return { success: false, error: "Failed to respond to invite" };
  }
}

export async function getTripInvites(userId: string) {
  try {
    const invites = await prisma.participant.findMany({
      where: {
        userId: userId,
        status: "INVITED",
      },
      include: {
        trip: {
          include: {
            organizer: {
              select: { fullName: true, username: true, avatarUrl: true },
            },
          },
        },
      },
      orderBy: {
        joinedAt: "desc",
      },
    });

    return { success: true, data: invites.map((i) => i.trip) };
  } catch (error) {
    console.error("Failed to get invites:", error);
    return { success: false, error: "Failed to get invites" };
  }
}

export async function getTrips(userId: string) {
  try {
    // Fetch trips where user is a participant
    const trips = await prisma.trip.findMany({
      where: {
        participants: {
          some: { userId: userId, status: "ACCEPTED" },
        },
      },
      include: {
        participants: {
          where: { status: "ACCEPTED" },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                username: true,
                avatarUrl: true,
              },
            },
          },
        },
        _count: {
          select: { gearList: true },
        },
      },
      orderBy: {
        startDate: "asc", // Upcoming first
      },
    });
    return { success: true, data: trips.map(trip => tripForViewer(trip, userId)) };
  } catch (error) {
    console.error("Failed to fetch trips:", error);
    return { success: false, error: "Failed to fetch trips" };
  }
}

export async function getTrip(tripId: string, viewerId?: string) {
  try {
    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
      include: {
        participants: {
          where: viewerId
            ? {
                OR: [
                  { status: "ACCEPTED" },
                  { userId: viewerId },
                  { trip: { organizerId: viewerId } },
                ],
              }
            : { status: "ACCEPTED" },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
                username: true,
              },
            },
          },
        },
        organizer: {
          select: { id: true, fullName: true, avatarUrl: true },
        },
      },
    });
    return { success: true, trip: trip ? tripForViewer(trip, viewerId) : null };
  } catch (error) {
    console.error("Failed to fetch trip:", error);
    return { success: false, trip: null, error: "Could not load this trip." };
  }
}

export async function deleteTrip(tripId: string, userId: string) {
  try {
    return await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      const trip = await tx.trip.findUnique({ where: { id: tripId }, select: { organizerId: true } });
      if (!trip || trip.organizerId !== userId)
        return { success: false, error: "Unauthorized to delete this trip" };
      const items = await tx.tripGear.findMany({ where: { tripId }, select: { gearId: true } });
      for (const { gearId } of items.sort((a, b) => a.gearId.localeCompare(b.gearId)))
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
      if (await tx.tripGear.findFirst({ where: { tripId, handedOverAt: { not: null }, returnedAt: null }, select: { id: true } }))
        return { success: false, error: "Confirm the return of borrowed gear before deleting this trip." };
      await tx.trip.delete({ where: { id: tripId } });
      return { success: true };
    });
  } catch (error) {
    console.error("Failed to delete trip:", error);
    return { success: false, error: "Failed to delete trip" };
  }
}

export async function getFriendTrips(userId: string) {
  try {
    // Use the same either-direction block rule as friends' closet access.
    const friends = await getFriends(userId);
    if (!friends.success || !friends.data)
      return { success: false, error: "Failed to get friend trips" };
    const friendIds = friends.data.map((friend) => friend.id);

    if (friendIds.length === 0) {
      return { success: true, data: [] };
    }

    // 2. Get trips organized by friends that are not PRIVATE
    const trips = await prisma.trip.findMany({
      where: {
        organizerId: { in: friendIds },
        visibility: { not: "PRIVATE" },
      },
      include: {
        organizer: {
          select: { id: true, fullName: true, username: true, avatarUrl: true },
        },
        _count: {
          select: { participants: true },
        },
      },
      orderBy: {
        startDate: "desc", // Most recent created/starting
      },
      take: 20,
    });

    return { success: true, data: trips.map(trip => tripForViewer(trip, userId)) };
  } catch (error) {
    console.error("Failed to get friend trips:", error);
    return { success: false, error: "Failed to get friend trips" };
  }
}

/**
 * Membership guard used by the API layer: verifies the user is an accepted
 * participant of the trip before allowing trip-scoped mutations.
 */
export async function isTripParticipant(tripId: string, userId: string) {
  const participant = await prisma.participant.findUnique({
    where: {
      userId_tripId: { userId, tripId },
    },
    select: { status: true },
  });

  return !!participant && participant.status === "ACCEPTED";
}

export async function updateTripImage(
  tripId: string,
  imageUrl: string,
  userId: string,
) {
  try {
    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
      select: { organizerId: true, imageUrl: true },
    });

    if (!trip || trip.organizerId !== userId) {
      return { success: false, error: "Unauthorized" };
    }

    return await prisma.$transaction(async tx => {
      const imageError = await validateGearUpload(tx, userId, imageUrl, trip.imageUrl, true);
      if (imageError) return { success: false, error: imageError, code: "BAD_REQUEST" as const };
      await tx.trip.update({
        where: { id: tripId },
        data: { imageUrl },
      });

      return { success: true };
    });
  } catch (error) {
    console.error("Failed to update trip image:", error);
    return { success: false, error: "Failed to update image" };
  }
}
