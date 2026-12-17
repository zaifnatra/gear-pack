"use server";

import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";

import * as messageSync from "@/lib/services/message-sync";
import * as messagesService from "@/lib/services/messages";
import { revalidatePath } from "next/cache";

// Create a new conversation (DM or Group) or return existing DM
export async function createConversation(
  currentUserId: string,
  participantIds: string[],
  name?: string,
) {
  if (!(await getActionUserId(currentUserId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.createConversation(
    currentUserId,
    participantIds,
    name,
  );
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

// Send a message (with optional reply)
export async function sendMessage(
  conversationId: string,
  senderId: string,
  content: string,
  replyToId?: string,
  clientMessageId?: string,
) {
  if (!(await getActionUserId(senderId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.sendMessage(
    conversationId,
    senderId,
    content,
    replyToId,
    clientMessageId,
  );
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

// Archive a conversation for a specific user
export async function archiveConversation(
  conversationId: string,
  userId: string,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.archiveConversation(
    conversationId,
    userId,
  );
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

export async function getConversations(userId: string, cursor?: string) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return messagesService.getConversationPage(userId, cursor);
}

export async function editMessage(
  messageId: string,
  userId: string,
  newContent: string,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.editMessage(
    messageId,
    userId,
    newContent,
  );
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

export async function deleteMessage(messageId: string, userId: string) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.deleteMessage(messageId, userId);
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

export async function reactToMessage(
  messageId: string,
  userId: string,
  emoji: string,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.reactToMessage(messageId, userId, emoji);
  if (result.success) revalidatePath("/dashboard/messages");
  return result;
}

export async function getMessages(
  conversationId: string,
  cursor?: string,
  limit = 30,
) {
  const userId = await getActionUserId();
  if (!userId)
    return { ...unauthorizedAction, data: [], nextCursor: null, code: "UNAUTHENTICATED" as const };
  return messagesService.getAuthorizedMessages(
    conversationId,
    userId,
    cursor,
    limit,
  );
}

export async function markAsRead(
  conversationId: string,
  userId: string,
  throughMessageId?: string,
) {
  if (!(await getActionUserId(userId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return messagesService.markAsRead(conversationId, userId, throughMessageId);
}

export async function getUnreadMessageCount(userId: string) {
  if (!(await getActionUserId(userId)))
    return {
      ...unauthorizedAction,
      code: "UNAUTHENTICATED" as const,
      count: 0,
    };
  return messagesService.getUnreadMessageCount(userId);
}

export async function getOrCreateTripConversation(
  tripId: string,
  currentUserId: string,
) {
  if (!(await getActionUserId(currentUserId))) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await messagesService.getOrCreateTripConversation(
    tripId,
    currentUserId,
  );
  if (result.success) revalidatePath(`/dashboard/trips/${tripId}`);
  return result;
}

export async function getMessage(messageId: string) {
  const userId = await getActionUserId();
  if (!userId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return messagesService.getMessage(messageId, userId);
}

export async function getConversation(conversationId: string) {
  const userId = await getActionUserId();
  if (!userId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return messagesService.getConversation(userId, conversationId);
}

export async function syncMessages(conversationId: string, cursor?: string) {
  const userId = await getActionUserId();
  if (!userId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return messageSync.syncMessages(conversationId, userId, cursor);
}
