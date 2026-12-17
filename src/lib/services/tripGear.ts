import { prisma } from "@/lib/prisma";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { lockFriendshipPair } from "./friendship-lock";

const IdSchema = z.string().min(1).max(100);
const UpdateSchema = z
  .object({
    quantity: z.number().int().min(1).max(100).optional(),
    carriedById: IdSchema.optional(),
    isPacked: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Choose a change.");
export type TripGearUpdate = z.infer<typeof UpdateSchema>;
export const GearCommitmentSchema = z.enum([
  "OWNER_ACCEPT",
  "OWNER_DECLINE",
  "CARRIER_ACCEPT",
  "CARRIER_DECLINE",
  "OWNER_HANDOFF",
  "REQUEST_RETURN",
  "CONFIRM_RETURN",
]);
export type GearCommitmentAction = z.infer<typeof GearCommitmentSchema>;
type GearMutationResult = {
  success: boolean;
  error?: string;
  data?: Prisma.TripGearGetPayload<Record<string, never>>;
  tripId?: string;
};

const detailInclude = {
  gear: { select: { id: true, name: true, userId: true } },
  trip: {
    select: {
      id: true,
      name: true,
      organizerId: true,
      startDate: true,
      endDate: true,
    },
  },
} satisfies Prisma.TripGearInclude;
type CommitmentRow = Prisma.TripGearGetPayload<{
  include: typeof detailInclude;
}>;
const initialApprovals = (
  actorId: string,
  ownerId: string,
  carrierId: string,
) => ({
  ownerApproval:
    actorId === ownerId ? ("ACCEPTED" as const) : ("PENDING" as const),
  carrierAcceptance:
    actorId === carrierId ? ("ACCEPTED" as const) : ("PENDING" as const),
});

async function blockedPairs(
  tx: Prisma.TransactionClient,
  pairs: [string, string][],
) {
  const pairsToLock = [
    ...new Map(
      pairs
        .filter(([a, b]) => a !== b)
        .map((pair) => {
          const sorted = [...pair].sort();
          return [JSON.stringify(sorted), sorted] as const;
        }),
    ).entries(),
  ].sort(([a], [b]) => a.localeCompare(b));
  for (const [, pair] of pairsToLock)
    await lockFriendshipPair(tx, pair[0], pair[1]);
  const filters = pairs
    .filter(([a, b]) => a !== b)
    .flatMap(([a, b]) => [
      { userId: a, friendId: b },
      { userId: b, friendId: a },
    ]);
  return (
    filters.length > 0 &&
    !!(await tx.friendship.findFirst({
      where: { status: "BLOCKED", OR: filters },
      select: { id: true },
    }))
  );
}

async function fullyJoined(
  tx: Prisma.TransactionClient,
  tripId: string,
  ids: string[],
) {
  const users = [...new Set(ids)];
  return (
    (await tx.participant.count({
      where: { tripId, status: "ACCEPTED", userId: { in: users } },
    })) === users.length
  );
}

async function accountsActive(tx: Prisma.TransactionClient, ids: string[]) {
  return !(await tx.accountDeletionJob.findFirst({
    where: {
      userId: { in: [...new Set(ids)] },
    },
    select: { userId: true },
  }));
}

async function activeProposalAccounts(
  tx: Prisma.TransactionClient,
  tripId: string,
  ids: string[],
) {
  const trip = await tx.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { organizerId: true },
  });
  return accountsActive(tx, [...ids, trip.organizerId]);
}

async function conflictingCommitment(
  tx: Prisma.TransactionClient,
  tripId: string,
  gearId: string | string[],
  rowId?: string,
) {
  const trip = await tx.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { startDate: true, endDate: true },
  });
  const start = new Date(trip.startDate.toISOString().slice(0, 10));
  const end = new Date(
    new Date(
      (trip.endDate ?? trip.startDate).toISOString().slice(0, 10),
    ).getTime() + 86_399_999,
  );
  return !!(await tx.tripGear.findFirst({
    where: {
      gearId: { in: Array.isArray(gearId) ? gearId : [gearId] },
      ...(rowId ? { id: { not: rowId } } : {}),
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
  }));
}

