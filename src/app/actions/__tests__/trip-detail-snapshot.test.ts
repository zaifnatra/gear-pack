import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { getTrip } from "@/lib/services/trips";

describe("trip detail authorization snapshot", () => {
  let viewer: Awaited<ReturnType<typeof createTestUser>>, owner: typeof viewer;
  let tripId: string;
  beforeEach(async () => {
    await cleanDatabase();
    viewer = await createTestUser();
    owner = await createTestUser();
    tripId = (await prisma.trip.create({ data: {
      organizerId: owner.id, name: "Friends trail", visibility: "FRIENDS_ONLY", startDate: new Date(),
      participants: { create: { userId: owner.id, status: "ACCEPTED" } },
    } })).id;
    await prisma.friendship.create({ data: { userId: viewer.id, friendId: owner.id, status: "ACCEPTED" } });
  });
  afterAll(cleanDatabase);
  it("denies missing callers and private observers while preserving friends and organizers", async () => {
    expect(await getTrip(tripId)).toMatchObject({ success: false, trip: null, code: "UNAUTHENTICATED" });
    expect((await getTrip(tripId, viewer.id)).trip?.name).toBe("Friends trail");
    await prisma.trip.update({ where: { id: tripId }, data: { visibility: "PRIVATE" } });
    expect((await getTrip(tripId, viewer.id)).trip).toBeNull();
    expect((await getTrip(tripId, owner.id)).trip?.name).toBe("Friends trail");
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)("hides deleting organizer and caller while intent is %s", async (status) => {
    await prisma.accountDeletionJob.create({ data: { userId: owner.id, status } });
    expect((await getTrip(tripId, viewer.id)).trip).toBeNull();
    await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status } });
    expect(await getTrip(tripId, viewer.id)).toMatchObject({ success: false, trip: null, code: "FORBIDDEN" });
  });
  it("reads crew from the same snapshot as access when a block commits", async () => {
    const original = Client.prototype.query;
    let reached!: () => void, resume!: () => void;
    const paused = new Promise<void>((resolve) => { reached = resolve; });
    const released = new Promise<void>((resolve) => { resume = resolve; });
    let intercepted = false;
    const query = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
      const result = Reflect.apply(original, this, args);
      if (!intercepted && text?.startsWith("SELECT") && text.includes('"Trip"')) {
        intercepted = true;
        return Promise.resolve(result).then(async (value) => { reached(); await released; return value; });
      }
      return result;
    } as typeof original);
    let reading: ReturnType<typeof getTrip> | undefined;
    try {
      reading = getTrip(tripId, viewer.id);
      await paused;
      await prisma.friendship.updateMany({ data: { status: "BLOCKED" } });
      const extra = await createTestUser();
      await prisma.participant.create({ data: { userId: extra.id, tripId, status: "ACCEPTED" } });
      resume();
      expect((await reading).trip?.participants.map((person) => person.userId)).toEqual([owner.id]);
      expect((await getTrip(tripId, viewer.id)).trip).toBeNull();
    } finally { resume(); await reading; query.mockRestore(); }
  });
});
