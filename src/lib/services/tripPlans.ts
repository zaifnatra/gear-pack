import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { TripSchema } from "@/lib/api/schemas";
import { checkRateLimit } from "@/lib/rate-limit";
import { addGearPlanToTrip } from "./tripGear";
import { lockFriendshipPair } from "./friendship-lock";
import type { ServiceErrorCode } from "@/lib/api/respond";

const id = z.string().uuid();
const kitSchema = z
  .array(
    z
      .object({
        gearId: id,
        ownerId: id,
        quantity: z.number().int().min(1).max(100),
        isShared: z.boolean(),
      })
      .strict(),
  )
  .max(100);
export const ReviewedTripSchema = z
  .object({
    importKey: id,
    trip: TripSchema.transform(value => {
      const trip = { ...value };
      delete trip.createKey;
      return trip;
    }),
    friendIds: z.array(id).max(50).default([]),
    gearIds: z.array(id).max(100).default([]),
    sourceTripId: id.optional(),
  })
  .strict()
  .refine(
    (input) =>
      new Set(input.friendIds).size === input.friendIds.length &&
      new Set(input.gearIds).size === input.gearIds.length,
    "Choose each friend and item only once.",
  );
export type ReviewedTripInput = z.infer<typeof ReviewedTripSchema>;
export type PlanItem = {
  gearId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  quantity: number;
  isShared: boolean;
  joined: boolean;
};
const identity = {
  id: true,
  username: true,
  fullName: true,
  avatarUrl: true,
} as const;
const fail = (error: string, code: ServiceErrorCode = "BAD_REQUEST") => ({
  success: false as const,
  error,
  code,
});
type Tx = Prisma.TransactionClient;

async function acceptedFriends(tx: Tx, userId: string) {
  const relationships = await tx.friendship.findMany({
    where: { OR: [{ userId }, { friendId: userId }] },
    select: { userId: true, friendId: true, status: true },
  });
  const otherId = (r: (typeof relationships)[number]) =>
    r.userId === userId ? r.friendId : r.userId;
  const blocked = new Set(
    relationships.filter((r) => r.status === "BLOCKED").map(otherId),
  );
  const ids = relationships
    .filter((r) => r.status === "ACCEPTED")
    .map(otherId)
    .filter((other) => !blocked.has(other));
  const deleting = new Set(
    (
      await tx.accountDeletionJob.findMany({
        where: { userId: { in: ids } },
        select: { userId: true },
      })
    ).map((job) => job.userId),
  );
  return tx.user.findMany({
    where: {
      id: { in: [...new Set(ids)].filter((other) => !deleting.has(other)) },
    },
    select: identity,
    orderBy: { username: "asc" },
  });
}
async function sourceRows(
  tx: Tx,
  sourceTripId: string,
  userId: string,
  friendIds: string[],
) {
  const source = await tx.trip.findFirst({
    where: {
      id: sourceTripId,
      participants: { some: { userId, status: "ACCEPTED" } },
    },
    select: { id: true, name: true, organizerId: true },
  });
  if (
    !source ||
    (await tx.accountDeletionJob.findUnique({
      where: { userId: source.organizerId },
      select: { id: true },
    }))
  )
    return null;
  const rows = await tx.tripGear.findMany({
    where: {
      tripId: sourceTripId,
      ownerApproval: "ACCEPTED",
      carrierAcceptance: "ACCEPTED",
      gear: { userId: { in: [userId, ...friendIds] } },
    },
    select: {
      gearId: true,
      quantity: true,
      isShared: true,
      gear: {
        select: { name: true, userId: true, user: { select: identity } },
      },
    },
  });
  return { source: { id: source.id, name: source.name }, rows };
}
async function eligibleItems(
  tx: Tx,
  ids: string[],
  userId: string,
  friends: string[],
) {
  return tx.gearItem.findMany({
    where: {
      id: { in: ids },
      userId: { in: [userId, ...friends] },
      condition: { not: "RETIRED" },
      OR: [
        { marketplaceListing: { is: null } },
        { marketplaceListing: { is: { status: "WITHDRAWN" } } },
      ],
    },
    select: { id: true, name: true, userId: true, user: { select: identity } },
  });
}

