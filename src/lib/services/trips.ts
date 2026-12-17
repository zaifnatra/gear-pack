export { getTripPage, getTripInvitePage } from "./tripPages";
export type { TripPageOptions, TripInvitePageOptions } from "./tripPages";
import {
  lockImageAccounts,
  validateGearUpload,
} from "@/lib/services/gear-uploads";
export { canViewTrip } from "./tripAccess";
import { TripSchema } from "@/lib/api/schemas";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { visibleTripsWhere } from "./tripAccess";
import {
  TripType,
  Difficulty,
  TripVisibility,
  NotificationType,
} from "@prisma/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { lockFriendshipPair } from "./friendship-lock";

function tripForViewer<T extends { organizerId: string }>(
  trip: T,
  viewerId?: string,
): T {
  if (trip.organizerId === viewerId) return trip;
  const projected = { ...trip };
  for (const field of ["plannedKit", "importKey", "sourceTripId"])
    Reflect.deleteProperty(projected, field);
  return projected;
}

export type TripInput = {
  createKey?: string;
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
      return {
        success: false,
        data: undefined,
        error: parsed.error.issues[0].message,
      };
    data = parsed.data;
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return {
          success: false,
          data: undefined,
          error: "This account is being removed.",
          code: "FORBIDDEN" as const,
        };
      const fields = {
        name: data.name,
        location: data.location || null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        type: data.type,
        difficulty: data.difficulty,
        distance: data.distance ?? null,
        elevationGain: data.elevationGain ?? null,
        description: data.description || null,
        externalUrl: data.externalUrl || null,
        visibility: data.visibility || TripVisibility.FRIENDS_ONLY,
      };
      const importKey = data.createKey ? `create:${data.createKey.toLowerCase()}` : null;
      if (importKey) {
        const existing = await tx.trip.findUnique({ where: { organizerId_importKey: { organizerId: userId, importKey } } });
        if (existing) {
          const same = Object.entries(fields).every(([key, value]) => {
            const saved = existing[key as keyof typeof existing];
            return value instanceof Date ? saved instanceof Date && value.getTime() === saved.getTime() : saved === value;
          });
          return same ? { success: true as const, data: existing } : {
            success: false as const, data: undefined, error: "This creation key was already used for different trip details.", code: "CONFLICT" as const,
          };
        }
      }
      if (!(await checkRateLimit(`trip:${userId}`, 10, 60 * 60 * 1000, tx)).allowed)
        return { success: false as const, data: undefined, error: "You have created too many trips recently. Please wait before creating another.", code: "RATE_LIMITED" as const };
      const trip = await tx.trip.create({
        data: {
          organizer: { connect: { id: userId } },
          ...fields,
          importKey,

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
    });
  } catch (error) {
    console.error("Failed to create trip:", error);
    return { success: false, data: undefined, error: "Failed to create trip" };
  }
}