async function notifyChange(
  tx: Prisma.TransactionClient,
  row: CommitmentRow,
  actorId: string,
  detail: string,
) {
  const recipients = [
    ...new Set(
      [row.trip.organizerId, row.gear.userId, row.carriedById].filter(
        (id): id is string => !!id && id !== actorId,
      ),
    ),
  ];
  // Physical returns may proceed with deleting counterparties. Their account
  // locks are already held, but they must not receive new private notices.
  const deleting = new Set((await tx.accountDeletionJob.findMany({
    where: { userId: { in: recipients } }, select: { userId: true },
  })).map(job => job.userId));
  const activeRecipients = recipients.filter(userId => !deleting.has(userId));
  if (activeRecipients.length)
    await tx.notification.createMany({
      data: activeRecipients.map((userId) => ({
        userId,
        type: "SYSTEM" as const,
        sourceId: row.id,
        message: `${row.gear.name}: ${detail} for "${row.trip.name}"`,
        link: `/dashboard/trips/${row.tripId}`,
      })),
    });
}

async function lockedRow(
  tx: Prisma.TransactionClient,
  rowId: string,
  actorId: string,
  returning = false,
  nextCarrierId?: string,
) {
  let reference = await tx.tripGear.findUnique({
    where: { id: rowId },
    select: {
      gearId: true,
      tripId: true,
      carriedById: true,
      gear: { select: { userId: true } },
      trip: { select: { organizerId: true } },
    },
  });
  if (!reference) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${reference.tripId}))`;
  reference = await tx.tripGear.findUnique({
    where: { id: rowId },
    select: {
      gearId: true,
      tripId: true,
      carriedById: true,
      gear: { select: { userId: true } },
      trip: { select: { organizerId: true } },
    },
  });
  if (!reference) return null;
  for (const userId of [
    ...new Set(
      [
        actorId,
        reference.trip.organizerId,
        reference.gear.userId,
        reference.carriedById,
        nextCarrierId,
      ].filter((id): id is string => !!id),
    ),
  ].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${reference.gearId}`}, 0))`;
  await tx.$queryRaw`SELECT "id" FROM "TripGear" WHERE "id" = ${rowId} FOR UPDATE`;
  const row = await tx.tripGear.findUnique({
    where: { id: rowId },
    include: detailInclude,
  });
  if (!row || !(await fullyJoined(tx, row.tripId, [actorId]))) return null;
  if (!(await accountsActive(tx, [actorId]))) return null;
  const physicalReturn = returning && row.handedOverAt && !row.returnedAt &&
    [row.gear.userId, row.carriedById ?? row.gear.userId].includes(actorId);
  // A completed owner confirmation is read-only and remains safe to retry.
  const completedReturnRetry = returning && row.returnedAt && actorId === row.gear.userId;
  if (!physicalReturn && !completedReturnRetry && !(await accountsActive(tx, [
    row.trip.organizerId, row.gear.userId, row.carriedById ?? row.gear.userId,
  ]))) return null;
  if (
    ![row.trip.organizerId, row.gear.userId, row.carriedById].includes(actorId)
  )
    return null;
  if (
    !(returning && row.handedOverAt) &&
    (await blockedPairs(tx, [
      [actorId, row.gear.userId],
      [actorId, row.carriedById ?? row.gear.userId],
      [row.gear.userId, row.carriedById ?? row.gear.userId],
      ...(nextCarrierId
        ? ([
            [actorId, nextCarrierId],
            [row.gear.userId, nextCarrierId],
          ] as [string, string][])
        : []),
    ]))
  )
    return null;
  return row;
}

async function notifyNewProposal(
  tx: Prisma.TransactionClient,
  rowId: string,
  actorId: string,
) {
  const row = await tx.tripGear.findUniqueOrThrow({
    where: { id: rowId },
    include: detailInclude,
  });
  await notifyChange(tx, row, actorId, "gear proposed; review your commitment");
}

async function availableForPacking(
  tx: Prisma.TransactionClient,
  gearIds: string[],
) {
  for (const gearId of [...gearIds].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
  }
  // Retirement and listing edits use the same gear lock. Recheck here after
  // locking so a stale closet selection cannot recommit retired equipment.
  if (
    await tx.gearItem.findFirst({
      where: { id: { in: gearIds }, condition: "RETIRED" },
      select: { id: true },
    })
  )
    return false;
  return !(await tx.marketplaceListing.findFirst({
    where: {
      gearId: { in: gearIds },
      status: { in: ["ACTIVE", "RESERVED", "SOLD"] },
    },
    select: { id: true },
  }));
}

/** Accepting a trip shares selection of your closet with your accepted friends
 * on that trip. This does not grant permission to edit or transfer closet gear. */
async function eligibleOwners(
  tx: Prisma.TransactionClient,
  tripId: string,
  userId: string,
  includeFriends: boolean,
) {
  const membership = await tx.participant.findUnique({
    where: { userId_tripId: { userId, tripId } },
    select: { status: true },
  });
  if (membership?.status !== "ACCEPTED") return [];
  if (!includeFriends) return [userId];
  const relationships = await tx.friendship.findMany({
    where: {
      OR: [{ userId }, { friendId: userId }],
      status: { in: ["ACCEPTED", "BLOCKED"] },
    },
    select: { userId: true, friendId: true, status: true },
  });
  const blocked = new Set(
    relationships
      .filter((r) => r.status === "BLOCKED")
      .map((r) => (r.userId === userId ? r.friendId : r.userId)),
  );
  const friends = relationships
    .filter((r) => r.status === "ACCEPTED")
    .map((r) => (r.userId === userId ? r.friendId : r.userId))
    .filter((id) => !blocked.has(id));
  const crew = await tx.participant.findMany({
    where: { tripId, status: "ACCEPTED", userId: { in: friends } },
    select: { userId: true },
  });
  const owners = [userId, ...crew.map((p) => p.userId)];
  const deleting = new Set(
    (
      await tx.accountDeletionJob.findMany({
        where: { userId: { in: owners } },
        select: { userId: true },
      })
    ).map((job) => job.userId),
  );
  return owners.filter((ownerId) => !deleting.has(ownerId));
}
/** Hold proposal identities before gear and friendship locks, then revalidate selection. */
async function lockProposalAccess(
  tx: Prisma.TransactionClient,
  tripId: string,
  actorId: string,
  items: { gearId: string; carriedById?: string }[],
) {
  const trip = await tx.trip.findUnique({
    where: { id: tripId },
    select: { organizerId: true },
  });
  const gear = await tx.gearItem.findMany({
    where: { id: { in: items.map((item) => item.gearId) } },
    select: { id: true, userId: true },
  });
  if (!trip || gear.length !== items.length) return false;
  const owners = new Map(gear.map((item) => [item.id, item.userId]));
  const carriers = items.map(
    (item) => item.carriedById ?? owners.get(item.gearId)!,
  );
  const accounts = [
    ...new Set([actorId, trip.organizerId, ...owners.values(), ...carriers]),
  ].sort();
  for (const accountId of accounts)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${accountId}`}, 0))`;
  for (const gearId of items.map((item) => item.gearId).sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
  const pairs = items.flatMap((item, index) => {
    const owner = owners.get(item.gearId)!;
    return [
      [actorId, owner],
      [actorId, carriers[index]],
      [owner, carriers[index]],
    ] as [string, string][];
  });
  if (await blockedPairs(tx, pairs)) return false;
  return accountsActive(tx, accounts);
}
const selectionError =
  "Choose gear from your own closet or accepted friends who have joined this trip.";
async function selectableGear(
  tx: Prisma.TransactionClient,
  tripId: string,
  userId: string,
  items: { gearId: string; isShared: boolean }[],
) {
  const owners = await eligibleOwners(
    tx,
    tripId,
    userId,
    items.some((item) => item.isShared),
  );
  if (!owners.length) return null;
  const rows = await tx.gearItem.findMany({
    where: {
      id: { in: items.map((item) => item.gearId) },
      userId: { in: owners },
    },
    select: { id: true, userId: true },
  });
  if (
    rows.length !== items.length ||
    items.some(
      (item) =>
        !item.isShared &&
        rows.find((row) => row.id === item.gearId)?.userId !== userId,
    )
  )
    return null;
  const trip = await tx.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { organizerId: true },
  });
  if (
    !(await accountsActive(tx, [
      userId,
      trip.organizerId,
      ...rows.map((row) => row.userId),
    ]))
  )
    return null;
  return new Map(rows.map((row) => [row.id, row.userId]));
}
const closetSelection = {
  id: true,
  name: true,
  brand: true,
  weightGrams: true,
  imageUrl: true,
  condition: true,
  userId: true,
  category: { select: { id: true, name: true } },
  user: {
    select: { id: true, username: true, fullName: true, avatarUrl: true },
  },
} satisfies Prisma.GearItemSelect;
export type TripClosetItem = Prisma.GearItemGetPayload<{
  select: typeof closetSelection;
}>;
export async function getTripClosetGear(
  tripId: string,
  userId: string,
  includeFriends = true,
) {
  if (
    !z.string().min(1).max(100).safeParse(tripId).success ||
    typeof includeFriends !== "boolean"
  )
    return { success: false, data: undefined, error: "Choose a valid trip." };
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
          };
        const trip = await tx.trip.findUnique({ where: { id: tripId }, select: { organizerId: true } });
        if (!trip || await tx.accountDeletionJob.findUnique({ where: { userId: trip.organizerId }, select: { id: true } }))
          return { success: false, data: undefined, error: "This trip is unavailable." };
        const owners = await eligibleOwners(tx, tripId, userId, includeFriends);
        if (!owners.length)
          return {
            success: false,
            data: undefined,
            error: "Join this trip before browsing crew closets.",
          };
        const data = await tx.gearItem.findMany({
          where: {
            userId: { in: owners },
            condition: { not: "RETIRED" },
            OR: [
              { marketplaceListing: { is: null } },
              { marketplaceListing: { is: { status: "WITHDRAWN" } } },
            ],
          },
          select: closetSelection,
          orderBy: [{ userId: "asc" }, { name: "asc" }],
        });
        return { success: true, data };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false,
      data: undefined,
      error: "Could not load crew closets. Try again.",
    };
  }
}

const GearPlanSchema = z.object({
  tripId: z.string().min(1),
  gearItems: z
    .array(
      z.object({
        gearId: z.string().min(1),
        quantity: z.number().int().min(1).max(100).default(1),
        isShared: z.boolean().default(false),
        carriedById: z.string().min(1).optional(),
      }),
    )
    .min(1)
    .max(100),
});

/** Model-generated plans obey the same ownership boundary as manual packing. */
export async function addGearPlanToTrip(userId: string, input: unknown) {
  const parsed = GearPlanSchema.safeParse(input);
  if (!parsed.success)
    return { success: false, error: "Choose valid gear items and quantities." };
  const { tripId, gearItems } = parsed.data;
  const gearIds = gearItems.map((item) => item.gearId);
  if (new Set(gearIds).size !== gearIds.length)
    return { success: false, error: "Include each gear item only once." };
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`;
      if (!(await lockProposalAccess(tx, tripId, userId, gearItems)))
        return { success: false, error: selectionError };
      const membership = await tx.participant.findUnique({
        where: { userId_tripId: { userId, tripId } },
      });
      if (membership?.status !== "ACCEPTED")
        return { success: false, error: "Join this trip before adding gear." };
      const owners = await selectableGear(tx, tripId, userId, gearItems);
      if (!owners) return { success: false, error: selectionError };
      if (!(await availableForPacking(tx, gearIds)))
        return {
          success: false,
          error:
            "Choose active gear that is not listed for sale. Retired or sold gear cannot be packed.",
        };
      const carrierIds = [
        ...new Set(
          gearItems.map((item) => item.carriedById ?? owners.get(item.gearId)!),
        ),
      ];
      const carriers = await tx.participant.count({
        where: { tripId, status: "ACCEPTED", userId: { in: carrierIds } },
      });
      if (carriers !== carrierIds.length)
        return {
          success: false,
          error: "Carriers must be accepted trip participants.",
        };
      if (!(await accountsActive(tx, carrierIds)))
        return {
          success: false,
          error: "An account in this assignment is being removed.",
        };
      const existing = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: gearIds } },
        select: { gearId: true },
      });
      const existingIds = new Set(existing.map((item) => item.gearId));
      const additions = gearItems.filter(
        (item) => !existingIds.has(item.gearId),
      );
      if (!additions.length) return { success: true, count: 0 };
      if (
        !(await activeProposalAccounts(tx, tripId, [
          userId,
          ...owners.values(),
          ...carrierIds,
        ]))
      )
        return {
          success: false,
          error: "An account in this assignment is being removed.",
        };
      if (
        await blockedPairs(
          tx,
          additions.flatMap((item) => {
            const owner = owners.get(item.gearId)!;
            const carrier = item.carriedById ?? owner;
            return [
              [userId, carrier],
              [owner, carrier],
            ] as [string, string][];
          }),
        )
      )
        return {
          success: false,
          error: "Blocked people cannot share a gear commitment.",
        };
      const confirmedIds = additions
        .filter(
          (item) =>
            owners.get(item.gearId) === userId &&
            (item.carriedById ?? userId) === userId,
        )
        .map((item) => item.gearId);
      if (
        confirmedIds.length &&
        (await conflictingCommitment(tx, tripId, confirmedIds))
      )
        return {
          success: false,
          error:
            "This gear is committed to another trip or has not been returned.",
        };
      const result = await tx.tripGear.createMany({
        data: additions.map((item) => ({
          tripId,
          gearId: item.gearId,
          quantity: item.quantity,
          isShared: item.isShared,
          carriedById: item.carriedById ?? owners.get(item.gearId)!,
          ...initialApprovals(
            userId,
            owners.get(item.gearId)!,
            item.carriedById ?? owners.get(item.gearId)!,
          ),
          isPacked: false,
        })),
      });
      const proposals = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: additions.map((item) => item.gearId) } },
        include: detailInclude,
      });
      for (const row of proposals)
        await notifyChange(
          tx,
          row,
          userId,
          "gear proposed; review your commitment",
        );
      return { success: true, count: result.count };
    });
  } catch (error) {
    console.error("Failed to add gear plan:", error);
    return { success: false, error: "Failed to add gear plan." };
  }
}

