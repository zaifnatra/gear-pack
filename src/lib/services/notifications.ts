import { prisma } from "@/lib/prisma";
import { NotificationType, type Prisma } from "@prisma/client";
import { z } from "zod";

const denied = {
  success: false as const,
  data: undefined,
  count: 0,
  error: "This account is being removed.",
  code: "FORBIDDEN" as const,
};

export const NotificationPageSchema = z.object({
  cursor: z.string().min(1).max(500).optional(),
  limit: z.number().int().min(1).max(50).optional(),
}).strict();
export type NotificationPageInput = z.infer<typeof NotificationPageSchema>;
const CursorSchema = z.object({
  v: z.literal(1), actor: z.string().min(1), id: z.string().uuid(),
  isRead: z.boolean(), createdAt: z.iso.datetime(),
}).strict();
const pageFailure = (error: string, code: "BAD_REQUEST" | "CONFLICT" | "UNAVAILABLE") => ({
  success: false as const, data: undefined, count: 0, nextCursor: null, error, code,
});

export async function getNotifications(userId: string, input: NotificationPageInput = {}) {
  const parsed = NotificationPageSchema.safeParse(input);
  if (!parsed.success) return pageFailure("Choose a valid notification page.", "BAD_REQUEST");
  let cursor: z.infer<typeof CursorSchema> | undefined;
  if (parsed.data.cursor) {
    try {
      cursor = CursorSchema.parse(JSON.parse(Buffer.from(parsed.data.cursor, "base64url").toString("utf8")));
      if (cursor.actor !== userId) return pageFailure("Choose a valid notification cursor.", "BAD_REQUEST");
    } catch { return pageFailure("Choose a valid notification cursor.", "BAD_REQUEST"); }
  }
  const limit = parsed.data.limit ?? 20;
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (await tx.accountDeletionJob.findUnique({ where: { userId }, select: { id: true } }))
          return { ...denied, nextCursor: null };
        if (cursor) {
          const anchor = await tx.notification.findFirst({
            where: { id: cursor.id, userId }, select: { isRead: true, createdAt: true },
          });
          if (!anchor || anchor.isRead !== cursor.isRead || anchor.createdAt.toISOString() !== cursor.createdAt)
            return pageFailure("Notifications changed. Refresh to continue.", "CONFLICT");
        }
        const after: Prisma.NotificationWhereInput | undefined = cursor ? {
          OR: [
            ...(!cursor.isRead ? [{ isRead: true }] : []),
            { isRead: cursor.isRead, OR: [
              { createdAt: { lt: new Date(cursor.createdAt) } },
              { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
            ] },
          ],
        } : undefined;
        const [rows, count] = await Promise.all([
          tx.notification.findMany({
            where: { userId, ...(after ? { AND: [after] } : {}) },
            orderBy: [{ isRead: "asc" }, { createdAt: "desc" }, { id: "desc" }], take: limit + 1,
          }),
          tx.notification.count({ where: { userId, isRead: false } }),
        ]);
        const data = rows.slice(0, limit);
        const last = data.at(-1);
        const nextCursor = rows.length > limit && last ? Buffer.from(JSON.stringify({
          v: 1, actor: userId, id: last.id, isRead: last.isRead, createdAt: last.createdAt.toISOString(),
        })).toString("base64url") : null;
        return { success: true as const, data, count, nextCursor };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to get notifications:", error);
    return pageFailure("Failed to fetch notifications", "UNAVAILABLE");
  }
}

export async function getUnreadCount(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return denied;
        const count = await tx.notification.count({
          where: {
            userId,
            isRead: false,
          },
        });
        return { success: true, count };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return { success: false, count: 0 };
  }
}

export async function markAsRead(notificationId: string, userId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return denied;
      const result = await tx.notification.updateMany({
        where: { id: notificationId, userId },
        data: { isRead: true },
      });

      if (result.count === 0) {
        return { success: false, error: "Notification not found" };
      }

      return { success: true, error: undefined };
    });
  } catch {
    return { success: false, error: "Failed to mark as read" };
  }
}

export async function markAllAsRead(userId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      if (
        await tx.accountDeletionJob.findUnique({
          where: { userId },
          select: { id: true },
        })
      )
        return denied;
      await tx.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
      });
      return { success: true, error: undefined };
    });
  } catch {
    return { success: false, error: "Failed to mark all as read" };
  }
}

export async function createNotification(
  userId: string,
  type: NotificationType,
  message: string,
  link?: string,
  sourceId?: string,
) {
  try {
    await prisma.notification.create({
      data: {
        userId,
        type,
        message,
        link,
        sourceId,
      },
    });
    return { success: true, error: undefined };
  } catch (error) {
    console.error("Failed to create notification:", error);
    return { success: false };
  }
}
