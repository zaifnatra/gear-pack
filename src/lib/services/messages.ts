import { isTripParticipant } from "./trips";
import { areFriends } from "./social";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { lockFriendshipPair } from "./friendship-lock";
import { checkRateLimit } from "@/lib/rate-limit";

async function lockInboxKey(tx: Prisma.TransactionClient, key: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS locked`;
}

type MessageDb = Prisma.TransactionClient;
async function activeAccounts(tx: MessageDb, ids: string[]) {
  for (const userId of [...new Set(ids)].sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  return !(await tx.accountDeletionJob.findFirst({
    where: { userId: { in: ids } },
    select: { id: true },
  }));
}
async function freshFriends(tx: MessageDb, userId: string, ids: string[]) {
  if (!(await activeAccounts(tx, [userId, ...ids]))) return false;
  const sorted = [...ids].sort((a, b) =>
    JSON.stringify([userId, a].sort()).localeCompare(
      JSON.stringify([userId, b].sort()),
    ),
  );
  for (const id of sorted) await lockFriendshipPair(tx, userId, id);
  const edges = await tx.friendship.findMany({
    where: {
      OR: [
        { userId, friendId: { in: ids } },
        { friendId: userId, userId: { in: ids } },
      ],
    },
    select: { userId: true, friendId: true, status: true },
  });
  return ids.every(
    (id) =>
      edges.some(
        (edge) =>
          edge.status === "ACCEPTED" &&
          [edge.userId, edge.friendId].includes(id),
      ) &&
      !edges.some(
        (edge) =>
          edge.status === "BLOCKED" &&
          [edge.userId, edge.friendId].includes(id),
      ),
  );
}

/** Recheck mutable access after locking, so a queued request cannot deliver after a block or departure. */
async function lockMessageAccess(
  tx: MessageDb,
  conversationId: string,
  userId: string,
) {
  await lockInboxKey(tx, `messages:${conversationId}`);
  const membership = await tx.conversationParticipant.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
    select: {
      conversation: {
        select: {
          tripId: true,
          isGroup: true,
          participants: { select: { userId: true } },
        },
      },
    },
  });
  if (!membership) return false;
  const conversation = membership.conversation;
  if (conversation.tripId) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${conversation.tripId}))`;
    const joined = await tx.participant.findUnique({
      where: { userId_tripId: { userId, tripId: conversation.tripId } },
      select: { status: true },
    });
    if (joined?.status !== "ACCEPTED") return false;
  }
  const ids = conversation.participants.map((person) => person.userId);
  if (!(await activeAccounts(tx, conversation.isGroup ? [userId] : ids)))
    return false;
  if (!conversation.isGroup) {
    const others = ids.filter((id) => id !== userId).sort();
    for (const id of others) await lockFriendshipPair(tx, userId, id);
    if (
      await tx.friendship.findFirst({
        where: {
          status: "BLOCKED",
          OR: [
            { userId, friendId: { in: others } },
            { friendId: userId, userId: { in: others } },
          ],
        },
        select: { id: true },
      })
    )
      return false;
  }
  return true;
}

const messageInclude = {
  sender: {
    select: { id: true, username: true, fullName: true, avatarUrl: true },
  },
  replyTo: {
    select: { id: true, content: true, sender: { select: { username: true } } },
  },
  reactions: { include: { user: { select: { id: true, username: true } } } },
} as const;