export async function getTripGear(tripId: string, userId?: string) {
  if (!userId)
    return {
      success: false,
      data: undefined,
      error: "Join this trip before viewing its gear.",
    };
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          (await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })) ||
          !(await fullyJoined(tx, tripId, [userId]))
        )
          return {
            success: false,
            data: undefined,
            error: "Join this trip before viewing its gear.",
          };
        const eligible = await tx.$queryRaw<{ id: string }[]>`
          SELECT tg.id FROM "TripGear" tg
          JOIN "GearItem" g ON g.id = tg."gearId" JOIN "Trip" t ON t.id = tg."tripId"
          WHERE tg."tripId" = ${tripId} AND (
            (NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" IN (g."userId", tg."carriedById", t."organizerId"))
              AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
                AND ((f."userId" = ${userId} AND f."friendId" IN (g."userId", tg."carriedById"))
                  OR (f."friendId" = ${userId} AND f."userId" IN (g."userId", tg."carriedById")))))
            OR (tg."handedOverAt" IS NOT NULL AND tg."returnedAt" IS NULL
              AND (g."userId" = ${userId} OR tg."carriedById" = ${userId}))
          )
        `;
        const gear = await tx.tripGear.findMany({
          where: { id: { in: eligible.map(row => row.id) } },
          include: {
            gear: {
              omit: { notes: true },
              include: { category: true },
            },
            carrier: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
                username: true,
              },
            },
          },
          orderBy: [{ gear: { name: "asc" } }, { id: "asc" }],
        });
        return { success: true, data: gear };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to fetch trip gear:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to fetch trip gear",
    };
  }
}