/** Review data excludes private closet fields and requires actual membership for source kits. */
export async function getTripPlanContext(
  userId: string,
  sourceTripId?: string,
  kitTripId?: string,
) {
  if (
    (sourceTripId && !id.safeParse(sourceTripId).success) ||
    (kitTripId && !id.safeParse(kitTripId).success) ||
    (sourceTripId && kitTripId)
  )
    return fail("Choose a valid trip.");
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return fail("This account is being removed.", "FORBIDDEN");
        const friends = await acceptedFriends(tx, userId);
        const friendIds = friends.map((friend) => friend.id);
        if (kitTripId) {
          const trip = await tx.trip.findFirst({
            where: { id: kitTripId, organizerId: userId },
            select: {
              id: true,
              name: true,
              plannedKit: true,
              participants: {
                where: { status: "ACCEPTED" },
                select: { userId: true },
              },
            },
          });
          if (!trip)
            return fail("Only the organizer can review this kit.", "FORBIDDEN");
          const parsed = kitSchema.safeParse(trip.plannedKit ?? []);
          if (!parsed.success) return fail("This kit could not be loaded.");
          const gear = await eligibleItems(
            tx,
            parsed.data.map((item) => item.gearId),
            userId,
            friendIds,
          );
          const joined = new Set(
            trip.participants.map((person) => person.userId),
          );
          const items: PlanItem[] = parsed.data.flatMap((item) => {
            const current = gear.find(
              (row) => row.id === item.gearId && row.userId === item.ownerId,
            );
            return current
              ? [
                  {
                    ...item,
                    name: current.name,
                    ownerName: current.user.fullName || current.user.username,
                    joined: joined.has(current.userId),
                  },
                ]
              : [];
          });
          return {
            success: true as const,
            actorId: userId,
            mode: "kit" as const,
            source: { id: trip.id, name: trip.name },
            friends,
            items,
          };
        }
        if (sourceTripId) {
          const source = await sourceRows(tx, sourceTripId, userId, friendIds);
          if (!source)
            return fail(
              "Join the source trip before reusing its kit.",
              "FORBIDDEN",
            );
          const gear = await eligibleItems(
            tx,
            source.rows.map((item) => item.gearId),
            userId,
            friendIds,
          );
          const sourceCrew = await tx.participant.findMany({
            where: {
              tripId: sourceTripId,
              userId: { in: friendIds },
              status: "ACCEPTED",
            },
            select: { userId: true },
          });
          const crewIds = new Set(sourceCrew.map((person) => person.userId));
          const items: PlanItem[] = source.rows.flatMap((item) => {
            const current = gear.find((row) => row.id === item.gearId);
            return current
              ? [
                  {
                    gearId: current.id,
                    ownerId: current.userId,
                    ownerName: current.user.fullName || current.user.username,
                    name: current.name,
                    quantity: item.quantity,
                    isShared: item.isShared,
                    joined: current.userId === userId,
                  },
                ]
              : [];
          });
          return {
            success: true as const,
            actorId: userId,
            mode: "reuse" as const,
            source: source.source,
            friends: friends.filter((friend) => crewIds.has(friend.id)),
            items,
          };
        }
        const gear = await tx.gearItem.findMany({
          where: {
            userId,
            condition: { not: "RETIRED" },
            OR: [
              { marketplaceListing: { is: null } },
              { marketplaceListing: { is: { status: "WITHDRAWN" } } },
            ],
          },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 100,
        });
        return {
          success: true as const,
          actorId: userId,
          mode: "demo" as const,
          source: null,
          friends,
          items: gear.map((row) => ({
            gearId: row.id,
            name: row.name,
            ownerId: userId,
            ownerName: "You",
            quantity: 1,
            isShared: true,
            joined: true,
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch {
    return fail(
      "Could not load your trip review. Please try again.",
      "UNAVAILABLE",
    );
  }
}

/** Reviewed items and fresh invitations are saved together; retries never duplicate the trip. */
export async function createReviewedTrip(userId: string, input: unknown) {
  const parsed = ReviewedTripSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const data = parsed.data;
  try {
    const previous = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return { denied: true as const };
      const trip = await tx.trip.findUnique({
        where: {
          organizerId_importKey: {
            organizerId: userId,
            importKey: data.importKey,
          },
        },
        select: { id: true },
      });
      return { denied: false as const, trip };
    });
    if (previous.denied)
      return fail("This account is being removed.", "FORBIDDEN");
    if (previous.trip)
      return { success: true as const, tripId: previous.trip.id };
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`trip-import:${userId}:${data.importKey}`}, 0))`;
      const sourceAccount = data.sourceTripId
        ? await tx.trip.findUnique({ where: { id: data.sourceTripId }, select: { organizerId: true } })
        : null;
      for (const accountId of [...new Set([userId, ...data.friendIds, ...(sourceAccount ? [sourceAccount.organizerId] : [])])].sort())
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${accountId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return fail("This account is being removed.", "FORBIDDEN");
      const existing = await tx.trip.findUnique({
        where: {
          organizerId_importKey: {
            organizerId: userId,
            importKey: data.importKey,
          },
        },
        select: { id: true },
      });
      if (existing) return { success: true as const, tripId: existing.id };
      const today = new Date().toISOString().slice(0, 10);
      if (Date.parse(data.trip.startDate) < Date.parse(today))
        return fail("Choose a new trip date from today onward.");
      // Match deletion and marketplace ordering: accounts, then gear, then friendships.
      // Wait for gear before checking friendship. Hold each selected friendship
      // through commit so a block cannot land between validation and invitations.
      for (const gearId of [...data.gearIds].sort())
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
      for (const friendId of [...data.friendIds].sort((a, b) =>
        JSON.stringify([userId, a].sort()).localeCompare(
          JSON.stringify([userId, b].sort()),
        ),
      ))
        await lockFriendshipPair(tx, userId, friendId);
      if (
        await tx.accountDeletionJob.findFirst({
          where: {
            userId: { in: [userId, ...data.friendIds] },
          },
          select: { userId: true },
        })
      )
        return fail(
          "An account in this crew is being removed. Review your friends.",
        );
      const friends = await acceptedFriends(tx, userId);
      const friendIds = friends.map((friend) => friend.id);
      if (data.friendIds.some((friend) => !friendIds.includes(friend)))
        return fail("Invite only your current accepted friends.");
      const source = data.sourceTripId
        ? await sourceRows(tx, data.sourceTripId, userId, friendIds)
        : null;
      if (data.sourceTripId && !source)
        return fail(
          "Join the source trip before reusing its kit.",
          "FORBIDDEN",
        );
      if (
        source &&
        data.gearIds.some(
          (gearId) => !source.rows.some((row) => row.gearId === gearId),
        )
      )
        return fail("Choose confirmed, accessible items from the source kit.");
      const gear = await eligibleItems(
        tx,
        data.gearIds,
        userId,
        source ? data.friendIds : [],
      );
      if (gear.length !== data.gearIds.length)
        return fail(
          "Some gear is no longer available in the selected closets. Review your choices.",
        );
      const ownGearIds = gear
        .filter((row) => row.userId === userId)
        .map((row) => row.id);
      const start = new Date(
        new Date(data.trip.startDate).toISOString().slice(0, 10),
      );
      const end = new Date(
        new Date(data.trip.endDate ?? data.trip.startDate)
          .toISOString()
          .slice(0, 10),
      );
      end.setUTCHours(23, 59, 59, 999);
      if (
        ownGearIds.length &&
        (await tx.tripGear.findFirst({
          where: {
            gearId: { in: ownGearIds },
            returnedAt: null,
            ownerApproval: "ACCEPTED",
            carrierAcceptance: "ACCEPTED",
            OR: [
              { handedOverAt: { not: null } },
              {
                trip: {
                  startDate: { lte: end },
                  OR: [
                    { endDate: { gte: start } },
                    { endDate: null, startDate: { gte: start } },
                  ],
                },
              },
            ],
          },
          select: { id: true },
        }))
      )
        return fail(
          "Some gear is already committed or still out on loan. Choose other gear or dates.",
        );
      const selected = gear.map((row) => ({
        gearId: row.id,
        ownerId: row.userId,
        quantity:
          source?.rows.find((item) => item.gearId === row.id)?.quantity ?? 1,
        isShared:
          source?.rows.find((item) => item.gearId === row.id)?.isShared ?? true,
      }));
      const pending = selected.filter((row) => row.ownerId !== userId);
      if (!(await checkRateLimit(`trip:${userId}`, 10, 60 * 60 * 1000, tx)).allowed)
        return fail(
          "You have created too many trips recently. Please try later.",
          "RATE_LIMITED",
        );
      const trip = await tx.trip.create({
        data: {
          ...data.trip,
          startDate: new Date(data.trip.startDate),
          endDate: data.trip.endDate ? new Date(data.trip.endDate) : null,
          organizerId: userId,
          importKey: data.importKey,
          sourceTripId: data.sourceTripId ?? null,
          plannedKit: pending,
          participants: {
            create: [
              { userId, role: "ORGANIZER", status: "ACCEPTED" },
              ...data.friendIds.map((friend) => ({
                userId: friend,
                role: "GUEST" as const,
                status: "INVITED" as const,
              })),
            ],
          },
          gearList: {
            create: selected
              .filter((row) => row.ownerId === userId)
              .map((row) => ({
                gearId: row.gearId,
                quantity: row.quantity,
                isShared: row.isShared,
                carriedById: userId,
                isPacked: false,
                ownerApproval: "ACCEPTED",
                carrierAcceptance: "ACCEPTED",
              })),
          },
        },
        select: { id: true, name: true },
      });
      if (data.friendIds.length)
        await tx.notification.createMany({
          data: data.friendIds.map((friend) => ({
            userId: friend,
            type: "TRIP_INVITE",
            sourceId: trip.id,
            message: `You've been invited to join "${trip.name}"`,
            link: `/dashboard/trips/${trip.id}`,
          })),
        });
      return { success: true as const, tripId: trip.id };
    });
  } catch {
    return fail(
      "Could not save the reviewed trip. Please try again; your review is retained.",
      "UNAVAILABLE",
    );
  }
}

