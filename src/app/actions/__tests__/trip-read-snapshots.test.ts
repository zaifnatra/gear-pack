import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import { getTripGear, getTripClosetGear } from "@/lib/services/tripGear";

describe("trip packing and closet authorization snapshots", () => {
  let viewer: Awaited<ReturnType<typeof createTestUser>>, owner: typeof viewer;
  let tripId: string, categoryId: string;
  beforeEach(async () => {
    await cleanDatabase();
    viewer = await createTestUser();
    owner = await createTestUser();
    categoryId = (await createTestCategory()).id;
    tripId = (
      await prisma.trip.create({
        data: {
          organizerId: owner.id,
          name: "Private crew",
          visibility: "PRIVATE",
          startDate: new Date(),
          participants: {
            create: [viewer, owner].map((user) => ({
              userId: user.id,
              status: "ACCEPTED",
            })),
          },
        },
      })
    ).id;
    await prisma.friendship.create({
      data: { userId: viewer.id, friendId: owner.id, status: "ACCEPTED" },
    });
  });
  afterAll(cleanDatabase);
  it.each(["packing", "closet"])(
    "does not expose newly added %s data after a concurrent membership revocation",
    async (kind) => {
      const original = Client.prototype.query;
      let reached!: () => void, resume!: () => void;
      const paused = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const released = new Promise<void>((resolve) => {
        resume = resolve;
      });
      let intercepted = false;
      const query = vi
        .spyOn(Client.prototype, "query")
        .mockImplementation(function (this: Client, ...args: unknown[]) {
          const text =
            typeof args[0] === "string"
              ? args[0]
              : (args[0] as { text?: string }).text;
          const result = Reflect.apply(original, this, args);
          if (
            !intercepted &&
            text?.includes(
              kind === "packing" ? '"Friendship"' : '"Participant"',
            ) &&
            text.startsWith("SELECT")
          ) {
            intercepted = true;
            return Promise.resolve(result).then(async (value) => {
              reached();
              await released;
              return value;
            });
          }
          return result;
        } as typeof original);
      let reading:
        | ReturnType<typeof getTripGear>
        | ReturnType<typeof getTripClosetGear>
        | undefined;
      try {
        reading =
          kind === "packing"
            ? getTripGear(tripId, viewer.id)
            : getTripClosetGear(tripId, viewer.id);
        await paused;
        await prisma.participant.delete({
          where: { userId_tripId: { userId: viewer.id, tripId } },
        });
        const gear = await prisma.gearItem.create({
          data: { userId: owner.id, categoryId, name: "Added after departure" },
        });
        await prisma.tripGear.create({
          data: { tripId, gearId: gear.id, carriedById: owner.id },
        });
        expect(await prisma.tripGear.count()).toBe(1);
        resume();
        const result = await reading;
        expect(result.success).toBe(true);
        expect(result.data).toEqual([]);
        const fresh =
          kind === "packing"
            ? await getTripGear(tripId, viewer.id)
            : await getTripClosetGear(tripId, viewer.id);
        expect(fresh.success).toBe(false);
      } finally {
        resume();
        await reading;
        query.mockRestore();
      }
    },
  );
  it.each(["packing", "closet"])(
    "rejects %s reads for an account pending deletion",
    async (kind) => {
      await prisma.accountDeletionJob.create({ data: { userId: viewer.id } });
      const result =
        kind === "packing"
          ? await getTripGear(tripId, viewer.id)
          : await getTripClosetGear(tripId, viewer.id);
      expect(result.success).toBe(false);
      expect(result.data).toBeUndefined();
    },
  );
});
