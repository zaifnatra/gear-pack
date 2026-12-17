import { GearSchema } from "@/lib/api/schemas";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { validateGearUpload, lockImageAccounts, projectImageReference } from "@/lib/services/gear-uploads";
import type { Condition, Prisma } from "@prisma/client";

const lifecycleDenied = {
  success: false as const,
  data: undefined,
  error: "This account is being deleted.",
  code: "FORBIDDEN" as const,
};

async function lockActiveOwner(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  if (
    await tx.accountDeletionJob.findUnique({
      where: { userId },
      select: { id: true },
    })
  )
    return false;
  return !!(await tx.user.findUnique({
    where: { id: userId },
    select: { id: true },
  }));
}

export type GearItemInput = {
  name: string;
  brand?: string;
  weightGrams?: number;
  categoryId: string;
  condition?: string;
  imageUrl?: string;
};

/** Legacy full closet reads keep permission checks and gear in one snapshot. */
export async function getGearItems(
  userId: string,
  includePrivateNotes = true,
  viewerId = userId,
) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findFirst({
            where: { userId: { in: [userId, viewerId] } },
            select: { id: true },
          })
        )
          return lifecycleDenied;
        if (viewerId !== userId) {
          const edges = await tx.friendship.findMany({
            where: {
              OR: [
                { userId: viewerId, friendId: userId },
                { userId, friendId: viewerId },
              ],
            },
            select: { status: true },
          });
          if (
            !edges.some((edge) => edge.status === "ACCEPTED") ||
            edges.some((edge) => edge.status === "BLOCKED")
          )
            return {
              success: false as const,
              data: undefined,
              error: "You must be friends to view this closet.",
              code: "FORBIDDEN" as const,
            };
        }
        const gear = await tx.gearItem.findMany({
          where: { userId },
          include: { category: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        return {
          success: true as const,
          data:
            includePrivateNotes && viewerId === userId
              ? gear
              : gear.map((item) => ({ ...item, notes: null })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to fetch gear:", error);
    return {
      success: false as const,
      data: undefined,
      error: "Failed to fetch gear",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function createGearItem(userId: string, data: GearItemInput) {
  try {
    const parsed = GearSchema.safeParse(data);
    if (!parsed.success)
      return {
        success: false,
        data: undefined,
        error: parsed.error.issues[0].message,
      };
    data = parsed.data;
    if (
      !(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000))
        .allowed
    )
      return {
        success: false,
        data: undefined,
        error: "You are changing gear too quickly. Please try again later.",
      };
    if (data.weightGrams !== undefined && data.weightGrams < 0) {
      return {
        success: false,
        data: undefined,
        error: "Weight cannot be negative",
      };
    }

    return await prisma.$transaction(async (tx) => {
      if (!(await lockImageAccounts(tx, userId, data.imageUrl))) return lifecycleDenied;
      const imageError = await validateGearUpload(tx, userId, data.imageUrl);
      if (imageError)
        return {
          success: false,
          data: undefined,
          error: imageError,
          code: "BAD_REQUEST" as const,
        };
      const newItem = await tx.gearItem.create({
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
    });
  } catch (error) {
    console.error("Failed to create gear item:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to create gear item",
      code: "UNAVAILABLE" as const,
    };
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
      return {
        success: false,
        data: undefined,
        error: parsed.error.issues[0].message,
      };
    data = parsed.data;
    if (
      !(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000))
        .allowed
    )
      return {
        success: false,
        data: undefined,
        error: "You are changing gear too quickly. Please try again later.",
      };
    return await prisma.$transaction(async (tx) => {
      const previous = await tx.gearItem.findUnique({ where: { id: gearId }, select: { userId: true, imageUrl: true } });
      // Unchanged legacy owner images create no new reference and may outlive metadata.
      const previousReference = projectImageReference(data.imageUrl);
      const unchangedLegacy = previous?.userId === userId && previous.imageUrl === data.imageUrl &&
        previousReference?.bucket === "gear" && previousReference.path.split("/")[0] === userId &&
        previousReference.path.split("/").length === 2 &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$/i.test(previousReference.path.split("/")[1]);
      if (!(unchangedLegacy ? await lockActiveOwner(tx, userId) : await lockImageAccounts(tx, userId, data.imageUrl))) return lifecycleDenied;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${gearId}`}, 0))`;
      // Verify ownership
      const existing = await tx.gearItem.findUnique({
        where: { id: gearId },
      });

      if (!existing || existing.userId !== userId) {
        return {
          success: false,
          data: undefined,
          error: "Unauthorized or not found",
        };
      }

      if (unchangedLegacy && existing.imageUrl !== data.imageUrl)
        return { success: false, data: undefined, error: "This image changed. Refresh your gear before saving.", code: "CONFLICT" as const };

      if (
        data.condition === "RETIRED" &&
        (await tx.marketplaceListing.findFirst({
          where: { gearId, status: { in: ["ACTIVE", "RESERVED"] } },
          select: { id: true },
        }))
      ) {
        return {
          success: false,
          data: undefined,
          error: "Withdraw the marketplace listing before retiring this gear.",
        };
      }

      if (data.weightGrams !== undefined && data.weightGrams < 0) {
        return {
          success: false,
          data: undefined,
          error: "Weight cannot be negative",
        };
      }

      const imageError = await validateGearUpload(
        tx,
        userId,
        data.imageUrl,
        existing.imageUrl,
      );
      if (imageError)
        return {
          success: false,
          data: undefined,
          error: imageError,
          code: "BAD_REQUEST" as const,
        };
      const updatedItem = await tx.gearItem.update({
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
    });
  } catch (error) {
    console.error("Failed to update gear item:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to update gear item",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function deleteGearItem(gearId: string, userId: string) {
  // Removing unused gear remains safe while a failed deletion awaits retry.
  // Existing listing and outstanding-loan checks still protect commitments.
  try {
    if (
      !(await checkRateLimit(`gear-write:${userId}`, 120, 60 * 60 * 1000))
        .allowed
    )
      return {
        success: false,
        error: "You are changing gear too quickly. Please try again later.",
      };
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
      if (
        await tx.tripGear.findFirst({
          where: { gearId, handedOverAt: { not: null }, returnedAt: null },
          select: { id: true },
        })
      ) {
        return {
          success: false,
          error: "Confirm this gear has been returned before deleting it.",
        };
      }
      await tx.gearItem.delete({ where: { id: gearId } });
      return { success: true };
    });
  } catch (error) {
    console.error("Failed to delete gear item:", error);
    return {
      success: false,
      error: "Failed to delete gear item",
      code: "UNAVAILABLE" as const,
    };
  }
}