export async function applyPlannedKit(
  userId: string,
  tripId: string,
  gearIds: string[],
) {
  if (
    !id.safeParse(tripId).success ||
    !z.array(id).min(1).max(100).safeParse(gearIds).success ||
    new Set(gearIds).size !== gearIds.length
  )
    return fail("Choose kit items to propose.");
  try {
    if (
      await prisma.accountDeletionJob.findUnique({
        where: { userId },
        select: { id: true },
      })
    )
      return fail("This account is being removed.", "FORBIDDEN");
    const trip = await prisma.trip.findFirst({
      where: { id: tripId, organizerId: userId },
      select: {
        plannedKit: true,
        gearList: {
          where: { gearId: { in: gearIds } },
          select: { gearId: true },
        },
      },
    });
    if (!trip)
      return fail("Only the organizer can review this kit.", "FORBIDDEN");
    const parsed = kitSchema.safeParse(trip.plannedKit ?? []);
    if (!parsed.success) return fail("This kit could not be loaded.");
    const applied = new Set(trip.gearList.map((item) => item.gearId));
    const items = parsed.data.filter(
      (item) => gearIds.includes(item.gearId) && !applied.has(item.gearId),
    );
    if (
      gearIds.some(
        (gearId) =>
          !applied.has(gearId) && !items.some((item) => item.gearId === gearId),
      )
    )
      return fail("Choose items from this proposed kit.");
    if (items.length) {
      const review = await getTripPlanContext(userId, undefined, tripId);
      if (!review.success) return fail(review.error, review.code);
      // A concurrent submission may already have applied and removed references
      // after the first read. Treat those rows as completed without re-proposing.
      const currentRows = await prisma.tripGear.findMany({
        where: { tripId, gearId: { in: items.map((item) => item.gearId) } },
        select: { gearId: true },
      });
      const currentIds = new Set(currentRows.map((item) => item.gearId));
      const additions = items.filter((item) => !currentIds.has(item.gearId));
      if (
        additions.some(
          (item) =>
            !review.items.some(
              (current) =>
                current.gearId === item.gearId &&
                current.ownerId === item.ownerId &&
                current.joined,
            ),
        )
      )
        return fail(
          "These friends must join and their gear must still be available before it can be proposed.",
        );
      if (additions.length) {
        const result = await addGearPlanToTrip(userId, {
          tripId,
          gearItems: additions.map((item) => ({
            gearId: item.gearId,
            quantity: item.quantity,
            isShared: true,
            carriedById: item.ownerId,
          })),
        });
        if (!result.success)
          return fail(
            result.error ||
              "These friends must join before their gear can be proposed.",
            result.error === "Failed to add gear plan."
              ? "UNAVAILABLE"
              : "BAD_REQUEST",
          );
      }
    }
    // Remove only applied references; concurrent reviews preserve other proposals.
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return fail("This account is being removed.", "FORBIDDEN");
      const current = await tx.trip.findFirst({
        where: { id: tripId, organizerId: userId },
        select: { id: true },
      });
      if (!current)
        return fail("Only the organizer can review this kit.", "FORBIDDEN");
      const present = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: gearIds } }, select: { gearId: true },
      });
      const presentIds = present.map(item => item.gearId);
      if (presentIds.length)
        await tx.$executeRaw`UPDATE "Trip" SET "plannedKit" = COALESCE((SELECT jsonb_agg(item) FROM jsonb_array_elements(COALESCE("plannedKit", '[]'::jsonb)) item WHERE NOT (item->>'gearId' IN (${Prisma.join(presentIds)}))), '[]'::jsonb) WHERE id = ${tripId} AND "organizerId" = ${userId}`;
      if (presentIds.length !== gearIds.length)
        return fail("Some proposed gear was removed. Its kit choices are retained; review and try again.", "CONFLICT");
      return { success: true as const, tripId };
    });
  } catch {
    return fail(
      "Could not finish proposing the kit. Please retry; existing gear is kept.",
      "UNAVAILABLE",
    );
  }
}
