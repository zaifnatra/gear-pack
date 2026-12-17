import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { getPublicProfile, searchUsers } from "@/lib/services/social";
import { searchGlobal } from "@/lib/services/search";

describe("public profile and search privacy", () => {
  let viewer: Awaited<ReturnType<typeof createTestUser>>, target: typeof viewer;
  beforeEach(async () => {
    await cleanDatabase();
    viewer = await createTestUser();
    target = await createTestUser({
      username: "TrailWalker",
      fullName: "Trail Friend",
      email: "private-address@example.com",
    });
  });
  afterAll(cleanDatabase);
  it.each(["forward", "reverse"])(
    "gives a %s block precedence over an accepted opposite edge",
    async (direction) => {
      await prisma.friendship.createMany({
        data: [
          {
            userId: viewer.id,
            friendId: target.id,
            status: direction === "forward" ? "BLOCKED" : "ACCEPTED",
          },
          {
            userId: target.id,
            friendId: viewer.id,
            status: direction === "reverse" ? "BLOCKED" : "ACCEPTED",
          },
        ],
      });
      expect(
        (await getPublicProfile(viewer.id, target.id)).data?.friendshipStatus,
      ).toBe("BLOCKED");
    },
  );
  it("searches public names and usernames without revealing accounts through email", async () => {
    expect((await searchUsers("private-address", viewer.id)).data).toEqual([]);
    expect(
      (await searchUsers(" Trail ", viewer.id)).data?.map((user) => user.id),
    ).toEqual([target.id]);
  });
  it("hides a pending deletion target profile and public search results", async () => {
    await prisma.trip.create({
      data: {
        organizerId: target.id,
        name: "Trail private owner",
        startDate: new Date(),
        visibility: "PUBLIC",
      },
    });
    await prisma.accountDeletionJob.create({ data: { userId: target.id } });
    expect((await getPublicProfile(viewer.id, target.id)).success).toBe(false);
    expect((await searchUsers("Trail", viewer.id)).data).toEqual([]);
    expect((await searchGlobal("Trail", viewer.id)).results).toEqual([]);
  });
});