async function lockInvitationAccounts(
  tx: Prisma.TransactionClient,
  ids: string[],
) {
  for (const userId of [...new Set(ids)].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
}
const deletingCaller = {
  success: false as const,
  data: undefined,
  error: "This account is being removed.",
  code: "FORBIDDEN" as const,
};

export async function inviteUserToTrip(
  tripId: string,
  friendId: string,
  performerId: string,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      const trip = await tx.trip.findUnique({
        where: { id: tripId },
        select: { organizerId: true, name: true },
      });
      if (!trip)
        return {
          success: false,
          error: "Trip not found",
          code: "NOT_FOUND" as const,
        };
      await lockInvitationAccounts(tx, [
        performerId,
        friendId,
        trip.organizerId,
      ]);
      const pairs = [
        [performerId, friendId],
        [trip.organizerId, friendId],
        [trip.organizerId, performerId],
      ]
        .filter(([first, second]) => first !== second)
        .map((pair) => pair.sort());
      for (const pair of [
        ...new Map(pairs.map((pair) => [JSON.stringify(pair), pair])).values(),
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))))
        await lockFriendshipPair(tx, pair[0], pair[1]);
      const performer = await tx.participant.findUnique({
        where: { userId_tripId: { userId: performerId, tripId } },
        select: { status: true },
      });
      if (performer?.status !== "ACCEPTED")
        return {
          success: false,
          error: "Unauthorized: Join this trip before inviting others.",
          code: "FORBIDDEN" as const,
        };
      const blocked = await tx.friendship.findFirst({
        where: {
          status: "BLOCKED",
          OR: pairs.flatMap(([first, second]) => [
            { userId: first, friendId: second },
            { userId: second, friendId: first },
          ]),
        },
        select: { id: true },
      });
      if (blocked)
        return {
          success: false,
          error: "You cannot invite blocked people to this trip.",
          code: "FORBIDDEN" as const,
        };
      const friendship = await tx.friendship.findFirst({
        where: {
          status: "ACCEPTED",
          OR: [
            { userId: performerId, friendId },
            { userId: friendId, friendId: performerId },
          ],
        },
        select: { id: true },
      });
      if (performerId !== friendId && !friendship)
        return {
          success: false,
          error: "You can only invite your accepted friends to this trip.",
          code: "FORBIDDEN" as const,
        };
      if (
        await tx.accountDeletionJob.findFirst({
          where: {
            userId: { in: [performerId, friendId, trip.organizerId] },
          },
          select: { userId: true },
        })
      )
        return {
          success: false,
          error: "An account in this invitation is being removed.",
          code: "CONFLICT" as const,
        };
      const existing = await tx.participant.findUnique({
        where: { userId_tripId: { userId: friendId, tripId } },
        select: { status: true },
      });
      // A successful delivery may have lost its response. Current authorized
      // invitations and joined membership are safe to acknowledge without writes.
      if (existing?.status === "INVITED" || existing?.status === "ACCEPTED")
        return { success: true };
      if (existing)
        return {
          success: false,
          error: "This participant is no longer invited. Refresh the trip.",
          code: "CONFLICT" as const,
        };
      await tx.participant.create({
        data: { tripId, userId: friendId, role: "GUEST", status: "INVITED" },
      });
      await tx.notification.create({
        data: {
          userId: friendId,
          type: NotificationType.TRIP_INVITE,
          sourceId: tripId,
          message: `You've been invited to join the trip "${trip.name}"`,
          link: `/dashboard/trips/${tripId}`,
        },
      });
      return { success: true };
    });
  } catch (error) {
    console.error("Failed to invite user:", error);
    return {
      success: false,
      error: "Failed to invite user",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function respondToTripInvite(
  tripId: string,
  userId: string,
  status: "ACCEPTED" | "DECLINED",
) {
  try {
    if (!["ACCEPTED", "DECLINED"].includes(status))
      return { success: false, error: "Invalid response" };
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      const trip = await tx.trip.findUnique({
        where: { id: tripId },
        select: { organizerId: true },
      });
      if (!trip)
        return {
          success: false,
          error: "Invalid invitation",
          code: "NOT_FOUND" as const,
        };
      await lockInvitationAccounts(tx, [userId, trip.organizerId]);
      await lockFriendshipPair(tx, userId, trip.organizerId);
      const participant = await tx.participant.findUnique({
        where: { userId_tripId: { userId, tripId } },
        select: { status: true },
      });
      if (participant?.status !== "INVITED")
        return {
          success: false,
          error: "Invalid invitation",
          code: "CONFLICT" as const,
        };
      if (status === "ACCEPTED") {
        if (
          await tx.friendship.findFirst({
            where: {
              status: "BLOCKED",
              OR: [
                { userId, friendId: trip.organizerId },
                { userId: trip.organizerId, friendId: userId },
              ],
            },
            select: { id: true },
          })
        )
          return {
            success: false,
            error: "You cannot join a trip with a blocked organizer.",
            code: "FORBIDDEN" as const,
          };
        if (
          await tx.accountDeletionJob.findFirst({
            where: {
              userId: { in: [userId, trip.organizerId] },
            },
            select: { userId: true },
          })
        )
          return {
            success: false,
            error: "An account in this invitation is being removed.",
            code: "CONFLICT" as const,
          };
      }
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
      return { success: true };
    });
  } catch (error) {
    console.error("Failed to respond to invite:", error);
    return {
      success: false,
      error: "Failed to respond to invite",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getTripInvites(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return deletingCaller;
        const invites = await tx.participant.findMany({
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

        const deleting = new Set(
          (
            await tx.accountDeletionJob.findMany({
              where: {
                userId: {
                  in: invites.map((invite) => invite.trip.organizerId),
                },
              },
              select: { userId: true },
            })
          ).map((job) => job.userId),
        );
        return {
          success: true as const,
          error: undefined,
          data: invites
            .filter((invite) => !deleting.has(invite.trip.organizerId))
            .map((invite) => tripForViewer(invite.trip, userId)),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch (error) {
    console.error("Failed to get invites:", error);
    return {
      success: false as const,
      data: undefined,
      error: "Failed to get invites",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getTrips(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return deletingCaller;
        // Fetch trips where user is a participant
        const trips = await tx.trip.findMany({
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
        const deleting = new Set(
          (
            await tx.accountDeletionJob.findMany({
              where: {
                userId: {
                  in: trips.flatMap((trip) => [
                    trip.organizerId,
                    ...trip.participants.map((person) => person.userId),
                  ]),
                },
              },
              select: { userId: true },
            })
          ).map((job) => job.userId),
        );
        return {
          success: true as const,
          error: undefined,
          data: trips
            .filter((trip) => !deleting.has(trip.organizerId))
            .map((trip) =>
              tripForViewer(
                {
                  ...trip,
                  participants: trip.participants.filter(
                    (person) => !deleting.has(person.userId),
                  ),
                },
                userId,
              ),
            ),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch (error) {
    console.error("Failed to fetch trips:", error);
    return {
      success: false as const,
      data: undefined,
      error: "Failed to fetch trips",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getTrip(tripId: string, viewerId?: string) {
  if (!viewerId)
    return {
      success: false,
      trip: null,
      error: "Sign in to view this trip.",
      code: "UNAUTHENTICATED" as const,
    };
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId: viewerId },
            select: { id: true },
          })
        )
          return {
            success: false,
            trip: null,
            error: "This account is being removed.",
            code: "FORBIDDEN" as const,
          };
        const trip = await tx.trip.findFirst({
          where: { id: tripId, AND: [visibleTripsWhere(viewerId)] },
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
        if (
          !trip ||
          (await tx.accountDeletionJob.findUnique({
            where: { userId: trip.organizerId },
            select: { id: true },
          }))
        )
          return { success: true, trip: null };
        const deleting = new Set(
          (
            await tx.accountDeletionJob.findMany({
              where: {
                userId: {
                  in: trip.participants.map((person) => person.userId),
                },
              },
              select: { userId: true },
            })
          ).map((job) => job.userId),
        );
        return {
          success: true,
          trip: tripForViewer(
            {
              ...trip,
              participants: trip.participants.filter(
                (person) => !deleting.has(person.userId),
              ),
            },
            viewerId,
          ),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch (error) {
    console.error("Failed to fetch trip:", error);
    return {
      success: false,
      trip: null,
      error: "Could not load this trip.",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function deleteTrip(tripId: string, userId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      const trip = await tx.trip.findUnique({
        where: { id: tripId },
        select: { organizerId: true },
      });
      if (!trip || trip.organizerId !== userId)
        return { success: false, error: "Unauthorized to delete this trip" };
      const items = await tx.tripGear.findMany({
        where: { tripId },
        select: { gearId: true },
      });
      for (const { gearId } of items.sort((a, b) =>
        a.gearId.localeCompare(b.gearId),
      ))
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
      if (
        await tx.tripGear.findFirst({
          where: { tripId, handedOverAt: { not: null }, returnedAt: null },
          select: { id: true },
        })
      )
        return {
          success: false,
          error:
            "Confirm the return of borrowed gear before deleting this trip.",
        };
      // Keep the notice as history without unread badges or expired trip links.
      const destination = `/dashboard/trips/${tripId}`;
      await tx.notification.updateMany({
        where: {
          OR: [
            { sourceId: tripId, type: NotificationType.TRIP_INVITE },
            { link: destination },
            { link: { startsWith: `${destination}?` } },
            { link: { startsWith: `${destination}#` } },
            { link: { startsWith: `${destination}/` } },
          ],
        },
        data: { isRead: true, link: null },
      });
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
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return {
            success: false,
            data: undefined,
            error: "This account is being removed.",
            code: "FORBIDDEN" as const,
          };
        const eligible = await tx.$queryRaw<{ id: string }[]>`
        SELECT t.id FROM "Trip" t
        WHERE t."organizerId" <> ${userId} AND t.visibility <> 'PRIVATE'
          AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")
          AND EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'ACCEPTED'
            AND ((f."userId" = ${userId} AND f."friendId" = t."organizerId") OR (f."friendId" = ${userId} AND f."userId" = t."organizerId")))
          AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
            AND ((f."userId" = ${userId} AND f."friendId" = t."organizerId") OR (f."friendId" = ${userId} AND f."userId" = t."organizerId")))
        ORDER BY t."startDate" DESC, t.id DESC LIMIT 20
      `;
        const trips = await tx.trip.findMany({
          where: { id: { in: eligible.map((row) => row.id) } },
          include: {
            organizer: {
              select: {
                id: true,
                fullName: true,
                username: true,
                avatarUrl: true,
              },
            },
            _count: { select: { participants: true } },
          },
          orderBy: [{ startDate: "desc" }, { id: "desc" }],
          take: 20,
        });
        return {
          success: true,
          data: trips.map((trip) => tripForViewer(trip, userId)),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to get friend trips:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to get friend trips",
    };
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
  expectedImageUrl?: string | null,
) {
  const validUrl = (value: unknown) => {
    if (typeof value !== "string" || value.length > 2048) return false;
    try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
  };
  if (!validUrl(imageUrl) || (expectedImageUrl !== undefined && expectedImageUrl !== null && !validUrl(expectedImageUrl)))
    return { success: false, error: "Choose a valid image URL.", code: "BAD_REQUEST" as const };
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await lockImageAccounts(tx, userId, imageUrl)))
        return {
          success: false,
          error: "An account for this image is being deleted.",
          code: "FORBIDDEN" as const,
        };
      const trip = await tx.trip.findUnique({
        where: { id: tripId },
        select: { organizerId: true, imageUrl: true },
      });

      if (!trip || trip.organizerId !== userId) {
        return { success: false, error: "Unauthorized", code: "FORBIDDEN" as const };
      }

      const imageError = await validateGearUpload(
        tx,
        userId,
        imageUrl,
        trip.imageUrl,
        true,
      );
      if (imageError)
        return {
          success: false,
          error: imageError,
          code: "BAD_REQUEST" as const,
        };
      if (trip.imageUrl === imageUrl) return { success: true };
      if (expectedImageUrl !== undefined && trip.imageUrl !== expectedImageUrl)
        return { success: false, error: "The trip cover changed. Refresh before choosing another image.", code: "CONFLICT" as const };
      const changed = await tx.trip.updateMany({
        where: { id: tripId, organizerId: userId, ...(expectedImageUrl !== undefined ? { imageUrl: expectedImageUrl } : {}) },
        data: { imageUrl },
      });
      if (!changed.count) {
        const current = await tx.trip.findUnique({ where: { id: tripId }, select: { organizerId: true, imageUrl: true } });
        if (!current || current.organizerId !== userId)
          return { success: false, error: "Unauthorized", code: "FORBIDDEN" as const };
        if (current.imageUrl === imageUrl) return { success: true };
        return { success: false, error: "The trip cover changed. Refresh before choosing another image.", code: "CONFLICT" as const };
      }

      return { success: true };
    });
  } catch (error) {
    console.error("Failed to update trip image:", error);
    return { success: false, error: "Failed to update image" };
  }
}