// Create a new conversation (DM or Group) or return existing DM
export async function createConversation(
  currentUserId: string,
  participantIds: string[],
  name?: string,
) {
  try {
    participantIds = [...new Set(participantIds)].filter(
      (id) => id !== currentUserId,
    );
    if (!participantIds.length || participantIds.length > 50)
      return { success: false, error: "Choose between 1 and 50 friends." };
    if (
      !(
        await Promise.all(
          participantIds.map((id) => areFriends(currentUserId, id)),
        )
      ).every(Boolean)
    )
      return {
        success: false,
        error: "You can only start conversations with friends.",
      };
    if (name && name.trim().length > 100)
      return {
        success: false,
        error: "Group names must be 100 characters or fewer.",
      };
    name = name?.trim() || undefined;
    const include = {
      participants: {
        include: {
          user: {
            select: {
              id: true,
              username: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      },
    };
    if (participantIds.length === 1) {
      const dmKey = JSON.stringify([currentUserId, participantIds[0]].sort());
      const conversation = await prisma.$transaction(async (tx) => {
        if (!(await freshFriends(tx, currentUserId, participantIds)))
          return null;
        await lockInboxKey(tx, `dm:${dmKey}`);
        // Adopt an existing conversation from before canonical DM keys were introduced.
        const legacy = await tx.conversation.findFirst({
          where: {
            isGroup: false,
            dmKey: null,
            tripId: null,
            marketplaceListingId: null,
            AND: [
              { participants: { some: { userId: currentUserId } } },
              { participants: { some: { userId: participantIds[0] } } },
              {
                participants: {
                  every: { userId: { in: [currentUserId, participantIds[0]] } },
                },
              },
            ],
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        if (legacy) {
          await tx.conversation.updateMany({
            where: { id: legacy.id, dmKey: null },
            data: { dmKey },
          });
        }
        const conversation = await tx.conversation.upsert({
          where: { dmKey },
          create: {
            dmKey,
            isGroup: false,
            participants: {
              create: [currentUserId, participantIds[0]].map((userId) => ({
                userId,
              })),
            },
          },
          update: {},
          include,
        });
        await tx.conversationParticipant.updateMany({
          where: { conversationId: conversation.id, userId: currentUserId },
          data: { isArchived: false },
        });
        return conversation;
      });
      return conversation
        ? { success: true, data: conversation }
        : {
            success: false,
            error: "You can only start conversations with current friends.",
            code: "FORBIDDEN" as const,
          };
    }

    // Create new conversation
    const isGroup = participantIds.length > 1;
    const conversation = await prisma.$transaction(async (tx) => {
      if (!(await freshFriends(tx, currentUserId, participantIds))) return null;
      return tx.conversation.create({
        data: {
          isGroup,
          name: isGroup ? name || "Group Chat" : null,
          participants: {
            create: [
              { userId: currentUserId },
              ...participantIds.map((id) => ({ userId: id })),
            ],
          },
        },
        include: {
          participants: {
            include: {
              user: {
                select: {
                  id: true,
                  username: true,
                  fullName: true,
                  avatarUrl: true,
                },
              },
            },
          },
        },
      });
    });
    return conversation
      ? { success: true, data: conversation }
      : {
          success: false,
          error: "You can only start conversations with current friends.",
          code: "FORBIDDEN" as const,
        };
  } catch {
    console.error(JSON.stringify({ event: "failed_to_create_conversation" }));
    return { success: false, error: "Failed to create conversation" };
  }
}

// Send a message (with optional reply)
export async function sendMessage(
  conversationId: string,
  senderId: string,
  content: string,
  replyToId?: string,
  clientMessageId?: string,
) {
  try {
    if (
      clientMessageId &&
      (clientMessageId.length > 100 ||
        !/^[a-zA-Z0-9_-]+$/.test(clientMessageId))
    )
      return { success: false, error: "Invalid message identifier." };
    content = content.trim();
    if (!content || content.length > 5000)
      return {
        success: false,
        error: "Messages must contain between 1 and 5,000 characters.",
      };
    if (!(await isConversationParticipant(conversationId, senderId)))
      return { success: false, error: "Unauthorized" };
    if (
      replyToId &&
      !(await prisma.message.findFirst({
        where: { id: replyToId, conversationId, deletedAt: null },
        select: { id: true },
      }))
    )
      return {
        success: false,
        error: "The message you are replying to is unavailable.",
      };
    // A retry hint avoids charging a successful retry again. Only the locked
    // transaction below may return message data or validate this identifier.
    const retry = clientMessageId ? await prisma.message.findUnique({
      where: { senderId_clientMessageId: { senderId, clientMessageId } },
      select: { id: true },
    }) : null;
    if (!retry) {
      const { allowed } = await checkRateLimit(`msg:${senderId}`, 60, 60 * 1000);
      if (!allowed) return {
        success: false,
        error: "You are sending messages too quickly. Please slow down.",
      };
    }
    const message = await prisma.$transaction(async (tx) => {
      // Serialize deliveries per conversation; retries are checked inside this lock.
      if (!(await lockMessageAccess(tx, conversationId, senderId)))
        return { denied: true as const };
      if (
        replyToId &&
        !(await tx.message.findFirst({
          where: { id: replyToId, conversationId, deletedAt: null },
          select: { id: true },
        }))
      )
        return { invalidReply: true as const };
      const existing = clientMessageId
        ? await tx.message.findUnique({
            where: { senderId_clientMessageId: { senderId, clientMessageId } },
            include: messageInclude,
          })
        : null;
      if (existing) {
        if (
          existing.conversationId !== conversationId ||
          existing.content !== content ||
          existing.replyToId !== (replyToId || null)
        )
          return { invalidIdentifier: true as const };
        return existing;
      }
      const createdAt = new Date();
      const created = await tx.message.create({
        data: {
          conversationId,
          senderId,
          content,
          replyToId,
          clientMessageId,
          createdAt,
          updatedAt: createdAt,
        },
        include: messageInclude,
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: created.createdAt },
      });
      await tx.conversationParticipant.updateMany({
        where: { conversationId },
        data: { isArchived: false },
      });
      await tx.conversationParticipant.updateMany({
        where: {
          userId: senderId,
          conversationId,
          lastReadSequence: { lt: created.sequence },
        },
        data: {
          lastReadAt: created.createdAt,
          lastReadSequence: created.sequence,
        },
      });
      return created;
    });

    if ("denied" in message)
      return {
        success: false,
        error: "Unauthorized",
        code: "FORBIDDEN" as const,
      };
    if ("invalidIdentifier" in message)
      return { success: false, error: "Message identifier already used.", code: "CONFLICT" as const };
    if ("invalidReply" in message)
      return {
        success: false,
        error: "The message you are replying to is unavailable.",
        code: "BAD_REQUEST" as const,
      };
    return { success: true, data: message };
  } catch {
    console.error(JSON.stringify({ event: "failed_to_send_message" }));
    return { success: false, error: "Failed to send message" };
  }
}

// Archive a conversation for a specific user
export async function archiveConversation(
  conversationId: string,
  userId: string,
) {
  try {
    return await prisma.$transaction(async tx => {
      if (!(await lockMessageAccess(tx, conversationId, userId)))
        return { success: false, error: "This conversation is unavailable.", code: "FORBIDDEN" as const };
      await tx.conversationParticipant.update({
        where: { userId_conversationId: { userId, conversationId } },
        data: { isArchived: true },
      });
      return { success: true };
    });
  } catch {
    return { success: false, error: "Failed to archive" };
  }
}

/** Relational lifecycle checks run before pagination; no global deleting-ID list. */
function availableConversationSql(userId: string) {
  return Prisma.sql`
    EXISTS (SELECT 1 FROM "ConversationParticipant" cp WHERE cp."conversationId" = c.id AND cp."userId" = ${userId} AND NOT cp."isArchived")
    AND (c."tripId" IS NULL OR EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = c."tripId" AND p."userId" = ${userId} AND p.status = 'ACCEPTED'))
    AND (c."isGroup" OR NOT EXISTS (
      SELECT 1 FROM "ConversationParticipant" other JOIN "AccountDeletionJob" d ON d."userId" = other."userId"
      WHERE other."conversationId" = c.id
    ))
    AND (c."isGroup" OR NOT EXISTS (
      SELECT 1 FROM "ConversationParticipant" other JOIN "Friendship" f
      ON (f."userId" = ${userId} AND f."friendId" = other."userId") OR (f."friendId" = ${userId} AND f."userId" = other."userId")
      WHERE other."conversationId" = c.id AND f.status = 'BLOCKED'
    ))`;
}

export async function availableConversationIds(
  tx: MessageDb,
  userId: string,
  after?: { id: string; updatedAt: Date } | null,
  conversationId?: string,
) {
  const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT c.id FROM "Conversation" c WHERE ${availableConversationSql(userId)}
    ${conversationId ? Prisma.sql`AND c.id = ${conversationId}` : Prisma.empty}
    ${after ? Prisma.sql`AND (c."updatedAt" < ${after.updatedAt} OR (c."updatedAt" = ${after.updatedAt} AND c.id < ${after.id}))` : Prisma.empty}
    ORDER BY c."updatedAt" DESC, c.id DESC LIMIT ${conversationId ? 1 : 31}
  `);
  return rows.map((row) => row.id);
}

async function inboxCallerActive(tx: MessageDb, userId: string) {
  return !(await tx.accountDeletionJob.findUnique({
    where: { userId },
    select: { id: true },
  }));
}
const inboxDenied = {
  success: false as const,
  data: undefined,
  error: "This account is being removed.",
  code: "FORBIDDEN" as const,
  nextCursor: null,
  count: 0,
};

function conversationSummary(userId: string) {
  return {
    id: true,
    name: true,
    isGroup: true,
    updatedAt: true,
    createdAt: true,
    tripId: true,
    participants: {
      // A group sidebar needs its title and the viewer's read marker; a DM also
      // needs the other person's name/avatar. Never send a group's whole roster.
      where: { OR: [{ userId }, { conversation: { isGroup: false } }] },
      select: {
        userId: true,
        lastReadAt: true,
        lastReadSequence: true,
        user: {
          select: { id: true, username: true, fullName: true, avatarUrl: true },
        },
      },
    },
    messages: {
      take: 1,
      where: { deletedAt: null },
      orderBy: { sequence: "desc" as const },
      select: {
        id: true,
        content: true,
        senderId: true,
        sequence: true,
        createdAt: true,
        deletedAt: true,
      },
    },
  } satisfies Prisma.ConversationSelect;
}

function parseConversationCursor(cursor?: string) {
  if (!cursor) return null;
  if (cursor.length > 300) throw new Error("Invalid conversation cursor");
  const value = JSON.parse(cursor) as { id?: unknown; updatedAt?: unknown };
  if (
    typeof value.id !== "string" ||
    !value.id ||
    value.id.length > 100 ||
    typeof value.updatedAt !== "string"
  )
    throw new Error("Invalid conversation cursor");
  const updatedAt = new Date(value.updatedAt);
  if (!Number.isFinite(updatedAt.getTime()))
    throw new Error("Invalid conversation cursor");
  return { id: value.id, updatedAt };
}

export async function getConversationPage(userId: string, cursor?: string) {
  try {
    const after = parseConversationCursor(cursor);
    return await prisma.$transaction(
      async (tx) => {
        if (!(await inboxCallerActive(tx, userId))) return inboxDenied;
        const ids = await availableConversationIds(tx, userId, after);
        const rows = await tx.conversation.findMany({
          where: { id: { in: ids } },
          select: conversationSummary(userId),
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: 31,
        });
        const data = rows.slice(0, 30);
        const last = data.at(-1);
        return {
          success: true as const,
          data,
          nextCursor:
            rows.length > 30 && last
              ? JSON.stringify({
                  id: last.id,
                  updatedAt: last.updatedAt.toISOString(),
                })
              : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false as const,
      data: undefined,
      error: "Could not load conversations.",
      nextCursor: null,
    };
  }
}

/** Native API preserves full conversation/participant fields, with bounded pages. */
export async function getConversations(userId: string, cursor?: string) {
  try {
    const after = parseConversationCursor(cursor);
    return await prisma.$transaction(
      async (tx) => {
        if (!(await inboxCallerActive(tx, userId))) return inboxDenied;
        const ids = await availableConversationIds(tx, userId, after);
        const activeParticipants = ids.length
          ? await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT cp.id FROM "ConversationParticipant" cp
        WHERE cp."conversationId" IN (${Prisma.join(ids)})
        AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = cp."userId")
      `)
          : [];
        const rows = await tx.conversation.findMany({
          where: { id: { in: ids } },
          include: {
            participants: {
              where: {
                id: { in: activeParticipants.map((person) => person.id) },
              },
              include: {
                user: {
                  select: {
                    id: true,
                    username: true,
                    fullName: true,
                    avatarUrl: true,
                  },
                },
              },
            },
            messages: {
              take: 1,
              where: { deletedAt: null },
              orderBy: { sequence: "desc" },
            },
          },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: 31,
        });
        const data = rows.slice(0, 30),
          last = data.at(-1);
        return {
          success: true as const,
          data,
          nextCursor:
            rows.length > 30 && last
              ? JSON.stringify({
                  id: last.id,
                  updatedAt: last.updatedAt.toISOString(),
                })
              : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false as const,
      data: undefined,
      error: "Could not load conversations.",
      nextCursor: null,
    };
  }
}

/** Resolve deep links independently of the first sidebar page. */
export async function getConversation(userId: string, conversationId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (!(await inboxCallerActive(tx, userId))) return inboxDenied;
        const ids = await availableConversationIds(
          tx,
          userId,
          null,
          conversationId,
        );
        const data = await tx.conversation.findFirst({
          where: { id: { in: ids } },
          select: conversationSummary(userId),
        });
        return data
          ? { success: true as const, data }
          : {
              success: false as const,
              data: undefined,
              error: "This conversation is unavailable.",
            };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false as const,
      data: undefined,
      error: "Could not load conversation.",
    };
  }
}

export async function editMessage(
  messageId: string,
  userId: string,
  newContent: string,
) {
  try {
    newContent = newContent.trim();
    if (!newContent || newContent.length > 5000)
      return {
        success: false,
        error: "Messages must contain between 1 and 5,000 characters.",
      };
    const message = await prisma.message.findUnique({
      where: { id: messageId },
    });
    if (
      !message ||
      message.deletedAt ||
      message.senderId !== userId ||
      !(await isConversationParticipant(message.conversationId, userId))
    )
      return { success: false, error: "Unauthorized" };

    return await prisma.$transaction(async (tx) => {
      if (!(await lockMessageAccess(tx, message.conversationId, userId)))
        return {
          success: false,
          error: "Unauthorized",
          code: "FORBIDDEN" as const,
        };
      const changed = await tx.message.updateMany({
        where: { id: messageId, senderId: userId, deletedAt: null },
        data: { content: newContent },
      });
      if (!changed.count)
        return {
          success: false,
          error: "This message was deleted.",
          code: "CONFLICT" as const,
        };
      const updated = await tx.message.findUniqueOrThrow({
        where: { id: messageId },
      });
      return { success: true, data: updated };
    });
  } catch {
    return { success: false, error: "Failed to edit" };
  }
}

export async function deleteMessage(messageId: string, userId: string) {
  try {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
    });
    if (
      !message ||
      message.deletedAt ||
      message.senderId !== userId ||
      !(await isConversationParticipant(message.conversationId, userId))
    )
      return { success: false, error: "Unauthorized" };

    return await prisma.$transaction(async (tx) => {
      if (!(await lockMessageAccess(tx, message.conversationId, userId)))
        return {
          success: false,
          error: "Unauthorized",
          code: "FORBIDDEN" as const,
        };
      await tx.message.updateMany({
        where: { id: messageId, senderId: userId, deletedAt: null },
        data: { deletedAt: new Date(), content: "This message was deleted" },
      });
      return { success: true };
    });
  } catch {
    return { success: false, error: "Failed to delete" };
  }
}

