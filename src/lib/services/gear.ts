import { GearSchema } from "@/lib/api/schemas";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import type { Condition } from "@prisma/client";

export type GearItemInput = {
  name: string;
  brand?: string;
  weightGrams?: number;
  categoryId: string;
  condition?: string;
  imageUrl?: string;
};

export async function getGearItems(userId: string, includePrivateNotes = true) {
  try {
    const gear = await prisma.gearItem.findMany({
      where: {
        userId: userId,
      },
      include: {
        category: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return { success: true, data: includePrivateNotes ? gear : gear.map(item => ({ ...item, notes: null })) };
  } catch (error) {
    console.error("Failed to fetch gear:", error);
    return { success: false, error: "Failed to fetch gear" };
  }
}

export async function createGearItem(userId: string, data: GearItemInput) {
  try {
    const parsed = GearSchema.safeParse(data);
    if (!parsed.success)
      return { success: false, error: parsed.error.issues[0].message };
    data = parsed.data;
    if (!(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000)).allowed) return { success: false, error: "You are changing gear too quickly. Please try again later." };
    if (data.weightGrams !== undefined && data.weightGrams < 0) {
      return { success: false, error: "Weight cannot be negative" };
    }

    const newItem = await prisma.gearItem.create({
      data: {
        user: { connect: { id: userId } },
        name: data.name,
        brand: data.brand || null,
        weightGrams: data.weightGrams ?? null,
        category: { connect: { id: data.categoryId } },
        condition: (data.condition as Condition) || "GOOD",
        imageUrl: data.imageUrl || null,
      },
    });
    return { success: true, data: newItem };
  } catch (error) {
    console.error("Failed to create gear item:", error);
    return { success: false, error: "Failed to create gear item" };
  }
}

export async function updateGearItem(
  gearId: string,
  userId: string,
  data: GearItemInput,
) {
  try {
    const parsed = GearSchema.safeParse(data);
    if (!parsed.success)
      return { success: false, error: parsed.error.issues[0].message };
    data = parsed.data;
    if (!(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000)).allowed) return { success: false, error: "You are changing gear too quickly. Please try again later." };
    // Verify ownership
    const existing = await prisma.gearItem.findUnique({
      where: { id: gearId },
    });

    if (!existing || existing.userId !== userId) {
      return { success: false, error: "Unauthorized or not found" };
    }

    if (data.weightGrams !== undefined && data.weightGrams < 0) {
      return { success: false, error: "Weight cannot be negative" };
    }

    const updatedItem = await prisma.gearItem.update({
      where: { id: gearId },
      data: {
        name: data.name,
        brand: data.brand || null,
        weightGrams: data.weightGrams ?? null,
        categoryId: data.categoryId,
        condition: (data.condition as Condition) || "GOOD",
        imageUrl: data.imageUrl || null,
      },
    });
    return { success: true, data: updatedItem };
  } catch (error) {
    console.error("Failed to update gear item:", error);
    return { success: false, error: "Failed to update gear item" };
  }
}

export async function deleteGearItem(gearId: string, userId: string) {
  try {
    if (!(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000)).allowed) return { success: false, error: "You are changing gear too quickly. Please try again later." };
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
      const existing = await tx.gearItem.findUnique({ where: { id: gearId } });
      if (!existing || existing.userId !== userId) {
        return { success: false, error: "Unauthorized or not found" };
      }
      const listing = await tx.marketplaceListing.findUnique({
        where: { gearId },
        select: { status: true },
      });
      if (listing && ["ACTIVE", "RESERVED"].includes(listing.status)) {
        return {
          success: false,
          error: "Withdraw the marketplace listing before deleting this gear.",
        };
      }
      if (await tx.tripGear.findFirst({ where: { gearId, handedOverAt: { not: null }, returnedAt: null }, select: { id: true } })) {
        return { success: false, error: "Confirm this gear has been returned before deleting it." };
      }
      await tx.gearItem.delete({ where: { id: gearId } });
      return { success: true };
    });
  } catch (error) {
    console.error("Failed to delete gear item:", error);
    return { success: false, error: "Failed to delete gear item" };
  }
}
