import { prisma } from "@/lib/prisma";
import { z } from "zod";

const cursorSchema = z
  .object({ id: z.string().uuid(), createdAt: z.string().datetime() })
  .strict();
const fail = (
  error: string,
  code: "FORBIDDEN" | "NOT_FOUND" | "BAD_REQUEST" | "UNAVAILABLE",
) => ({
  success: false as const,
  data: undefined,
  nextCursor: null,
  error,
  code,
});

/** Every bounded closet page checks access and reads data in one snapshot. */
export async function getFriendClosetPage(
  targetUserId: string,
  viewerId: string,
  cursor?: string,
) {
  let after: z.infer<typeof cursorSchema> | undefined;
  try {
    if (cursor) {
      if (cursor.length > 300)
        return fail("Invalid closet cursor.", "BAD_REQUEST");
      after = cursorSchema.parse(
        JSON.parse(Buffer.from(cursor, "base64url").toString()),
      );
    }
  } catch {
    return fail("Invalid closet cursor.", "BAD_REQUEST");
  }
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findFirst({
            where: { userId: { in: [targetUserId, viewerId] } },
            select: { id: true },
          })
        )
          return fail("This closet is unavailable.", "FORBIDDEN");
        if (
          !(await tx.user.findUnique({
            where: { id: targetUserId },
            select: { id: true },
          }))
        )
          return fail("This closet is unavailable.", "NOT_FOUND");
        if (targetUserId !== viewerId) {
          const edges = await tx.friendship.findMany({
            where: {
              OR: [
                { userId: viewerId, friendId: targetUserId },
                { userId: targetUserId, friendId: viewerId },
              ],
            },
            select: { status: true },
          });
          if (
            !edges.some((edge) => edge.status === "ACCEPTED") ||
            edges.some((edge) => edge.status === "BLOCKED")
          )
            return fail(
              "You must be friends to view this closet.",
              "FORBIDDEN",
            );
        }
        const createdAt = after ? new Date(after.createdAt) : undefined;
        const rows = await tx.gearItem.findMany({
          where: {
            userId: targetUserId,
            ...(after
              ? {
                  OR: [
                    { createdAt: { lt: createdAt } },
                    { createdAt, id: { lt: after.id } },
                  ],
                }
              : {}),
          },
          include: {
            category: true,
            marketplaceListing: { select: { status: true } },
          },
          omit: { notes: targetUserId !== viewerId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 31,
        });
        const page = rows.slice(0, 30);
        const last = page.at(-1);
        return {
          success: true as const,
          data: page.map(({ marketplaceListing, ...gear }) => ({
            ...gear,
            marketplaceStatus: marketplaceListing?.status ?? null,
          })),
          nextCursor:
            rows.length > 30 && last
              ? Buffer.from(
                  JSON.stringify({
                    id: last.id,
                    createdAt: last.createdAt.toISOString(),
                  }),
                ).toString("base64url")
              : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return fail("Could not load this closet. Try again.", "UNAVAILABLE");
  }
}