export async function reactToMessage(
  messageId: string,
  userId: string,
  emoji: string,
) {
  try {
    if (!(await canAccessMessage(messageId, userId)))
      return { success: false, error: "Unauthorized" };
    if (!emoji.trim() || emoji.length > 32)
      return { success: false, error: "Invalid reaction" };
    if (
      !(await prisma.message.findFirst({
        where: { id: messageId, deletedAt: null },
        select: { id: true },
      }))
    )
      return { success: false, error: "Message unavailable" };
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { conversationId: true },
    });
    if (!message) return { success: false, error: "Message unavailable" };
    return await prisma.$transaction(async (tx) => {
      if (!(await lockMessageAccess(tx, message.conversationId, userId)))
        return {
          success: false,
          error: "Unauthorized",
          code: "FORBIDDEN" as const,
        };
      if (
        !(await tx.message.findFirst({
          where: {
            id: messageId,
            conversationId: message.conversationId,
            deletedAt: null,
          },
          select: { id: true },
        }))
      )
        return { success: false, error: "Message unavailable" };
      const existing = await tx.reaction.findUnique({
        where: { userId_messageId_emoji: { userId, messageId, emoji } },
      });
      if (existing) await tx.reaction.delete({ where: { id: existing.id } });
      else await tx.reaction.create({ data: { userId, messageId, emoji } });
      return { success: true };
    });
  } catch {
    return { success: false, error: "Failed to react" };
  }
}

