import { isTripParticipant } from './trips'
import { areFriends } from './social'
import { prisma } from '@/lib/prisma'
import { checkRateLimit } from '@/lib/rate-limit'

// Create a new conversation (DM or Group) or return existing DM
export async function createConversation(
  currentUserId: string,
  participantIds: string[],
  name?: string,
) {
  try {
    participantIds = [...new Set(participantIds)].filter((id) => id !== currentUserId)
    if (!participantIds.length || participantIds.length > 50)
      return { success: false, error: 'Choose between 1 and 50 friends.' }
    if (
      !(await Promise.all(participantIds.map((id) => areFriends(currentUserId, id)))).every(Boolean)
    )
      return { success: false, error: 'You can only start conversations with friends.' }
    if (name && name.trim().length > 100)
      return { success: false, error: 'Group names must be 100 characters or fewer.' }
    name = name?.trim() || undefined
    // If it's a DM (only 1 other person), check if one already exists
    if (participantIds.length === 1 && !name) {
      const otherUserId = participantIds[0]

      const existingConversations = await prisma.conversation.findMany({
        where: {
          isGroup: false,
          participants: {
            every: {
              userId: { in: [currentUserId, otherUserId] },
            },
          },
        },
        include: {
          participants: {
            include: {
              user: {
                select: { id: true, username: true, fullName: true, avatarUrl: true },
              },
            },
          },
        },
      })

      // Filter for exact match of 2 participants
      const exactMatch = existingConversations.find((c) => c.participants.length === 2)

      if (exactMatch) {
        return { success: true, data: exactMatch }
      }
    }

    // Create new conversation
    const isGroup = participantIds.length > 1
    const conversation = await prisma.conversation.create({
      data: {
        isGroup,
        name: isGroup ? name || 'Group Chat' : null,
        participants: {
          create: [{ userId: currentUserId }, ...participantIds.map((id) => ({ userId: id }))],
        },
      },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, username: true, fullName: true, avatarUrl: true },
            },
          },
        },
      },
    })

    return { success: true, data: conversation }
  } catch (error) {
    console.error('Failed to create conversation:', error)
    return { success: false, error: 'Failed to create conversation' }
  }
}

// Send a message (with optional reply)
export async function sendMessage(
  conversationId: string,
  senderId: string,
  content: string,
  replyToId?: string,
) {
  try {
    content = content.trim()
    if (!content || content.length > 5000)
      return { success: false, error: 'Messages must contain between 1 and 5,000 characters.' }
    if (!(await isConversationParticipant(conversationId, senderId)))
      return { success: false, error: 'Unauthorized' }
    if (
      replyToId &&
      !(await prisma.message.findFirst({
        where: { id: replyToId, conversationId, deletedAt: null },
        select: { id: true },
      }))
    )
      return { success: false, error: 'The message you are replying to is unavailable.' }
    const { allowed } = checkRateLimit(`msg:${senderId}`, 60, 60 * 60 * 1000)
    if (!allowed)
      return { success: false, error: 'You are sending messages too quickly. Please slow down.' }
    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: { conversationId, senderId, content, replyToId },
        include: {
          replyTo: { select: { id: true, content: true, sender: { select: { username: true } } } },
        },
      })
      await tx.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: created.createdAt },
      })
      await tx.conversationParticipant.updateMany({
        where: { conversationId },
        data: { isArchived: false },
      })
      await tx.conversationParticipant.update({
        where: { userId_conversationId: { userId: senderId, conversationId } },
        data: { lastReadAt: created.createdAt },
      })
      return created
    })

    return { success: true, data: message }
  } catch (error) {
    console.error('Failed to send message:', error)
    return { success: false, error: 'Failed to send message' }
  }
}

// Archive a conversation for a specific user
export async function archiveConversation(conversationId: string, userId: string) {
  try {
    await prisma.conversationParticipant.update({
      where: {
        userId_conversationId: {
          userId,
          conversationId,
        },
      },
      data: { isArchived: true },
    })
    return { success: true }
  } catch {
    return { success: false, error: 'Failed to archive' }
  }
}

export async function getConversations(userId: string) {
  try {
    const conversations = await prisma.conversation.findMany({
      where: {
        participants: {
          some: {
            userId: userId,
            isArchived: false,
          },
        },
      },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, username: true, fullName: true, avatarUrl: true },
            },
          },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    })
    return { success: true, data: conversations }
  } catch (error) {
    console.error('Failed to get conversations:', error)
    return { success: false, error: 'Failed to fetch conversations' }
  }
}

export async function editMessage(messageId: string, userId: string, newContent: string) {
  try {
    newContent = newContent.trim()
    if (!newContent || newContent.length > 5000)
      return { success: false, error: 'Messages must contain between 1 and 5,000 characters.' }
    const message = await prisma.message.findUnique({ where: { id: messageId } })
    if (!message || message.deletedAt || message.senderId !== userId)
      return { success: false, error: 'Unauthorized' }

    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { content: newContent },
    })

    return { success: true, data: updated }
  } catch {
    return { success: false, error: 'Failed to edit' }
  }
}

