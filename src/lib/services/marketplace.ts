import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { Prisma, type MarketplaceListing } from "@prisma/client";
import { z } from "zod";
import { lockFriendshipPair } from "./friendship-lock";

const identity = {
  id: true,
  username: true,
  fullName: true,
  avatarUrl: true,
} as const;
const publicSelect = {
  id: true,
  title: true,
  description: true,
  priceCents: true,
  currency: true,
  pickupArea: true,
  condition: true,
  imageUrl: true,
  brand: true,
  weightGrams: true,
  categoryName: true,
  status: true,
  reservedUntil: true,
  createdAt: true,
  updatedAt: true,
  seller: { select: identity },
} satisfies Prisma.MarketplaceListingSelect;
export type PublicListing = Prisma.MarketplaceListingGetPayload<{
  select: typeof publicSelect;
}>;
type Tx = Prisma.TransactionClient;
export const CreateListingSchema = z
  .object({
    gearId: z.string().uuid(),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(3000),
    priceCents: z.number().int().min(0).max(10000000),
    currency: z.literal("CAD").default("CAD"),
    pickupArea: z.string().trim().min(1).max(120),
  })
  .strict();
export type CreateListingInput = z.input<typeof CreateListingSchema>;
export const BrowseListingsSchema = z
  .object({
    query: z.string().trim().max(120).optional(),
    category: z.string().trim().max(120).optional(),
    minPriceCents: z.number().int().min(0).max(10000000).optional(),
    maxPriceCents: z.number().int().min(0).max(10000000).optional(),
    currency: z.literal("CAD").optional(),
    cursor: z.string().max(300).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.minPriceCents === undefined ||
      d.maxPriceCents === undefined ||
      d.minPriceCents <= d.maxPriceCents,
    "Minimum price must not exceed maximum price.",
  );
export type BrowseListingsInput = z.infer<typeof BrowseListingsSchema>;
const idSchema = z.string().uuid();
const fail = (
  error: string,
  code?: "UNAVAILABLE" | "BAD_REQUEST" | "CONFLICT" | "FORBIDDEN" | "RATE_LIMITED",
) => ({
  success: false as const,
  data: undefined,
  error,
  ...(code ? { code } : {}),
});
function projected<T extends { status: string; reservedUntil: Date | null }>(
  listing: T,
): T {
  return listing.status === "RESERVED" &&
    listing.reservedUntil &&
    listing.reservedUntil <= new Date()
    ? { ...listing, status: "ACTIVE", reservedUntil: null }
    : listing;
}
async function blocked(tx: Tx, a: string, b: string) {
  await lockFriendshipPair(tx, a, b);
  return !!(await tx.friendship.findFirst({
    where: {
      status: "BLOCKED",
      OR: [
        { userId: a, friendId: b },
        { userId: b, friendId: a },
      ],
    },
    select: { id: true },
  }));
}
async function accountsActive(tx: Tx, ids: string[]) {
  // Match account deletion's lock order: accounts before closet gear/listings.
  for (const userId of [...new Set(ids)].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  return !(await tx.accountDeletionJob.findFirst({
    where: { userId: { in: ids } },
    select: { id: true },
  }));
}
async function tripConflict(tx: Tx, gearId: string, sellerId: string) {
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  return !!(await tx.tripGear.findFirst({
    where: {
      gearId,
      OR: [
        { handedOverAt: { not: null }, returnedAt: null },
        {
          trip: {
            AND: [
              {
                OR: [
                  { endDate: { gte: now } },
                  { endDate: null, startDate: { gte: now } },
                ],
              },
              {
                OR: [
                  { organizerId: sellerId },
                  {
                    participants: {
                      some: { userId: sellerId, status: "ACCEPTED" },
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
    },
    select: { id: true },
  }));
}
async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:${key}`}, 0))`;
}
async function current(tx: Tx, id: string) {
  const reference = await tx.marketplaceListing.findUnique({
    where: { id },
    select: { gearId: true },
  });
  if (reference?.gearId) await lock(tx, `gear:${reference.gearId}`);
  await lock(tx, id);
  let listing = await tx.marketplaceListing.findUnique({ where: { id } });
  if (listing?.status === "RESERVED" && listing.reservedUntil! <= new Date()) {
    listing = await tx.marketplaceListing.update({
      where: { id },
      data: { status: "ACTIVE", reservedById: null, reservedUntil: null },
    });
  }
  return listing;
}
async function notify(
  tx: Tx,
  userId: string,
  listing: MarketplaceListing,
  message: string,
  link = `/marketplace/${listing.id}`,
) {
  await tx.notification.create({
    data: {
      userId,
      type: "SYSTEM",
      sourceId: listing.id,
      link,
      message,
    },
  });
}
async function chat(tx: Tx, listing: MarketplaceListing, buyerId: string) {
  const conversation = await tx.conversation.upsert({
    where: {
      marketplaceListingId_marketplaceBuyerId: {
        marketplaceListingId: listing.id,
        marketplaceBuyerId: buyerId,
      },
    },
    create: {
      marketplaceListingId: listing.id,
      marketplaceBuyerId: buyerId,
      name: listing.title,
      participants: {
        create: [{ userId: listing.sellerId }, { userId: buyerId }],
      },
    },
    update: {},
    select: { id: true },
  });
  // A previously archived inquiry becomes visible when the buyer returns.
  await tx.conversationParticipant.updateMany({
    where: { conversationId: conversation.id },
    data: { isArchived: false },
  });
  return conversation.id;
}
export async function browseListings(input: BrowseListingsInput = {}) {
  const parsed = BrowseListingsSchema.safeParse(input);
  if (!parsed.success)
    return { ...fail(parsed.error.issues[0].message), nextCursor: null };
  try {
    const d = parsed.data;
    let after: { id: string; createdAt: string } | undefined;
    if (d.cursor) {
      after = z
        .object({ id: z.string().uuid(), createdAt: z.string().datetime() })
        .strict()
        .parse(JSON.parse(Buffer.from(d.cursor, "base64url").toString()));
    }
    const limit = d.limit ?? 24;
    const rows = await prisma.$transaction(
      async (tx) => {
        // Filter deleting sellers before the page limit so they cannot crowd out inventory.
        const ids = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT l."id" FROM "MarketplaceListing" l
        WHERE l."status" IN ('ACTIVE', 'RESERVED') AND l."gearId" IS NOT NULL
          AND l."currency" = 'CAD'
          AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" j WHERE j."userId" = l."sellerId")
          ${d.category ? Prisma.sql`AND l."categoryName" = ${d.category}` : Prisma.empty}
          ${d.query ? Prisma.sql`AND (l."title" ILIKE ${`%${d.query.replace(/[\\%_]/g, "\\$&")}%`} OR l."brand" ILIKE ${`%${d.query.replace(/[\\%_]/g, "\\$&")}%`})` : Prisma.empty}
          ${d.minPriceCents !== undefined ? Prisma.sql`AND l."priceCents" >= ${d.minPriceCents}` : Prisma.empty}
          ${d.maxPriceCents !== undefined ? Prisma.sql`AND l."priceCents" <= ${d.maxPriceCents}` : Prisma.empty}
          ${after ? Prisma.sql`AND (l."createdAt", l."id") < (${new Date(after.createdAt)}, ${after.id})` : Prisma.empty}
        ORDER BY l."createdAt" DESC, l."id" DESC LIMIT ${limit + 1}
      `);
        return tx.marketplaceListing.findMany({
          where: { id: { in: ids.map((row) => row.id) } },
          select: publicSelect,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      success: true as const,
      data: page.map(projected),
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(
              JSON.stringify({
                id: last.id,
                createdAt: last.createdAt.toISOString(),
              }),
            ).toString("base64url")
          : null,
    };
  } catch {
    return { ...fail("Invalid listing search or cursor."), nextCursor: null };
  }
}
export async function getListing(id: string) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
  try {
    const listing = await prisma.$transaction(
      async (tx) => {
        const row = await tx.marketplaceListing.findUnique({
          where: { id },
          select: publicSelect,
        });
        if (
          !row ||
          (await tx.accountDeletionJob.findUnique({
            where: { userId: row.seller.id },
            select: { id: true },
          }))
        )
          return null;
        return row;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      success: true as const,
      data:
        listing && listing.currency === "CAD" && listing.status !== "WITHDRAWN"
          ? projected(listing)
          : null,
    };
  } catch {
    return fail("Unable to load listing.");
  }
}
export async function createListing(userId: string, input: CreateListingInput) {
  const parsed = CreateListingSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  try {
    return await prisma.$transaction(async (tx) => {
      const d = parsed.data;
      if (!(await accountsActive(tx, [userId])))
        return fail(
          "Your account is being removed. New listings are unavailable.",
        );
      await lock(tx, `gear:${d.gearId}`);
      const gear = await tx.gearItem.findFirst({
        where: { id: d.gearId, userId },
        include: { category: true },
      });
      if (!gear) return fail("Unauthorized or gear not found.");
      if (gear.condition === "RETIRED")
        return fail("Retired gear cannot be listed.");
      if (await tripConflict(tx, gear.id, userId))
        return fail(
          "Remove this gear from upcoming trips before listing it for sale.",
        );
      let existing = await tx.marketplaceListing.findUnique({
        where: { gearId: gear.id },
      });
      if (existing) {
        await lock(tx, existing.id);
        existing = await tx.marketplaceListing.findUnique({ where: { gearId: gear.id } });
      }
      const data = {
        title: d.title ?? gear.name.slice(0, 120),
        description: d.description,
        priceCents: d.priceCents,
        currency: d.currency,
        pickupArea: d.pickupArea,
        condition: gear.condition,
        imageUrl: gear.imageUrl,
        brand: gear.brand,
        weightGrams: gear.weightGrams,
        categoryName: gear.category.name,
        status: "ACTIVE" as const,
        reservedById: null,
        reservedUntil: null,
      };
      if (existing && existing.status !== "WITHDRAWN") {
        if (existing.status === "ACTIVE" && existing.sellerId === userId &&
          Object.entries(data).every(([key, value]) => Reflect.get(existing!, key) === value))
          return { success: true as const, data: await tx.marketplaceListing.findUniqueOrThrow({ where: { id: existing.id }, select: publicSelect }) };
        return fail("A listing already exists for this item.", "CONFLICT");
      }
      if (!(await checkRateLimit(`listing-write:${userId}`, 30, 60 * 60 * 1000, tx)).allowed)
        return fail("You are publishing listings too quickly. Please try again later.", "RATE_LIMITED");
      const listing = existing
        ? await tx.marketplaceListing.update({
            where: { id: existing.id },
            data,
            select: publicSelect,
          })
        : await tx.marketplaceListing.create({
            data: { ...data, gearId: gear.id, sellerId: userId },
            select: publicSelect,
          });
      return { success: true as const, data: listing };
    });
  } catch {
    return fail("Unable to publish listing. Please try again.");
  }
}
export async function reserveListing(userId: string, id: string) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
  try {
    return await prisma.$transaction(async (tx) => {
      const reference = await tx.marketplaceListing.findUnique({
        where: { id },
        select: { sellerId: true },
      });
      if (!reference) return fail("Listing not found.");
      if (!(await accountsActive(tx, [userId, reference.sellerId])))
        return fail(
          "An account in this reservation is being removed. This item cannot be reserved.",
        );
      const listing = await current(tx, id);
      if (!listing || listing.currency !== "CAD")
        return fail("Listing not found.");
      if (listing.sellerId === userId)
        return fail("You cannot reserve your own gear.");
      if (await blocked(tx, userId, listing.sellerId))
        return fail("Unauthorized to contact this seller.");
      if (listing.status === "RESERVED" && listing.reservedById !== userId)
        return fail("This item is already reserved.");
      if (!["ACTIVE", "RESERVED"].includes(listing.status))
        return fail("This listing is no longer available.");
      if (listing.status === "ACTIVE" &&
        !(await checkRateLimit(`listing-reserve:${userId}`, 30, 60 * 60 * 1000, tx)).allowed)
        return fail("You are reserving gear too quickly. Please try again later.", "RATE_LIMITED");
      const conversationId = await chat(tx, listing, userId);
      const updated =
        listing.status === "RESERVED"
          ? await tx.marketplaceListing.findUniqueOrThrow({
              where: { id },
              select: publicSelect,
            })
          : await tx.marketplaceListing.update({
              where: { id },
              data: {
                status: "RESERVED",
                reservedById: userId,
                reservedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
              },
              select: publicSelect,
            });
      if (listing.status !== "RESERVED")
        await notify(
          tx,
          listing.sellerId,
          listing,
          `Your ${listing.title} has been reserved. Arrange local pickup in chat.`,
        );
      return {
        success: true as const,
        data: { listing: updated, conversationId },
      };
    });
  } catch {
    return fail("Unable to reserve listing. Please try again.");
  }
}
export const SaleConfirmationSchema = z
  .object({
    buyerId: z.string().uuid(),
    reservedUntil: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type SaleConfirmation = z.infer<typeof SaleConfirmationSchema>;

/** Only the seller can read the reservation identity used to confirm a handoff. */
export async function getSaleConfirmation(userId: string, id: string) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
  try {
    return await prisma.$transaction(
      async (tx) => {
        const row = await tx.marketplaceListing.findFirst({
          where: {
            id,
            sellerId: userId,
            currency: "CAD",
            status: "RESERVED",
            reservedUntil: { gt: new Date() },
          },
          select: {
            sellerId: true,
            reservedById: true,
            reservedUntil: true,
            updatedAt: true,
          },
        });
        if (
          !row ||
          (await tx.accountDeletionJob.findFirst({
            where: { userId: { in: [userId, row.reservedById!] } },
            select: { id: true },
          }))
        )
          return { success: true as const, data: null };
        return {
          success: true as const,
          data: {
            buyerId: row.reservedById!,
            reservedUntil: row.reservedUntil!.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch {
    return fail("Unable to load sale confirmation.", "UNAVAILABLE");
  }
}

async function transition(
  userId: string,
  id: string,
  operation: "cancel" | "withdraw" | "sold",
  confirmation?: SaleConfirmation,
) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
  try {
    return await prisma.$transaction(async (tx) => {
      const reference = await tx.marketplaceListing.findUnique({
        where: { id }, select: { sellerId: true, reservedById: true },
      });
      if (!reference) return fail("Listing not found.");
      const accountIds = [...new Set([
        userId, reference.sellerId, reference.reservedById,
        operation === "sold" ? confirmation!.buyerId : null,
      ].filter((id): id is string => !!id))].sort();
      for (const accountId of accountIds)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${accountId}`}, 0))`;
      const deleting = new Set((await tx.accountDeletionJob.findMany({
        where: { userId: { in: accountIds } }, select: { userId: true },
      })).map(job => job.userId));
      if (operation === "sold" && deleting.size)
        return fail("An account in this sale is being removed.", "CONFLICT");
      const listing = await current(tx, id);
      if (!listing || (operation === "sold" && listing.currency !== "CAD"))
        return fail("Listing not found.");
      if (listing.sellerId !== reference.sellerId ||
          (listing.reservedById !== reference.reservedById && listing.reservedById !== null))
        return fail("The reservation changed. Refresh and try again.", "CONFLICT");
      if (operation === "cancel" &&
          (listing.status !== "RESERVED" || listing.reservedById !== userId))
        return fail("The reservation changed. Refresh pickup status.", "CONFLICT");
      if (operation !== "cancel" && listing.sellerId !== userId)
        return fail("Unauthorized to change this listing.");
      if (
        operation === "sold" &&
        (listing.status !== "RESERVED" ||
          listing.reservedById !== confirmation!.buyerId ||
          listing.reservedUntil?.toISOString() !==
            confirmation!.reservedUntil ||
          listing.updatedAt.toISOString() !== confirmation!.updatedAt)
      )
        return fail(
          "The reservation changed. Refresh before confirming the sale.",
          "CONFLICT",
        );
      if (
        operation === "withdraw" &&
        !["ACTIVE", "RESERVED"].includes(listing.status)
      )
        return fail("This listing is no longer available.");
      if (
        operation === "sold" &&
        listing.gearId &&
        (await tripConflict(tx, listing.gearId, userId))
      )
        return fail(
          "Remove this gear from upcoming trips before completing the sale.",
        );
      const updated = await tx.marketplaceListing.update({
        where: { id },
        data: {
          status:
            operation === "cancel"
              ? "ACTIVE"
              : operation === "sold"
                ? "SOLD"
                : "WITHDRAWN",
          reservedById: null,
          reservedUntil: null,
        },
        select: publicSelect,
      });
      const recipient =
        operation === "cancel" ? listing.sellerId : listing.reservedById;
      if (recipient && !deleting.has(recipient))
        await notify(
          tx,
          recipient,
          listing,
          operation === "cancel"
            ? `The reservation for ${listing.title} was cancelled.`
            : operation === "sold"
              ? `${listing.title} was marked sold. Thanks for arranging local pickup.`
              : `The seller withdrew ${listing.title}. Your reservation is cancelled.`,
          operation === "withdraw" ? "/marketplace" : undefined,
        );
      return { success: true as const, data: updated };
    });
  } catch {
    return fail("Unable to update listing. Please try again.", "UNAVAILABLE");
  }
}
export const cancelReservation = (userId: string, id: string) =>
  transition(userId, id, "cancel");
export const withdrawListing = (userId: string, id: string) =>
  transition(userId, id, "withdraw");
export async function markSold(userId: string, id: string, input?: unknown) {
  const parsed = SaleConfirmationSchema.safeParse(input);
  if (!parsed.success)
    return fail(
      "Refresh the listing and confirm the current reservation before marking sold.",
      "BAD_REQUEST",
    );
  return transition(userId, id, "sold", parsed.data);
}
export async function openListingConversation(userId: string, id: string) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
  try {
    return await prisma.$transaction(async (tx) => {
      const reference = await tx.marketplaceListing.findUnique({
        where: { id },
        select: { sellerId: true, reservedById: true },
      });
      if (!reference) return fail("Listing not found.");
      const accountIds = [userId, reference.sellerId];
      if (userId === reference.sellerId && reference.reservedById)
        accountIds.push(reference.reservedById);
      if (!(await accountsActive(tx, accountIds)))
        return fail(
          "An account in this conversation is being removed. Chat is unavailable.",
          "FORBIDDEN",
        );
      const listing = await current(tx, id);
      if (!listing || listing.currency !== "CAD")
        return fail("Listing not found.");
      if (
        userId === listing.sellerId &&
        listing.reservedById !== reference.reservedById
      )
        return fail(
          "The reservation changed. Refresh the listing before opening chat.",
        );
      const buyerId =
        userId === listing.sellerId ? listing.reservedById : userId;
      if (!buyerId) return fail("No buyer has reserved this item yet.");
      if (await blocked(tx, buyerId, listing.sellerId))
        return fail("Unauthorized to contact this user.", "FORBIDDEN");
      if (
        listing.status !== "ACTIVE" &&
        !(listing.status === "RESERVED" && listing.reservedById === buyerId)
      )
        return fail("This listing is no longer available.");
      return {
        success: true as const,
        conversationId: await chat(tx, listing, buyerId),
      };
    });
  } catch {
    return fail("Unable to open conversation.");
  }
}
export const PrivateListingsPageSchema = z
  .object({
    cursor: z.string().min(1).max(300).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type PrivateListingsPageInput = z.infer<
  typeof PrivateListingsPageSchema
>;
type PrivatePageKind = "listings" | "reservations";
function privatePage(input: PrivateListingsPageInput, kind: PrivatePageKind) {
  const parsed = PrivateListingsPageSchema.parse(input);
  const after = parsed.cursor
    ? z
        .object({
          version: z.literal(1),
          kind: z.literal(kind),
          id: z.string().uuid(),
          createdAt: z.string().datetime(),
        })
        .strict()
        .parse(JSON.parse(Buffer.from(parsed.cursor, "base64url").toString()))
    : undefined;
  return { limit: parsed.limit ?? 30, after };
}
function privateNextCursor(
  rows: { id: string; createdAt: Date }[],
  limit: number,
  kind: PrivatePageKind,
) {
  const last = rows.slice(0, limit).at(-1);
  return rows.length > limit && last
    ? Buffer.from(
        JSON.stringify({
          version: 1,
          kind,
          id: last.id,
          createdAt: last.createdAt.toISOString(),
        }),
      ).toString("base64url")
    : null;
}
export async function getMyListings(
  userId: string,
  input: PrivateListingsPageInput = {},
) {
  let page: ReturnType<typeof privatePage>;
  try {
    page = privatePage(input, "listings");
  } catch {
    return {
      ...fail("Invalid listings page.", "BAD_REQUEST"),
      nextCursor: null,
    };
  }
  const { limit, after } = page;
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
            ...fail("This account is being removed.", "FORBIDDEN"),
            nextCursor: null,
          };
        const rows = await tx.marketplaceListing.findMany({
          where: {
            sellerId: userId,
            currency: "CAD",
            ...(after
              ? {
                  OR: [
                    { createdAt: { lt: new Date(after.createdAt) } },
                    {
                      createdAt: new Date(after.createdAt),
                      id: { lt: after.id },
                    },
                  ],
                }
              : {}),
          },
          select: {
            ...publicSelect,
            gearId: true,
            reservedBy: { select: identity },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
        });
        const hiddenBuyers = new Set(
          (
            await tx.accountDeletionJob.findMany({
              where: {
                userId: {
                  in: rows.flatMap((row) =>
                    row.reservedBy ? [row.reservedBy.id] : [],
                  ),
                },
              },
              select: { userId: true },
            })
          ).map((job) => job.userId),
        );
        const visiblePage = rows.slice(0, limit);
        const currentBuyers = visiblePage.filter(
          (row) =>
            row.status === "RESERVED" &&
            row.reservedUntil &&
            row.reservedUntil > new Date() &&
            row.reservedBy &&
            !hiddenBuyers.has(row.reservedBy.id),
        );
        const conversations = currentBuyers.length
          ? await tx.conversation.findMany({
              where: {
                OR: currentBuyers.map((row) => ({
                  marketplaceListingId: row.id,
                  marketplaceBuyerId: row.reservedBy!.id,
                })),
              },
              select: {
                id: true,
                marketplaceListingId: true,
                marketplaceBuyerId: true,
              },
            })
          : [];
        return {
          success: true as const,
          nextCursor: privateNextCursor(rows, limit, "listings"),
          data: visiblePage.map((row) => {
            const listing = projected(row);
            const reservedBy =
              listing.status === "RESERVED" &&
              row.reservedBy &&
              !hiddenBuyers.has(row.reservedBy.id)
                ? row.reservedBy
                : null;
            return {
              ...listing,
              reservedBy,
              saleConfirmation:
                reservedBy && listing.reservedUntil
                  ? {
                      buyerId: reservedBy.id,
                      reservedUntil: listing.reservedUntil.toISOString(),
                      updatedAt: listing.updatedAt.toISOString(),
                    }
                  : null,
              conversationId: reservedBy
                ? (conversations.find(
                    (c) =>
                      c.marketplaceListingId === row.id &&
                      c.marketplaceBuyerId === reservedBy.id,
                  )?.id ?? null)
                : null,
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch {
    return {
      ...fail("Unable to load your listings.", "UNAVAILABLE"),
      nextCursor: null,
    };
  }
}
export async function getMyReservations(
  userId: string,
  input: PrivateListingsPageInput = {},
) {
  let page: ReturnType<typeof privatePage>;
  try {
    page = privatePage(input, "reservations");
  } catch {
    return {
      ...fail("Invalid reservations page.", "BAD_REQUEST"),
      nextCursor: null,
    };
  }
  const { limit, after } = page;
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
            ...fail("This account is being removed.", "FORBIDDEN"),
            nextCursor: null,
          };
        // Apply account privacy before LIMIT to keep every visible page full.
        const ids = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
          SELECT l."id" FROM "MarketplaceListing" l
          WHERE l."reservedById" = ${userId} AND l."currency" = 'CAD'
            AND l."status" = 'RESERVED' AND l."reservedUntil" > ${new Date()}
            AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" j WHERE j."userId" = l."sellerId")
            ${after ? Prisma.sql`AND (l."createdAt", l."id") < (${new Date(after.createdAt)}, ${after.id})` : Prisma.empty}
          ORDER BY l."createdAt" DESC, l."id" DESC LIMIT ${limit + 1}
        `);
        const rows = await tx.marketplaceListing.findMany({
          where: { id: { in: ids.map((row) => row.id) } },
          select: {
            ...publicSelect,
            conversations: {
              where: { marketplaceBuyerId: userId },
              select: { id: true },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        return {
          success: true as const,
          nextCursor: privateNextCursor(rows, limit, "reservations"),
          data: rows.slice(0, limit).map(({ conversations, ...row }) => ({
            ...row,
            conversationId: conversations[0]?.id ?? null,
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch {
    return {
      ...fail("Unable to load your reservations.", "UNAVAILABLE"),
      nextCursor: null,
    };
  }
}
export async function getMyReservation(userId: string, id: string) {
  if (!idSchema.safeParse(id).success) return fail("Listing not found.");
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
        const row = await tx.marketplaceListing.findFirst({
          where: {
            id,
            currency: "CAD",
            reservedById: userId,
            status: "RESERVED",
            reservedUntil: { gt: new Date() },
          },
          select: {
            sellerId: true,
            reservedUntil: true,
            conversations: {
              where: { marketplaceBuyerId: userId },
              select: { id: true },
            },
          },
        });
        if (
          !row ||
          (await tx.accountDeletionJob.findUnique({
            where: { userId: row.sellerId },
            select: { id: true },
          }))
        )
          return { success: true as const, data: null };
        return {
          success: true as const,
          data: {
            reservedUntil: row.reservedUntil,
            conversationId: row.conversations[0]?.id ?? null,
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  } catch {
    return fail("Unable to load reservation.", "UNAVAILABLE");
  }
}
