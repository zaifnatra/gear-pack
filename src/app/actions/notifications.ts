"use server";

import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";

import * as notificationsService from "@/lib/services/notifications";
import { revalidatePath } from "next/cache";

export async function getNotifications(userId: string, input?: notificationsService.NotificationPageInput) {
  if (!(await getActionUserId(userId)))
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  return notificationsService.getNotifications(userId, input);
}

export async function getUnreadCount(userId: string) {
  if (!(await getActionUserId(userId)))
    return {
      ...unauthorizedAction,
      count: 0,
      code: "UNAUTHENTICATED" as const,
    };
  return notificationsService.getUnreadCount(userId);
}

export async function markAsRead(notificationId: string) {
  const userId = await getActionUserId();
  if (!userId)
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await notificationsService.markAsRead(notificationId, userId);
  if (result.success) revalidatePath("/dashboard");
  return result;
}

export async function markAllAsRead(userId: string) {
  if (!(await getActionUserId(userId)))
    return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const result = await notificationsService.markAllAsRead(userId);
  if (result.success) revalidatePath("/dashboard");
  return result;
}

export async function getNotificationInbox(userId: string, input?: notificationsService.NotificationPageInput) {
  if (!(await getActionUserId(userId)))
    return { ...unauthorizedAction, data: [], count: 0, nextCursor: null, code: "UNAUTHENTICATED" as const };
  return notificationsService.getNotifications(userId, input);
}
