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

it("returns a recoverable conflict for an owned deleted edit after fresh access authorization", async () => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Original text")).data!;
  await chat.deleteMessage(message.id, owner.id);
  expect(await chat.editMessage(message.id, owner.id, "Edit text")).toMatchObject({ success: false, code: "CONFLICT" });
  expect(await prisma.message.findUnique({ where: { id: message.id } })).toMatchObject({ deletedAt: expect.any(Date), content: "This message was deleted" });
});

it("returns an access denial before revealing an owned tombstone after a block", async () => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Original text")).data!;
  await chat.deleteMessage(message.id, owner.id);
  await blockUser(friend.id, owner.id);
  expect(await chat.editMessage(message.id, owner.id, "Edit text")).toMatchObject({ success: false, code: "FORBIDDEN" });
});

it("returns an access denial for a live edit after membership is removed", async () => {
  const message = (await chat.sendMessage(conversationId, owner.id, "Original text")).data!;
  await prisma.conversationParticipant.delete({ where: { userId_conversationId: { userId: owner.id, conversationId } } });
  expect(await chat.editMessage(message.id, owner.id, "Edit text")).toMatchObject({ success: false, code: "FORBIDDEN" });
});

it("does not reveal missing messages or another person's tombstone", async () => {
  const message = (await chat.sendMessage(conversationId, friend.id, "Friend text")).data!;
  await chat.deleteMessage(message.id, friend.id);
  expect(await chat.editMessage(message.id, owner.id, "Edit text")).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await chat.editMessage("missing-message", owner.id, "Edit text")).toMatchObject({ success: false, code: "FORBIDDEN" });
});
