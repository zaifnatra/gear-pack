import { afterAll, beforeEach, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import * as chat from "@/lib/services/messages";
import { blockUser } from "@/lib/services/moderation";

let owner: Awaited<ReturnType<typeof createTestUser>>, friend: typeof owner, conversationId: string;
beforeEach(async () => {
  await cleanDatabase();
  owner = await createTestUser();
  friend = await createTestUser();
  await prisma.friendship.create({ data: { userId: owner.id, friendId: friend.id, status: "ACCEPTED" } });
  conversationId = (await chat.createConversation(owner.id, [friend.id])).data!.id;
});
afterAll(cleanDatabase);

it.each(["delete", "react"] as const)("codes %s access denials when a block already exists", async operation => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Private text")).data!;
  await blockUser(friend.id, owner.id);
  const result = operation === "delete" ? await chat.deleteMessage(message.id, owner.id) : await chat.reactToMessage(message.id, owner.id, "🌲");
  expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await prisma.message.findUnique({ where: { id: message.id } })).toMatchObject({ content: "Private text", deletedAt: null });
  expect(await prisma.reaction.count()).toBe(0);
});

it.each(["delete", "react"] as const)("codes %s access denials after membership was removed", async operation => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Private text")).data!;
  await prisma.conversationParticipant.delete({ where: { userId_conversationId: { userId: owner.id, conversationId } } });
  const result = operation === "delete" ? await chat.deleteMessage(message.id, owner.id) : await chat.reactToMessage(message.id, owner.id, "🌲");
  expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
});

it("acknowledges an owned tombstone delete only while access remains authorized", async () => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Original text")).data!;
  expect(await chat.deleteMessage(message.id, owner.id)).toMatchObject({ success: true });
  expect(await chat.deleteMessage(message.id, owner.id)).toMatchObject({ success: true });
  await blockUser(friend.id, owner.id);
  expect(await chat.deleteMessage(message.id, owner.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
});

it("returns a tombstone reaction conflict after authorization and denies it after a block", async () => {
  const message = (await chat.sendMessage(conversationId, friend.id, "Original text")).data!;
  await chat.deleteMessage(message.id, friend.id);
  expect(await chat.reactToMessage(message.id, owner.id, "🌲")).toMatchObject({ success: false, code: "CONFLICT" });
  expect(await prisma.reaction.count()).toBe(0);
  await blockUser(friend.id, owner.id);
  expect(await chat.reactToMessage(message.id, owner.id, "🌲")).toMatchObject({ success: false, code: "FORBIDDEN" });
});

it("denies missing messages and deleting another person's tombstone without revealing state", async () => {
  const message = (await chat.sendMessage(conversationId, friend.id, "Friend text")).data!;
  await chat.deleteMessage(message.id, friend.id);
  expect(await chat.deleteMessage(message.id, owner.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await chat.deleteMessage("missing-message", owner.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await chat.reactToMessage("missing-message", owner.id, "🌲")).toMatchObject({ success: false, code: "FORBIDDEN" });
});
