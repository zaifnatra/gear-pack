import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import * as chat from "@/lib/services/messages";
import * as notifications from "@/lib/services/notifications";
import * as social from "@/lib/services/social";
import {
  createTrip,
  inviteUserToTrip,
  respondToTripInvite,
  deleteTrip,
} from "@/lib/services/trips";
import { blockUser } from "@/lib/services/moderation";
import { createListing, openListingConversation } from "@/lib/services/marketplace";

describe("inbox reliability regressions", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>;
  let friend: typeof owner;
  let other: typeof owner;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    friend = await createTestUser();
    other = await createTestUser();
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: friend.id, status: "ACCEPTED" },
    });
  });
  afterAll(cleanDatabase);
  const dm = async () =>
    (await chat.createConversation(owner.id, [friend.id])).data!.id;
  const trip = async () =>
    (
      await createTrip(owner.id, {
        name: "Crew trip",
        startDate: "2027-01-01",
        type: "OVERNIGHT",
        difficulty: "MODERATE",
      })
    ).data!.id;

  it("concurrent DM creation produces one conversation, even with a supplied group name", async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        chat.createConversation(
          index % 2 ? friend.id : owner.id,
          [index % 2 ? owner.id : friend.id],
          "Ignored for a DM",
        ),
      ),
    );
    expect(results.every((result) => result.success)).toBe(true);
    expect(new Set(results.map((result) => result.data?.id)).size).toBe(1);
    expect(await prisma.conversation.count()).toBe(1);
  });
  it("reopening an archived existing DM restores it to the inbox", async () => {
    const id = await dm();
    await chat.archiveConversation(id, owner.id);
    expect((await chat.getConversations(owner.id)).data).toHaveLength(0);
    expect(
      (await chat.createConversation(owner.id, [friend.id])).data?.id,
    ).toBe(id);
    expect((await chat.getConversations(owner.id)).data).toHaveLength(1);
  });
  it("adopts a pre-migration DM without losing message history", async () => {
    const legacy = await prisma.conversation.create({
      data: {
        participants: { create: [{ userId: owner.id }, { userId: friend.id }] },
        messages: { create: { senderId: owner.id, content: "History" } },
      },
    });
    expect(await dm()).toBe(legacy.id);
    expect((await chat.getMessages(legacy.id)).data[0].content).toBe("History");
  });
  it("keeps a friend DM separate from the pair's marketplace inquiry", async () => {
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { userId: owner.id, categoryId: category.id, name: "Trail tent" },
    });
    const listing = await createListing(owner.id, {
      gearId: gear.id,
      description: "Tent for local pickup",
      priceCents: 10000,
      currency: "CAD",
      pickupArea: "Toronto",
    });
    expect(listing.success).toBe(true);
    const inquiry = await openListingConversation(friend.id, listing.data!.id);
    expect(inquiry.success).toBe(true);
    if (!inquiry.success) throw new Error(inquiry.error);
    const inquiryId = inquiry.conversationId;
    expect((await chat.sendMessage(inquiryId, friend.id, "Can I inspect the tent?")).success).toBe(true);

    const friendDmId = await dm();
    expect(friendDmId).not.toBe(inquiryId);
    expect((await chat.getMessages(friendDmId)).data).toHaveLength(0);
    expect((await chat.getMessages(inquiryId)).data[0].content).toBe("Can I inspect the tent?");
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: inquiryId } })).dmKey).toBeNull();
    expect((await chat.createConversation(friend.id, [owner.id])).data?.id).toBe(friendDmId);
    const reopened = await openListingConversation(friend.id, listing.data!.id);
    expect(reopened.success && reopened.conversationId).toBe(inquiryId);
  });
  it("concurrent retries send one message and preserve rich reply data", async () => {
    const id = await dm();
    const parent = await chat.sendMessage(id, friend.id, "Where?");
    expect(parent.data!.updatedAt.getTime()).toBe(parent.data!.createdAt.getTime());
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        chat.sendMessage(
          id,
          owner.id,
          "Trailhead",
          parent.data!.id,
          "retry-identifier",
        ),
      ),
    );
    expect(results.every((result) => result.success)).toBe(true);
    expect(new Set(results.map((result) => result.data?.id)).size).toBe(1);
    expect(results[0].data?.replyTo?.content).toBe("Where?");
    expect(
      await prisma.message.count({ where: { content: "Trailhead" } }),
    ).toBe(1);
    expect(
      (
        await chat.sendMessage(
          id,
          owner.id,
          "Different content",
          undefined,
          "retry-identifier",
        )
      ).success,
    ).toBe(false);
  });
  it("read markers do not swallow newer messages or move backwards", async () => {
    const id = await dm();
    const first = await chat.sendMessage(id, friend.id, "First");
    const second = await chat.sendMessage(id, friend.id, "Second");
    await chat.markAsRead(id, owner.id, first.data!.id);
    expect((await chat.getUnreadMessageCount(owner.id)).count).toBe(1);
    await chat.markAsRead(id, owner.id, second.data!.id);
    await chat.markAsRead(id, owner.id, first.data!.id);
    expect((await chat.getUnreadMessageCount(owner.id)).count).toBe(0);
  });
  it("keeps the latest live message visible and unread after a newer message is deleted", async () => {
    const id = await dm();
    const live = await chat.sendMessage(id, friend.id, "Bring the tent");
    const deleted = await chat.sendMessage(id, friend.id, "Wrong meeting point");
    expect((await chat.deleteMessage(deleted.data!.id, friend.id)).success).toBe(true);
    const inbox = await chat.getConversations(owner.id);
    expect(inbox.data![0].messages[0].id).toBe(live.data!.id);
    expect(inbox.data![0].messages[0].content).toBe("Bring the tent");
    expect((await chat.getUnreadMessageCount(owner.id)).count).toBe(1);
    expect((await chat.getMessages(id)).data.find(message => message.id === deleted.data!.id)?.deletedAt).not.toBeNull();
  });
  it("does not mark a later message read when timestamps are identical", async () => {
    const id = await dm();
    const timestamp = new Date("2027-01-01T12:00:00Z");
    const first = await prisma.message.create({
      data: {
        conversationId: id,
        senderId: friend.id,
        content: "First",
        createdAt: timestamp,
      },
    });
    await prisma.message.create({
      data: {
        conversationId: id,
        senderId: friend.id,
        content: "Second",
        createdAt: timestamp,
      },
    });
    await chat.markAsRead(id, owner.id, first.id);
    expect((await chat.getUnreadMessageCount(owner.id)).count).toBe(1);
  });
  it("concurrent trip-chat creation produces one shared chat", async () => {
    const id = await trip();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        chat.getOrCreateTripConversation(id, owner.id),
      ),
    );
    expect(results.every((result) => result.success)).toBe(true);
    expect(new Set(results.map((result) => result.conversationId)).size).toBe(
      1,
    );
  });
  it("rejects read markers from another conversation", async () => {
    const id = await dm();
    const otherChat = await prisma.conversation.create({
      data: {
        participants: { create: [{ userId: owner.id }] },
        messages: { create: { senderId: owner.id, content: "Other" } },
      },
      include: { messages: true },
    });
    expect(
      (await chat.markAsRead(id, owner.id, otherChat.messages[0].id)).success,
    ).toBe(false);
  });
  it("returns no phantom older page at an exact page boundary", async () => {
    const id = await dm();
    await chat.sendMessage(id, owner.id, "One");
    await chat.sendMessage(id, owner.id, "Two");
    expect((await chat.getMessages(id, undefined, 2)).nextCursor).toBeNull();
  });
  it("blocks existing direct-chat reads, edits, sends, and unread badges after a block", async () => {
    const id = await dm();
    const sent = await chat.sendMessage(id, owner.id, "Old message");
    await blockUser(friend.id, owner.id);
    expect(await chat.isConversationParticipant(id, owner.id)).toBe(false);
    expect((await chat.sendMessage(id, owner.id, "New message")).success).toBe(
      false,
    );
    expect(
      (await chat.editMessage(sent.data!.id, owner.id, "Updated")).success,
    ).toBe(false);
    expect((await chat.getConversations(owner.id)).data).toHaveLength(0);
    expect((await chat.getUnreadMessageCount(friend.id)).count).toBe(0);
  });
  it("resolving one friend request keeps other request notifications unread", async () => {
    await social.sendFriendRequest(other.id, owner.id);
    const another = await createTestUser();
    await social.sendFriendRequest(another.id, owner.id);
    const request = await prisma.friendship.findUniqueOrThrow({
      where: { userId_friendId: { userId: other.id, friendId: owner.id } },
    });
    await social.respondToFriendRequest(request.id, "ACCEPTED");
    const notes = await notifications.getNotifications(owner.id);
    expect(notes.data!.filter((note) => !note.isRead)).toHaveLength(1);
    expect(notes.data!.find((note) => !note.isRead)?.sourceId).not.toBe(
      request.id,
    );
  });
  it("cancelling a friend request clears its own stale notification", async () => {
    await social.sendFriendRequest(other.id, owner.id);
    const request = await prisma.friendship.findUniqueOrThrow({
      where: { userId_friendId: { userId: other.id, friendId: owner.id } },
    });
    await social.cancelFriendRequest(request.id, other.id);
    expect((await notifications.getUnreadCount(owner.id)).count).toBe(0);
  });
  it("accepting an invite clears its notification and joins an already-existing crew chat", async () => {
    const id = await trip();
    const conversation = await chat.getOrCreateTripConversation(id, owner.id);
    await inviteUserToTrip(id, friend.id, owner.id);
    expect(
      (await notifications.getNotifications(friend.id)).data![0].link,
    ).toBe(`/dashboard/trips/${id}`);
    await respondToTripInvite(id, friend.id, "ACCEPTED");
    expect((await notifications.getUnreadCount(friend.id)).count).toBe(0);
    expect((await chat.getConversations(friend.id)).data![0].id).toBe(
      conversation.conversationId,
    );
  });
  it("a departed crew member cannot see its old trip chat or count it as unread", async () => {
    const id = await trip();
    await inviteUserToTrip(id, friend.id, owner.id);
    await respondToTripInvite(id, friend.id, "ACCEPTED");
    const conversation = await chat.getOrCreateTripConversation(id, owner.id);
    await chat.sendMessage(
      conversation.conversationId!,
      owner.id,
      "Crew message",
    );
    await prisma.participant.delete({
      where: { userId_tripId: { userId: friend.id, tripId: id } },
    });
    expect((await chat.getConversations(friend.id)).data).toHaveLength(0);
    expect((await chat.getUnreadMessageCount(friend.id)).count).toBe(0);
    expect(
      (await chat.markAsRead(conversation.conversationId!, friend.id)).success,
    ).toBe(false);
  });
  it("deleting a trip with a crew chat removes the chat and its messages atomically", async () => {
    const id = await trip();
    const conversation = await chat.getOrCreateTripConversation(id, owner.id);
    await chat.sendMessage(
      conversation.conversationId!,
      owner.id,
      "Crew message",
    );
    expect((await deleteTrip(id, owner.id)).success).toBe(true);
    expect(await prisma.conversation.count()).toBe(0);
    expect(await prisma.message.count()).toBe(0);
  });
  it("prioritizes unread notifications beyond the most recent twenty", async () => {
    await prisma.notification.create({
      data: {
        userId: owner.id,
        type: "SYSTEM",
        message: "Older unread",
        createdAt: new Date("2025-01-01"),
      },
    });
    await prisma.notification.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        userId: owner.id,
        type: "SYSTEM" as const,
        message: `Read ${index}`,
        isRead: true,
      })),
    });
    expect(
      (await notifications.getNotifications(owner.id)).data![0].message,
    ).toBe("Older unread");
  });
});