async function readMessagePage(
  db: MessageDb,
  conversationId: string,
  cursor?: string,
  limit = 30,
) {
  try {
    limit = Math.min(
      100,
      Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 30),
    );
    let beforeSequence: number | undefined;
    if (cursor) {
      if (/^sequence:[1-9][0-9]*$/.test(cursor)) {
        beforeSequence = Number(cursor.slice(9));
        if (
          !Number.isSafeInteger(beforeSequence) ||
          beforeSequence > 2147483647
        )
          return {
            success: false,
            data: [],
            nextCursor: null,
            error: "Invalid message cursor",
          };
      } else {
        // Continue accepting legacy message-ID cursors from existing API clients.
        const anchor = await db.message.findFirst({
          where: { id: cursor, conversationId },
          select: { sequence: true },
        });
        if (!anchor)
          return {
            success: false,
            data: [],
            nextCursor: null,
            error: "Invalid message cursor",
          };
        beforeSequence = anchor.sequence;
      }
    }
    const messages = await db.message.findMany({
      where: {
        conversationId,
        ...(beforeSequence !== undefined
          ? { sequence: { lt: beforeSequence } }
          : {}),
      },
      take: limit + 1,
      orderBy: { sequence: "desc" },
      include: {
        sender: {
          select: { id: true, username: true, fullName: true, avatarUrl: true },
        },
        replyTo: {
          select: {
            id: true,
            content: true,
            sender: { select: { username: true } },
          },
        },
        reactions: {
          include: {
            user: { select: { id: true, username: true } },
          },
        },
      },
    });

    const hasMore = messages.length > limit;
    const page = messages.slice(0, limit);
    const nextCursor = hasMore
      ? `sequence:${page[page.length - 1].sequence}`
      : null;

    return {
      success: true,
      data: page.reverse(),
      nextCursor,
    };
  } catch {
    console.error(JSON.stringify({ event: "failed_to_fetch_messages" }));
    return {
      success: false,
      data: [],
      nextCursor: null,
      error: "Failed to fetch messages",
    };
  }
}