export async function addGearToTrip(
  tripId: string,
  gearId: string,
  userId: string,
  isShared: boolean = false,
): Promise<GearMutationResult> {
  if (
    !z.string().min(1).max(100).safeParse(gearId).success ||
    typeof isShared !== "boolean"
  )
    return { success: false, error: "Choose valid gear items." };
  try {
    return await prisma.$transaction(async (tx) => {
      // Serialize additions for this trip so simultaneous requests cannot duplicate gear.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`;
      if (!(await lockProposalAccess(tx, tripId, userId, [{ gearId }])))
        return { success: false, error: selectionError };
      const owners = await selectableGear(tx, tripId, userId, [
        { gearId, isShared },
      ]);
      if (!owners) return { success: false, error: selectionError };
      if (!(await availableForPacking(tx, [gearId])))
        return {
          success: false,
          error:
            "Choose active gear that is not listed for sale. Retired or sold gear cannot be packed.",
        };
      const existing = await tx.tripGear.findFirst({
        where: { tripId, gearId },
      });
      if (existing)
        return { success: false, error: "Item already added to trip" };
      const ownerId = owners.get(gearId)!;
      if (!(await activeProposalAccounts(tx, tripId, [userId, ownerId])))
        return {
          success: false,
          error: "An account in this assignment is being removed.",
        };
      if (
        userId === ownerId &&
        (await conflictingCommitment(tx, tripId, gearId))
      )
        return {
          success: false,
          error:
            "This gear is committed to another trip or has not been returned.",
        };
      const tripGear = await tx.tripGear.create({
        data: {
          tripId,
          gearId,
          isShared,
          carriedById: owners.get(gearId)!,
          ...initialApprovals(userId, ownerId, ownerId),
          quantity: 1,
          isPacked: false,
        },
      });
      await notifyNewProposal(tx, tripGear.id, userId);
      return { success: true, data: tripGear };
    });
  } catch (error) {
    console.error("Failed to add gear to trip:", error);
    return { success: false, error: "Failed to add gear to trip" };
  }
}

