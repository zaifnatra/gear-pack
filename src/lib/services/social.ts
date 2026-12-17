import { prisma } from "@/lib/prisma";
import { NotificationType, Prisma } from "@prisma/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { lockFriendshipPair } from "./friendship-lock";

async function lockActiveAccounts(tx: Prisma.TransactionClient, ids: string[]) {
  for (const userId of [...new Set(ids)].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  return !(await tx.accountDeletionJob.findFirst({
    where: { userId: { in: ids } },
    select: { id: true },
  }));
}
const lifecycleDenied = {
  success: false as const,
  error: "An account in this request is being removed.",
  code: "FORBIDDEN" as const,
};

export async function searchUsers(query: string, currentUserId: string) {
  query = query.trim();
  if (query.length < 2) return { success: true, data: [] };

  try {
    return await prisma.$transaction(async (tx) => {
      const [deletion, actor] = await Promise.all([
        tx.accountDeletionJob.findUnique({ where: { userId: currentUserId }, select: { id: true } }),
        tx.user.findUnique({ where: { id: currentUserId }, select: { id: true } }),
      ]);
      if (deletion || !actor)
        return { success: false, data: undefined, error: "This account is unavailable.", code: "FORBIDDEN" as const };
      // Apply lifecycle and relationship exclusions before the bounded result window.
      // POSITION keeps wildcard characters in the search text literal.
      const users = await tx.$queryRaw<{ id: string; username: string; fullName: string | null; avatarUrl: string | null }[]>(Prisma.sql`
        SELECT u.id, u.username, u."fullName", u."avatarUrl" FROM "User" u
        WHERE u.id <> ${currentUserId}
          AND (position(lower(${query}) in lower(u.username)) > 0
            OR position(lower(${query}) in lower(coalesce(u."fullName", ''))) > 0)
          AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = u.id)
          AND NOT EXISTS (SELECT 1 FROM "Friendship" f
            WHERE (f."userId" = u.id AND f."friendId" = ${currentUserId})
              OR (f."friendId" = u.id AND f."userId" = ${currentUserId}))
        ORDER BY u.username ASC, u.id ASC LIMIT 10`);
      return { success: true, data: users };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  } catch (error) {
    console.error("Search users error:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to search users",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function sendFriendRequest(senderId: string, receiverId: string) {
  try {
    if (senderId === receiverId)
      return {
        success: false,
        error: "You cannot send yourself a friend request.",
      };
    const { allowed } = await checkRateLimit(
      `friend:${senderId}`,
      20,
      60 * 60 * 1000,
    );
    if (!allowed) {
      return {
        success: false,
        error:
          "You have sent too many friend requests recently. Please wait before sending more.",
      };
    }

    return await prisma.$transaction(async (tx) => {
      if (!(await lockActiveAccounts(tx, [senderId, receiverId])))
        return lifecycleDenied;
      await lockFriendshipPair(tx, senderId, receiverId);
      const existing = await tx.friendship.findFirst({
        where: {
          OR: [
            { userId: senderId, friendId: receiverId },
            { userId: receiverId, friendId: senderId },
          ],
        },
      });

      if (existing) {
        return {
          success: false,
          error: "Friendship or request already exists",
        };
      }

      const request = await tx.friendship.create({
        data: { userId: senderId, friendId: receiverId, status: "PENDING" },
      });
      const sender = await tx.user.findUniqueOrThrow({
        where: { id: senderId },
        select: { fullName: true, username: true },
      });
      await tx.notification.create({
        data: {
          userId: receiverId,
          type: NotificationType.FRIEND_REQUEST,
          sourceId: request.id,
          message: `${sender.fullName || sender.username} sent you a friend request`,
          link: "/dashboard/social?view=requests",
        },
      });
      return { success: true };
    });
  } catch (error) {
    console.error("Send request error:", error);
    return {
      success: false,
      error: "Failed to send request",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function respondToFriendRequest(
  requestId: string,
  status: "ACCEPTED" | "DECLINED",
) {
  try {
    if (!["ACCEPTED", "DECLINED"].includes(status))
      return { success: false, error: "Invalid response" };
    const pending = await prisma.friendship.findUnique({
      where: { id: requestId },
      select: { status: true, userId: true, friendId: true },
    });
    if (!pending || pending.status !== "PENDING")
      return { success: false, error: "Request is no longer pending." };
    return await prisma.$transaction(async (tx) => {
      if (
        status === "ACCEPTED" &&
        !(await lockActiveAccounts(tx, [pending.userId, pending.friendId]))
      )
        return lifecycleDenied;
      await lockFriendshipPair(tx, pending.userId, pending.friendId);
      const request = await tx.friendship.findUniqueOrThrow({
        where: { id: requestId },
        include: { friend: true },
      });
      if (request.status !== "PENDING")
        throw new Error("Request is no longer pending");
      if (
        await tx.friendship.findFirst({
          where: {
            status: "BLOCKED",
            OR: [
              { userId: request.userId, friendId: request.friendId },
              { userId: request.friendId, friendId: request.userId },
            ],
          },
          select: { id: true },
        })
      )
        throw new Error("Request is no longer available");
      if (status === "DECLINED")
        await tx.friendship.delete({
          where: { id: requestId, status: "PENDING" },
        });
      else {
        await tx.friendship.update({
          where: { id: requestId, status: "PENDING" },
          data: { status: "ACCEPTED" },
        });
        await tx.notification.create({
          data: {
            userId: request.userId,
            type: NotificationType.SYSTEM,
            sourceId: requestId,
            message: `${request.friend.fullName || request.friend.username} accepted your friend request`,
            link: `/dashboard/social/${request.friendId}/closet`,
          },
        });
      }
      await tx.notification.updateMany({
        where: {
          userId: request.friendId,
          type: NotificationType.FRIEND_REQUEST,
          sourceId: requestId,
          isRead: false,
        },
        data: { isRead: true },
      });
      return { success: true, error: undefined };
    });
  } catch (error) {
    console.error("Respond request error:", error);
    return {
      success: false,
      error: "Failed to respond to request",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getFriends(userId: string) {
  try {
    return await prisma.$transaction(async tx => {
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
      const friends = await tx.$queryRaw<
        {
          id: string;
          username: string;
          fullName: string | null;
          avatarUrl: string | null;
        }[]
      >`
        SELECT u.id, u.username, u."fullName", u."avatarUrl" FROM "User" u
        WHERE u.id <> ${userId}
          AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = u.id)
          AND EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'ACCEPTED'
            AND ((f."userId" = ${userId} AND f."friendId" = u.id) OR (f."friendId" = ${userId} AND f."userId" = u.id)))
          AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
            AND ((f."userId" = ${userId} AND f."friendId" = u.id) OR (f."friendId" = ${userId} AND f."userId" = u.id)))
        ORDER BY u.username, u.id
      `;
      return { success: true, data: friends };
    }, { isolationLevel: "RepeatableRead" });
  } catch (error) {
    console.error("Get friends error:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to get friends",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getPendingRequests(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return { ...lifecycleDenied, data: undefined };
        const deleting = await tx.$queryRaw<{ userId: string }[]>`
      SELECT d."userId" FROM "AccountDeletionJob" d WHERE EXISTS (SELECT 1 FROM "Friendship" f
        WHERE f.status = 'PENDING' AND f."friendId" = ${userId} AND f."userId" = d."userId")
    `;
        // Requests sent TO the user (where user is friendId)
        const requests = await tx.friendship.findMany({
          where: {
            friendId: userId,
            status: "PENDING",
            userId: { notIn: deleting.map((job) => job.userId) },
          },
          include: {
            user: {
              select: {
                id: true,
                username: true,
                fullName: true,
                avatarUrl: true,
              },
            }, // The SENDER
          },
        });

        return { success: true, data: requests };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Get requests error:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to get requests",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function getSentRequests(userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })
        )
          return { ...lifecycleDenied, data: undefined };
        const deleting = await tx.$queryRaw<{ userId: string }[]>`
      SELECT d."userId" FROM "AccountDeletionJob" d WHERE EXISTS (SELECT 1 FROM "Friendship" f
        WHERE f.status = 'PENDING' AND f."userId" = ${userId} AND f."friendId" = d."userId")
    `;
        // Requests sent BY the user (where user is userId)
        const requests = await tx.friendship.findMany({
          where: {
            userId: userId,
            status: "PENDING",
            friendId: { notIn: deleting.map((job) => job.userId) },
          },
          include: {
            friend: {
              select: {
                id: true,
                username: true,
                fullName: true,
                avatarUrl: true,
              },
            }, // The RECEIVER
          },
        });

        return { success: true, data: requests };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Get sent requests error:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to get sent requests",
      code: "UNAVAILABLE" as const,
    };
  }
}

export async function cancelFriendRequest(requestId: string, userId: string) {
  try {
    // Verify ownership (the user cancelling must be the one who sent it)
    const request = await prisma.friendship.findUnique({
      where: { id: requestId },
    });

    if (!request || request.userId !== userId || request.status !== "PENDING") {
      return { success: false, error: "Unauthorized" };
    }

    return await prisma.$transaction(async (tx) => {
      await lockFriendshipPair(tx, request.userId, request.friendId);
      const current = await tx.friendship.findUnique({
        where: { id: requestId },
      });
      if (!current || current.userId !== userId || current.status !== "PENDING")
        return { success: false, error: "Request is no longer pending." };
      await tx.friendship.delete({
        where: { id: requestId, status: "PENDING" },
      });
      await tx.notification.updateMany({
        where: {
          sourceId: requestId,
          userId: request.friendId,
          type: "FRIEND_REQUEST",
        },
        data: { isRead: true },
      });
      return { success: true };
    });
  } catch (error) {
    console.error("Cancel request error:", error);
    return {
      success: false,
      error: "Failed to cancel request",
      code: "UNAVAILABLE" as const,
    };
  }
}

/**
 * Friendship guard used by the API layer, mirroring the friend-closet page:
 * gear closets are only visible to accepted friends (or the owner).
 */
export async function areFriends(userId: string, otherUserId: string) {
  if (userId === otherUserId) return true;

  const relationships = await prisma.friendship.findMany({
    where: {
      OR: [
        { userId, friendId: otherUserId },
        { userId: otherUserId, friendId: userId },
      ],
      status: { in: ["ACCEPTED", "BLOCKED"] },
    },
    select: { status: true },
  });
  return (
    relationships.some((r) => r.status === "ACCEPTED") &&
    !relationships.some((r) => r.status === "BLOCKED")
  );
}

/**
 * Public profile + relationship state, mirroring the friend-closet preview
 * for non-friends.
 */
export async function getPublicProfile(
  currentUserId: string,
  targetUserId: string,
) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          await tx.accountDeletionJob.findFirst({
            where: { userId: { in: [currentUserId, targetUserId] } },
            select: { id: true },
          })
        )
          return { success: false, data: undefined, error: "User not found" };
        const profile = await tx.user.findUnique({
          where: { id: targetUserId },
          select: {
            id: true,
            fullName: true,
            username: true,
            avatarUrl: true,
            bio: true,
          },
        });

        if (!profile) {
          return { success: false, data: undefined, error: "User not found" };
        }

        const relationships = await tx.friendship.findMany({
          where: {
            OR: [
              { userId: currentUserId, friendId: targetUserId },
              { userId: targetUserId, friendId: currentUserId },
            ],
          },
          select: { id: true, userId: true, status: true },
        });

        const friendship =
          relationships.find((edge) => edge.status === "BLOCKED") ??
          relationships.find((edge) => edge.status === "ACCEPTED") ??
          relationships.find((edge) => edge.userId === currentUserId) ??
          relationships[0];

        let friendshipStatus:
          | "NONE"
          | "FRIENDS"
          | "PENDING_SENT"
          | "PENDING_RECEIVED"
          | "BLOCKED" = "NONE";
        if (friendship) {
          if (friendship.status === "ACCEPTED") friendshipStatus = "FRIENDS";
          else if (friendship.status === "BLOCKED")
            friendshipStatus = "BLOCKED";
          else
            friendshipStatus =
              friendship.userId === currentUserId
                ? "PENDING_SENT"
                : "PENDING_RECEIVED";
        }

        return {
          success: true,
          data: {
            ...profile,
            friendshipStatus,
            friendshipId: friendship?.id ?? null,
          },
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch (error) {
    console.error("Get public profile error:", error);
    return {
      success: false,
      data: undefined,
      error: "Failed to fetch profile",
      code: "UNAVAILABLE" as const,
    };
  }
}

/**
 * Recipient guard used by the API layer: only the user a request was sent to
 * may accept or decline it.
 */
export async function isFriendRequestRecipient(
  requestId: string,
  userId: string,
) {
  const request = await prisma.friendship.findUnique({
    where: { id: requestId },
    select: { friendId: true, status: true },
  });

  return (
    !!request && request.friendId === userId && request.status === "PENDING"
  );
}