export async function getMessages(
  conversationId: string,
  cursor?: string,
  limit = 30,
) {
  return readMessagePage(prisma, conversationId, cursor, limit);
}

/** Access and all history data are read from the same snapshot. */
export async function getAuthorizedMessages(
  conversationId: string,
  userId: string,
  cursor?: string,
  limit = 30,
) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (
          (await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })) ||
          !(await availableConversationIds(tx, userId, null, conversationId))
            .length
        )
          return {
            success: false,
            data: [],
            nextCursor: null,
            error: "Unauthorized",
            code: "FORBIDDEN" as const,
          };
        return readMessagePage(tx, conversationId, cursor, limit);
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false,
      data: [],
      nextCursor: null,
      error: "Could not load messages.",
    };
  }
}

export async function markAsRead(
  conversationId: string,
  userId: string,
  throughMessageId?: string,
) {
  try {
    return await prisma.$transaction(async tx => {
      if (!(await lockMessageAccess(tx, conversationId, userId)))
        return { success: false, error: "This conversation is unavailable.", code: "FORBIDDEN" as const };
      const latest = throughMessageId
        ? await tx.message.findFirst({
            where: { id: throughMessageId, conversationId },
            select: { createdAt: true, sequence: true },
          })
        : await tx.message.findFirst({
            where: { conversationId },
            orderBy: { sequence: "desc" },
            select: { createdAt: true, sequence: true },
          });
      if (throughMessageId && !latest)
        return { success: false, error: "Invalid read marker" };
      if (latest)
        await tx.conversationParticipant.updateMany({
          where: {
            userId,
            conversationId,
            lastReadSequence: { lt: latest.sequence },
          },
          data: {
            lastReadAt: latest.createdAt,
            lastReadSequence: latest.sequence,
          },
        });
      return { success: true };
    });
  } catch {
    return { success: false, error: "Could not mark conversation read." };
  }
}