export async function updateTripGear(
  tripGearId: string,
  actorId: string,
  input: unknown,
): Promise<GearMutationResult> {
  const parsed = UpdateSchema.safeParse(input);
  if (
    !IdSchema.safeParse(tripGearId).success ||
    !IdSchema.safeParse(actorId).success ||
    !parsed.success
  )
    return {
      success: false,
      error: "Choose a valid quantity, carrier, or packing state.",
    };
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await lockedRow(
        tx,
        tripGearId,
        actorId,
        false,
        parsed.data.carriedById,
      );
      if (!row)
        return {
          success: false,
          error:
            "Only the organizer, owner, or current carrier can change this gear.",
        };
      if (row.returnedAt)
        return {
          success: false,
          error: "Returned gear is part of this trip's history.",
        };
      const carrierId =
        parsed.data.carriedById ?? row.carriedById ?? row.gear.userId;
      const quantity = parsed.data.quantity ?? row.quantity;
      const changed =
        carrierId !== (row.carriedById ?? row.gear.userId) ||
        quantity !== row.quantity;
      if (changed && row.handedOverAt)
        return {
          success: false,
          error: "Return this gear before changing its assignment or quantity.",
        };
      if (
        !(await fullyJoined(tx, row.tripId, [
          actorId,
          row.gear.userId,
          carrierId,
        ]))
      )
        return {
          success: false,
          error: "The owner and carrier must have joined this trip.",
        };
      if (!(await accountsActive(tx, [carrierId])))
        return {
          success: false,
          error: "This carrier's account is being removed.",
        };
      if (
        await blockedPairs(tx, [
          [actorId, carrierId],
          [row.gear.userId, carrierId],
        ])
      )
        return {
          success: false,
          error: "Blocked people cannot share a gear commitment.",
        };
      if (!(await availableForPacking(tx, [row.gearId])))
        return {
          success: false,
          error:
            "Choose active gear that is not listed for sale. Retired gear cannot be packed.",
        };
      const approvals = changed
        ? initialApprovals(actorId, row.gear.userId, carrierId)
        : {
            ownerApproval: row.ownerApproval,
            carrierAcceptance: row.carrierAcceptance,
          };
      if (
        approvals.ownerApproval === "ACCEPTED" &&
        approvals.carrierAcceptance === "ACCEPTED" &&
        (await conflictingCommitment(tx, row.tripId, row.gearId, row.id))
      )
        return {
          success: false,
          error:
            "This gear is committed to another trip or has not been returned.",
        };
      if (
        parsed.data.isPacked &&
        (changed ||
          approvals.ownerApproval !== "ACCEPTED" ||
          approvals.carrierAcceptance !== "ACCEPTED" ||
          row.returnRequestedAt ||
          (carrierId !== row.gear.userId && !row.handedOverAt))
      )
        return {
          success: false,
          error:
            "Confirm the owner and carrier, then record pickup before packing borrowed gear.",
        };
      const updated = await tx.tripGear.update({
        where: { id: row.id },
        data: {
          ...(changed
            ? {
                quantity,
                carriedById: carrierId,
                ...approvals,
                isPacked: false,
              }
            : {}),
          ...(parsed.data.isPacked !== undefined
            ? { isPacked: parsed.data.isPacked }
            : {}),
        },
      });
      if (changed)
        await notifyChange(
          tx,
          { ...row, ...updated },
          actorId,
          "assignment changed; review your commitment again",
        );
      return { success: true, data: updated, tripId: row.tripId };
    });
  } catch (error) {
    console.error("Failed to update trip gear:", error);
    return { success: false, error: "Could not update this gear. Try again." };
  }
}

