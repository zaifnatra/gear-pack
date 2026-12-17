import { prisma } from "@/lib/prisma";
import { NotificationType } from "@prisma/client";

const denied = {
  success: false as const,
  data: undefined,
  count: 0,
  error: "This account is being removed.",
  code: "FORBIDDEN" as const,
};

export async function getNotifications(userId: string) {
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
        const notifications = await tx.notification.findMany({
          where: { userId },
          orderBy: [{ isRead: "asc" }, { createdAt: "desc" }, { id: "desc" }],
          take: 20,
        });
        return { success: true, data: notifications };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Failed to get notifications:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to fetch notifications",
    };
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