export async function getUnreadMessageCount(userId: string) {
  try {
    // One indexed query instead of one count per conversation.
    return await prisma.$transaction(
      async (tx) => {
        if (!(await inboxCallerActive(tx, userId))) return inboxDenied;
        const rows = await tx.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) AS count FROM "ConversationParticipant" cp
        JOIN "Conversation" c ON c.id = cp."conversationId"
        WHERE cp."userId" = ${userId} AND NOT cp."isArchived"
        AND ${availableConversationSql(userId)}
        AND EXISTS (SELECT 1 FROM "Message" m WHERE m."conversationId" = c.id AND m."senderId" <> ${userId} AND m."deletedAt" IS NULL AND m."sequence" > cp."lastReadSequence")
      `;
        return { success: true, count: Number(rows[0].count) };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    console.error(
      JSON.stringify({ event: "failed_to_get_unread_message_count" }),
    );
    return { success: false, count: 0 };
  }
}

export async function getOrCreateTripConversation(
  tripId: string,
  currentUserId: string,
) {
  try {
    const conversation = await prisma.$transaction(async (tx) => {
      await lockInboxKey(tx, `trip-chat:${tripId}`);
      // Invitations use trip -> account locks. Read the roster only after
      // taking the same trip lock, so an accepted member cannot be removed by
      // an opener that captured an older roster.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;
      const trip = await tx.trip.findUnique({
        where: { id: tripId },
        select: {
          name: true,
          organizerId: true,
          participants: { where: { status: "ACCEPTED" }, select: { userId: true } },
        },
      });
      if (!trip || !trip.participants.some(person => person.userId === currentUserId)) return null;
      const roster = [...new Set(trip.participants.map(person => person.userId))].sort();
      const accounts = [...new Set([...roster, trip.organizerId])].sort();
      for (const userId of accounts)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      const deleting = new Set((await tx.accountDeletionJob.findMany({
        where: { userId: { in: accounts } }, select: { userId: true },
      })).map(job => job.userId));
      if (deleting.has(currentUserId) || deleting.has(trip.organizerId)) return null;
      const allUserIds = roster.filter(userId => !deleting.has(userId));
      const row = await tx.conversation.upsert({
        where: { tripId },
        create: {
          isGroup: true,
          name: `Trip: ${trip.name}`,
          tripId,
          participants: { create: allUserIds.map((userId) => ({ userId })) },
        },
        update: {
          name: `Trip: ${trip.name}`,
          participants: {
            deleteMany: { userId: { notIn: allUserIds } },
            createMany: {
              data: allUserIds.map((userId) => ({ userId })),
              skipDuplicates: true,
            },
          },
        },
      });
      await tx.conversationParticipant.updateMany({
        where: { conversationId: row.id, userId: currentUserId },
        data: { isArchived: false },
      });
      return row;
    });
    if (!conversation) return {
      success: false, code: "FORBIDDEN" as const,
      error: "Join an available trip before opening its chat.",
    };
    return { success: true, conversationId: conversation.id };
  } catch {
    console.error(JSON.stringify({ event: "failed_to_get_create_trip_chat" }));
    return { success: false, error: "Failed to open trip chat." };
  }
}

/**
 * Guard used by the API layer: a message can only be interacted with by
 * participants of its conversation.
 */
export async function canAccessMessage(messageId: string, userId: string) {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { conversationId: true },
  });

  if (!message) return false;
  return isConversationParticipant(message.conversationId, userId);
}

/**
 * Membership guard used by the API layer: only participants may read or
 * write a conversation.
 */
export async function isConversationParticipant(
  conversationId: string,
  userId: string,
) {
  if (
    await prisma.accountDeletionJob.findUnique({
      where: { userId },
      select: { id: true },
    })
  )
    return false;
  const participant = await prisma.conversationParticipant.findUnique({
    where: {
      userId_conversationId: { userId, conversationId },
    },
    select: {
      userId: true,
      conversation: {
        select: {
          tripId: true,
          isGroup: true,
          participants: { select: { userId: true } },
        },
      },
    },
  });

  if (!participant) return false;
  if (!participant.conversation.isGroup) {
    const otherIds = participant.conversation.participants
      .map((p) => p.userId)
      .filter((id) => id !== userId);
    if (
      await prisma.friendship.findFirst({
        where: {
          status: "BLOCKED",
          OR: [
            { userId, friendId: { in: otherIds } },
            { friendId: userId, userId: { in: otherIds } },
          ],
        },
        select: { id: true },
      })
    )
      return false;
  }
  return (
    !participant.conversation.tripId ||
    (await isTripParticipant(participant.conversation.tripId, userId))
  );
}

export async function getMessage(messageId: string, userId: string) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        if (!(await inboxCallerActive(tx, userId))) return inboxDenied;
        const message = await tx.message.findUnique({
          where: { id: messageId },
          select: { conversationId: true },
        });
        if (
          !message ||
          !(
            await availableConversationIds(
              tx,
              userId,
              null,
              message.conversationId,
            )
          ).length
        )
          return {
            success: false,
            data: undefined,
            error: "Unauthorized",
            code: "FORBIDDEN" as const,
          };
        const data = await tx.message.findUnique({
          where: { id: messageId },
          include: messageInclude,
        });
        return data
          ? { success: true, data }
          : { success: false, data: undefined, error: "Message unavailable" };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false,
      data: undefined,
      error: "Could not load message.",
    };
  }
}