export async function togglePacked(
  tripGearId: string,
  isPacked: boolean,
  actorId?: string,
): Promise<GearMutationResult> {
  return updateTripGear(tripGearId, actorId ?? "", { isPacked });
}

export async function setGearCommitment(
  tripGearId: string,
  actorId: string,
  input: unknown,
): Promise<GearMutationResult> {
  const parsed = GearCommitmentSchema.safeParse(input);
  if (
    !IdSchema.safeParse(tripGearId).success ||
    !IdSchema.safeParse(actorId).success ||
    !parsed.success
  )
    return { success: false, error: "Choose a valid gear decision." };
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await lockedRow(
        tx,
        tripGearId,
        actorId,
        parsed.data === "REQUEST_RETURN" || parsed.data === "CONFIRM_RETURN",
      );
      if (!row)
        return {
          success: false,
          error: "Join the trip and use your own gear commitment.",
        };
      const ownerId = row.gear.userId;
      const carrierId = row.carriedById ?? ownerId;
      const action = parsed.data;
      if (
        (action.startsWith("OWNER_") || action === "CONFIRM_RETURN") &&
        actorId !== ownerId
      )
        return {
          success: false,
          error: "Only the gear owner can make this decision.",
        };
      if (
        (action.startsWith("CARRIER_") || action === "REQUEST_RETURN") &&
        actorId !== carrierId
      )
        return {
          success: false,
          error: "Only the assigned carrier can make this decision.",
        };
      if (row.returnedAt)
        return action === "CONFIRM_RETURN"
          ? { success: true, data: row, tripId: row.tripId }
          : { success: false, error: "This gear has already been returned." };
      const data: Prisma.TripGearUpdateInput = {};
      let detail = "commitment updated";
      if (
        [
          "OWNER_ACCEPT",
          "OWNER_DECLINE",
          "CARRIER_ACCEPT",
          "CARRIER_DECLINE",
        ].includes(action)
      ) {
        const accepted = action.endsWith("ACCEPT");
        if (row.handedOverAt && !accepted)
          return {
            success: false,
            error: "Gear already picked up must be returned, not declined.",
          };
        const ownerApproval =
          action.startsWith("OWNER_") || ownerId === carrierId
            ? accepted
              ? "ACCEPTED"
              : "DECLINED"
            : row.ownerApproval;
        const carrierAcceptance =
          action.startsWith("CARRIER_") || ownerId === carrierId
            ? accepted
              ? "ACCEPTED"
              : "DECLINED"
            : row.carrierAcceptance;
        if (
          ownerApproval === row.ownerApproval &&
          carrierAcceptance === row.carrierAcceptance
        )
          return { success: true, data: row, tripId: row.tripId };
        if (
          accepted &&
          (!(await fullyJoined(tx, row.tripId, [ownerId, carrierId])) ||
            !(await availableForPacking(tx, [row.gearId])))
        )
          return {
            success: false,
            error:
              "The owner and carrier must be joined, and the gear must be active and not listed for sale.",
          };
        if (
          ownerApproval === "ACCEPTED" &&
          carrierAcceptance === "ACCEPTED" &&
          (await conflictingCommitment(tx, row.tripId, row.gearId, row.id))
        )
          return {
            success: false,
            error:
              "This gear is committed to another trip or has not been returned.",
          };
        Object.assign(data, {
          ownerApproval,
          carrierAcceptance,
          isPacked: false,
        });
        detail = accepted
          ? "commitment accepted"
          : "commitment declined; choose another arrangement";
      } else if (action === "OWNER_HANDOFF") {
        if (ownerId === carrierId)
          return {
            success: false,
            error: "Your own gear does not need a pickup.",
          };
        if (row.handedOverAt)
          return { success: true, data: row, tripId: row.tripId };
        if (
          row.ownerApproval !== "ACCEPTED" ||
          row.carrierAcceptance !== "ACCEPTED" ||
          !(await fullyJoined(tx, row.tripId, [ownerId, carrierId])) ||
          !(await availableForPacking(tx, [row.gearId])) ||
          (await conflictingCommitment(tx, row.tripId, row.gearId, row.id))
        )
          return {
            success: false,
            error:
              "Confirm both commitments and resolve other trips before recording pickup.",
          };
        data.handedOverAt = new Date();
        detail = "pickup confirmed by the owner";
      } else if (action === "REQUEST_RETURN") {
        if (!row.handedOverAt)
          return {
            success: false,
            error: "Pickup must be recorded before returning gear.",
          };
        if (row.returnRequestedAt)
          return { success: true, data: row, tripId: row.tripId };
        data.returnRequestedAt = new Date();
        data.isPacked = false;
        detail = "carrier is ready to return this gear";
      } else if (action === "CONFIRM_RETURN") {
        if (!row.handedOverAt || !row.returnRequestedAt)
          return {
            success: false,
            error: "The carrier must request a return after pickup first.",
          };
        data.returnedAt = new Date();
        data.isPacked = false;
        detail = "return confirmed by the owner";
      }
      const updated = await tx.tripGear.update({ where: { id: row.id }, data });
      await notifyChange(tx, { ...row, ...updated }, actorId, detail);
      return { success: true, data: updated, tripId: row.tripId };
    });
  } catch (error) {
    console.error("Failed to update gear commitment:", error);
    return {
      success: false,
      error: "Could not record your decision. Try again.",
    };
  }
}

