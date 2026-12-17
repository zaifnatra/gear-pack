import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import * as notes from "@/lib/services/notifications";
import { searchUsers, getFriends } from "@/lib/services/social";
import { searchGlobal } from "@/lib/services/search";

describe("pending deletion inbox and discovery", () => {
  let user: Awaited<ReturnType<typeof createTestUser>>, friend: typeof user;
  beforeEach(async () => {
    await cleanDatabase();
    user = await createTestUser();
    friend = await createTestUser({ username: "TrailFriend" });
  });
  afterAll(cleanDatabase);
  it("denies notification reads and mutations while preserving unread state", async () => {
    const note = await prisma.notification.create({
      data: { userId: user.id, message: "Private notice", type: "SYSTEM" },
    });
    expect((await notes.getNotifications(user.id)).data).toHaveLength(1);
    expect((await notes.getUnreadCount(user.id)).count).toBe(1);
    await prisma.accountDeletionJob.create({ data: { userId: user.id } });
    for (const result of await Promise.all([
      notes.getNotifications(user.id),
      notes.getUnreadCount(user.id),
      notes.markAsRead(note.id, user.id),
      notes.markAllAsRead(user.id),
    ]))
      expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: note.id } }))
        .isRead,
    ).toBe(false);
  });
  it("denies searches for a deleting caller", async () => {
    expect((await searchGlobal("Trail", user.id)).success).toBe(true);
    expect((await searchUsers("Trail", user.id)).data).toHaveLength(1);
    await prisma.accountDeletionJob.create({ data: { userId: user.id } });
    expect(await searchGlobal("Trail", user.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(await searchUsers("Trail", user.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
  });
  it("hides deleting friends without exposing or prefetching the relationship graph", async () => {
    await prisma.friendship.create({
      data: { userId: user.id, friendId: friend.id, status: "ACCEPTED" },
    });
    expect((await getFriends(user.id)).data?.map((row) => row.id)).toEqual([
      friend.id,
    ]);
    await prisma.accountDeletionJob.create({ data: { userId: friend.id } });
    expect((await getFriends(user.id)).data).toEqual([]);
  });
});
