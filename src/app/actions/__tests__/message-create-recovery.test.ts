import { afterAll, beforeEach, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import * as chat from "@/lib/services/messages";
import { blockUser } from "@/lib/services/moderation";

let owner: Awaited<ReturnType<typeof createTestUser>>, friend: typeof owner, other: typeof owner;
beforeEach(async () => {
  await cleanDatabase();
  owner = await createTestUser();
  friend = await createTestUser();
  other = await createTestUser();
  await prisma.friendship.createMany({ data: [friend, other].map(person => ({ userId: owner.id, friendId: person.id, status: "ACCEPTED" as const })) });
});
afterAll(cleanDatabase);

it.each([
  ["DM", "removed"],
  ["DM", "blocked"],
  ["group", "removed"],
  ["group", "blocked"],
] as const)("codes a stale %s creation when a selected friendship was %s", async (kind, change) => {
  if (change === "removed")
    await prisma.friendship.deleteMany({ where: { userId: owner.id, friendId: friend.id } });
  else
    expect(await blockUser(friend.id, owner.id)).toMatchObject({ success: true });
  const selected = kind === "DM" ? [friend.id] : [friend.id, other.id];
  expect(await chat.createConversation(owner.id, selected, "Camp crew")).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await prisma.conversation.count()).toBe(0);
  expect(await prisma.conversationParticipant.count()).toBe(0);
});