export async function removeGearFromTrip(
  tripGearId: string,
  actorId?: string,
): Promise<GearMutationResult> {
  if (!actorId || !IdSchema.safeParse(tripGearId).success)
    return { success: false, error: "Sign in to change trip gear." };
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await lockedRow(tx, tripGearId, actorId);
      if (!row)
        return {
          success: false,
          error:
            "Only the organizer, owner, or current carrier can remove this gear.",
        };
      if (row.handedOverAt && !row.returnedAt)
        return {
          success: false,
          error: "Return borrowed gear before removing it from the trip.",
        };
      await notifyChange(tx, row, actorId, "gear removed from the trip");
      await tx.tripGear.delete({ where: { id: row.id } });
      return { success: true, tripId: row.tripId };
    });
  } catch (error) {
    console.error("Failed to remove gear:", error);
    return { success: false, error: "Failed to remove gear" };
  }
}

export async function addMultipleGearToTrip(
  tripId: string,
  gearIds: string[],
  userId: string,
  isShared: boolean = false,
): Promise<{
  success: boolean;
  error?: string;
  count?: number;
  message?: string;
}> {
  try {
    const parsed = z
      .array(z.string().min(1).max(100))
      .min(1)
      .max(100)
      .safeParse(gearIds);
    if (!parsed.success || typeof isShared !== "boolean")
      return { success: false, error: "Choose valid gear items." };
    gearIds = [...new Set(parsed.data)];
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`;
      if (
        !(await lockProposalAccess(
          tx,
          tripId,
          userId,
          gearIds.map((gearId) => ({ gearId })),
        ))
      )
        return { success: false, error: selectionError };
      const owners = await selectableGear(
        tx,
        tripId,
        userId,
        gearIds.map((gearId) => ({ gearId, isShared })),
      );
      if (!owners) return { success: false, error: selectionError };
      if (!(await availableForPacking(tx, gearIds)))
        return {
          success: false,
          error:
            "Choose active gear that is not listed for sale. Retired or sold gear cannot be packed.",
        };
      const existing = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: gearIds } },
        select: { gearId: true },
      });
      const existingIds = new Set(existing.map((item) => item.gearId));
      const newIds = gearIds.filter((id) => !existingIds.has(id));
      if (!newIds.length)
        return {
          success: true,
          count: 0,
          message: "All selected items were already in the trip.",
        };
      const confirmedIds = newIds.filter(
        (gearId) => owners.get(gearId) === userId,
      );
      if (
        !(await activeProposalAccounts(tx, tripId, [
          userId,
          ...owners.values(),
        ]))
      )
        return {
          success: false,
          error: "An account in this assignment is being removed.",
        };
      if (
        confirmedIds.length &&
        (await conflictingCommitment(tx, tripId, confirmedIds))
      )
        return {
          success: false,
          error:
            "This gear is committed to another trip or has not been returned.",
        };
      const result = await tx.tripGear.createMany({
        data: newIds.map((gearId) => ({
          tripId,
          gearId,
          isShared,
          carriedById: owners.get(gearId)!,
          ...initialApprovals(userId, owners.get(gearId)!, owners.get(gearId)!),
          quantity: 1,
          isPacked: false,
        })),
      });
      const proposals = await tx.tripGear.findMany({
        where: { tripId, gearId: { in: newIds } },
        include: detailInclude,
      });
      for (const row of proposals)
        await notifyChange(
          tx,
          row,
          userId,
          "gear proposed; review your commitment",
        );
      return { success: true, count: result.count };
    });
  } catch (error) {
    console.error("Failed to add multiple gear:", error);
    return { success: false, error: "Failed to add items" };
  }
}

/**
 * Ownership guard used by the API layer: verifies a trip-gear row belongs to
 * a trip the user has joined before allowing mutations.
 */
export async function isTripGearAccessible(
  tripGearId: string,
  userId: string,
  action?: GearCommitmentAction,
) {
  const item = await prisma.tripGear.findUnique({
    where: { id: tripGearId },
    include: detailInclude,
  });
  if (
    !item ||
    !(await fullyJoined(prisma, item.tripId, [userId])) ||
    ![item.trip.organizerId, item.gear.userId, item.carriedById].includes(
      userId,
    )
  )
    return false;
  // Returning an existing physical loan must remain possible after a block.
  // The locked service still rechecks membership, account state, and the decision.
  if (
    item.handedOverAt &&
    ((action === "REQUEST_RETURN" &&
      userId === (item.carriedById ?? item.gear.userId)) ||
      (action === "CONFIRM_RETURN" && userId === item.gear.userId))
  )
    return true;
  return !(await blockedPairs(prisma, [
    [userId, item.gear.userId],
    [userId, item.carriedById ?? item.gear.userId],
    [item.gear.userId, item.carriedById ?? item.gear.userId],
  ]));
}