export async function deleteMessage(messageId: string, userId: string) {
  try {
    const message = await prisma.message.findUnique({ where: { id: messageId } })
    if (!message || message.deletedAt || message.senderId !== userId)
      return { success: false, error: 'Unauthorized' }

    // Soft delete
    await prisma.message.update({
      where: { id: messageId },
      data: {
        deletedAt: new Date(),
        content: 'This message was deleted',
      },
    })

    return { success: true }
  } catch {
    return { success: false, error: 'Failed to delete' }
  }
}

export async function reactToMessage(messageId: string, userId: string, emoji: string) {
  try {
    if (!(await canAccessMessage(messageId, userId)))
      return { success: false, error: 'Unauthorized' }
    if (!emoji.trim() || emoji.length > 32) return { success: false, error: 'Invalid reaction' }
    if (
      !(await prisma.message.findFirst({
        where: { id: messageId, deletedAt: null },
        select: { id: true },
      }))
    )
      return { success: false, error: 'Message unavailable' }
    // Toggle logic: if exists, remove it. If not, add it.
    const existing = await prisma.reaction.findUnique({
      where: { userId_messageId_emoji: { userId, messageId, emoji } },
    })

    if (existing) {
      await prisma.reaction.delete({ where: { id: existing.id } })
    } else {
      await prisma.reaction.create({
        data: { userId, messageId, emoji },
      })
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Failed to react' }
  }
}

export async function getMessages(conversationId: string, cursor?: string, limit = 30) {
  try {
    limit = Math.min(100, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 30))
    if (
      cursor &&
      !(await prisma.message.findFirst({
        where: { id: cursor, conversationId },
        select: { id: true },
      }))
    )
      return { success: false, data: [], nextCursor: null, error: 'Invalid message cursor' }
    const messages = await prisma.message.findMany({
      where: { conversationId },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
    })

    const nextCursor = messages.length === limit ? messages[messages.length - 1].id : null

    return {
      success: true,
      data: messages.reverse(),
      nextCursor,
    }
  } catch (error) {
    console.error('Failed to fetch messages:', error)
    return { success: false, data: [], nextCursor: null, error: 'Failed to fetch messages' }
  }
}

export async function markAsRead(conversationId: string, userId: string) {
  try {
    // Find participant record
    await prisma.conversationParticipant.update({
      where: {
        userId_conversationId: {
          userId,
          conversationId,
        },
      },
      data: {
        lastReadAt: new Date(),
      },
    })
    return { success: true }
  } catch {
    return { success: false }
  }
}

export async function getUnreadMessageCount(userId: string) {
  try {
    const participated = await prisma.conversationParticipant.findMany({
      where: { userId, isArchived: false },
      select: { conversationId: true, lastReadAt: true },
    })
    const unread = await Promise.all(
      participated.map((participant) =>
        prisma.message.count({
          where: {
            conversationId: participant.conversationId,
            senderId: { not: userId },
            deletedAt: null,
            createdAt: { gt: participant.lastReadAt },
          },
        }),
      ),
    )
    const count = unread.filter((value) => value > 0).length

    return { success: true, count }
  } catch (error) {
    console.error('Failed to get unread message count:', error)
    return { success: false, count: 0 }
  }
}

export async function getOrCreateTripConversation(tripId: string, currentUserId: string) {
  try {
    if (!(await isTripParticipant(tripId, currentUserId)))
      return { success: false, error: 'Join this trip before opening its chat.' }
    // 1. Check if conversation already linked
    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
      include: {
        conversation: true,
        participants: { where: { status: 'ACCEPTED' }, select: { userId: true } },
      },
    })

    if (!trip) return { success: false, error: 'Trip not found' }

    if (trip.conversation) {
      await prisma.conversationParticipant.upsert({
        where: {
          userId_conversationId: { userId: currentUserId, conversationId: trip.conversation.id },
        },
        create: { userId: currentUserId, conversationId: trip.conversation.id },
        update: { isArchived: false },
      })
      return { success: true, conversationId: trip.conversation.id }
    }

    // 2. Create new conversation
    const allUserIds = new Set(trip.participants.map((p: { userId: string }) => p.userId))
    allUserIds.add(currentUserId) // Ensure current user is in

    const conversation = await prisma.conversation.create({
      data: {
        isGroup: true,
        name: `Trip: ${trip.name}`,
        tripId: trip.id,
        participants: {
          create: Array.from(allUserIds).map((userId) => ({ userId })),
        },
      },
    })

    return { success: true, conversationId: conversation.id }
  } catch (error) {
    console.error('Failed to get/create trip chat:', error)
    return { success: false, error: 'Failed to open trip chat.' }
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
  })

  if (!message) return false
  return isConversationParticipant(message.conversationId, userId)
}

/**
 * Membership guard used by the API layer: only participants may read or
 * write a conversation.
 */
export async function isConversationParticipant(conversationId: string, userId: string) {
  const participant = await prisma.conversationParticipant.findUnique({
    where: {
      userId_conversationId: { userId, conversationId },
    },
    select: { userId: true, conversation: { select: { tripId: true } } },
  })

  if (!participant) return false
  return (
    !participant.conversation.tripId ||
    (await isTripParticipant(participant.conversation.tripId, userId))
  )
}
