import { isTripParticipant } from "./trips";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

async function availableForPacking(
  tx: Prisma.TransactionClient,
  gearIds: string[],
) {
  for (const gearId of [...gearIds].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
  }
  return !(await tx.marketplaceListing.findFirst({
    where: {
      gearId: { in: gearIds },
      status: { in: ["ACTIVE", "RESERVED", "SOLD"] },
    },
    select: { id: true },
  }));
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
      const membership = await tx.participant.findUnique({
        where: { userId_tripId: { userId, tripId } },
      });
      if (membership?.status !== "ACCEPTED")
        return { success: false, error: "Join this trip before adding gear." };
      const owned = await tx.gearItem.count({
        where: { id: { in: gearIds }, userId },
      });
      if (owned !== gearIds.length)
        return {
          success: false,
          error: "You can only add gear from your own closet.",
        };
      if (!(await availableForPacking(tx, gearIds)))
        return {
          success: false,
          error:
            "Withdraw listed gear before packing it. Sold gear cannot be added.",
        };
      const carrierIds = [
        ...new Set(gearItems.map((item) => item.carriedById ?? userId)),
      ];
      const carriers = await tx.participant.count({
        where: { tripId, status: "ACCEPTED", userId: { in: carrierIds } },
      });
      if (carriers !== carrierIds.length)
        return {
          success: false,
          error: "Carriers must be accepted trip participants.",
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
      const result = await tx.tripGear.createMany({
        data: additions.map((item) => ({
          tripId,
          gearId: item.gearId,
          quantity: item.quantity,
          isShared: item.isShared,
          carriedById: item.carriedById ?? userId,
          isPacked: false,
        })),
      });
      return { success: true, count: result.count };
    });
  } catch (error) {
    console.error("Failed to add gear plan:", error);
    return { success: false, error: "Failed to add gear plan." };
  }
}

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
          name: "asc",
        },
      },
    });
    return { success: true, data: gear };
  } catch (error) {
    console.error("Failed to fetch trip gear:", error);
    return { success: false, error: "Failed to fetch trip gear" };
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
      return { success: false, error: "Join this trip before adding gear." };
    const owned = await prisma.gearItem.findFirst({
      where: { id: gearId, userId },
      select: { id: true },
    });
    if (!owned)
      return {
        success: false,
        error: "You can only add gear from your own closet.",
      };
    return await prisma.$transaction(async (tx) => {
      // Serialize additions for this trip so simultaneous requests cannot duplicate gear.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`;
      if (!(await availableForPacking(tx, [gearId])))
        return {
          success: false,
          error:
            "Withdraw listed gear before packing it. Sold gear cannot be added.",
        };
      const existing = await tx.tripGear.findFirst({
        where: { tripId, gearId },
      });
      if (existing)
        return { success: false, error: "Item already added to trip" };
      const tripGear = await tx.tripGear.create({
        data: {
          tripId,
          gearId,
          isShared,
          carriedById: userId,
          quantity: 1,
          isPacked: false,
        },
      });
      return { success: true, data: tripGear };
    });
  } catch (error) {
    console.error("Failed to add gear to trip:", error);
    return { success: false, error: "Failed to add gear to trip" };
  }
}

export async function togglePacked(tripGearId: string, isPacked: boolean) {
  try {
    await prisma.tripGear.update({
      where: { id: tripGearId },
      data: { isPacked },
    });

    return { success: true };
  } catch (error) {
    console.error("Failed to update packed status:", error);
    return { success: false, error: "Failed to update status" };
  }
}

export async function removeGearFromTrip(tripGearId: string) {
  try {
    const item = await prisma.tripGear.delete({
      where: { id: tripGearId },
      select: { tripId: true },
    });

    return { success: true, tripId: item.tripId };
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
    if (!(await isTripParticipant(tripId, userId)))
      return { success: false, error: "Join this trip before adding gear." };
    gearIds = [...new Set(gearIds)];
    const ownedCount = await prisma.gearItem.count({
      where: { id: { in: gearIds }, userId },
    });
    if (ownedCount !== gearIds.length)
      return {
        success: false,
        error: "You can only add gear from your own closet.",
      };
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))::text`;
      if (!(await availableForPacking(tx, gearIds)))
        return {
          success: false,
          error:
            "Withdraw listed gear before packing it. Sold gear cannot be added.",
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
      const result = await tx.tripGear.createMany({
        data: newIds.map((gearId) => ({
          tripId,
          gearId,
          isShared,
          carriedById: userId,
          quantity: 1,
          isPacked: false,
        })),
      });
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
export async function isTripGearAccessible(tripGearId: string, userId: string) {
  const item = await prisma.tripGear.findUnique({
    where: { id: tripGearId },
    select: {
      trip: {
        select: {
          participants: {
            where: { userId, status: "ACCEPTED" },
            select: { userId: true },
          },
        },
      },
    },
  });

  return !!item && item.trip.participants.length > 0;
}
