import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import { getGearItems } from "@/lib/services/gear";
import { getTripPlanContext } from "@/lib/services/tripPlans";
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: vi.fn().mockResolvedValue(null),
  unauthorizedAction: { success: false, error: "Sign in." },
}));
import { getActionUserId } from "@/lib/action-auth";
import { getGearItems as closetAction } from "@/app/actions/gear";

describe("legacy closet and plan context authorization snapshots", () => {
  let viewer: Awaited<ReturnType<typeof createTestUser>>, owner: typeof viewer;
  let categoryId: string, tripId: string;
  beforeEach(async () => {
    await cleanDatabase();
    viewer = await createTestUser();
    owner = await createTestUser();
    categoryId = (await createTestCategory()).id;
    await prisma.friendship.create({
      data: { userId: viewer.id, friendId: owner.id, status: "ACCEPTED" },
    });
    const item = await prisma.gearItem.create({
      data: {
        userId: owner.id,
        categoryId,
        name: "Original tent",
        notes: "Private owner note",
      },
    });
    tripId = (
      await prisma.trip.create({
        data: {
          organizerId: owner.id,
          name: "Source trip",
          startDate: new Date(),
          participants: {
            create: [viewer.id, owner.id].map((userId) => ({
              userId,
              status: "ACCEPTED",
            })),
          },
          gearList: {
            create: {
              gearId: item.id,
              carriedById: owner.id,
              ownerApproval: "ACCEPTED",
              carrierAcceptance: "ACCEPTED",
            },
          },
        },
      })
    ).id;
  });
  afterAll(cleanDatabase);
  it("binds legacy closet reads to the authenticated caller and strips friend's notes", async () => {
    vi.mocked(getActionUserId).mockResolvedValue(viewer.id);
    expect((await closetAction(owner.id)).data).toMatchObject([
      { name: "Original tent", notes: null },
    ]);
    expect(
      (await getGearItems(owner.id, true, viewer.id)).data?.[0].notes,
    ).toBeNull();
    expect((await getGearItems(owner.id)).data?.[0].notes).toBe(
      "Private owner note",
    );
    await prisma.friendship.updateMany({ data: { status: "BLOCKED" } });
    expect(await closetAction(owner.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "denies deleting callers and hides deleting friends in plan contexts for %s",
    async (status) => {
      await prisma.accountDeletionJob.create({
        data: { userId: owner.id, status },
      });
      expect(await getGearItems(owner.id, false, viewer.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      const demo = await getTripPlanContext(viewer.id);
      expect(demo.success && demo.friends).toEqual([]);
      expect(await getTripPlanContext(viewer.id, tripId)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      await prisma.accountDeletionJob.create({
        data: { userId: viewer.id, status },
      });
      expect(await getGearItems(viewer.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await getTripPlanContext(viewer.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
    },
  );
  it.each(["closet", "plan"])(
    "keeps %s permission and data in one snapshot after a block commits",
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
            text?.startsWith("SELECT") &&
            text.includes('"Friendship"')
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
        | ReturnType<typeof getGearItems>
        | ReturnType<typeof getTripPlanContext>
        | undefined;
      try {
        reading =
          kind === "closet"
            ? getGearItems(owner.id, false, viewer.id)
            : getTripPlanContext(viewer.id, tripId);
        await paused;
        await prisma.friendship.updateMany({ data: { status: "BLOCKED" } });
        const newer = await prisma.gearItem.create({
          data: { userId: owner.id, categoryId, name: "After block" },
        });
        await prisma.tripGear.create({
          data: {
            tripId,
            gearId: newer.id,
            carriedById: owner.id,
            ownerApproval: "ACCEPTED",
            carrierAcceptance: "ACCEPTED",
          },
        });
        resume();
        const result = await reading;
        expect(result.success).toBe(true);
        expect(JSON.stringify(result)).not.toContain("After block");
        const fresh =
          kind === "closet"
            ? await getGearItems(owner.id, false, viewer.id)
            : await getTripPlanContext(viewer.id, tripId);
        if (kind === "closet") expect(fresh.success).toBe(false);
        else
          expect(
            fresh.success && "items" in fresh ? fresh.items : undefined,
          ).toEqual([]);
      } finally {
        resume();
        await reading;
        query.mockRestore();
      }
    },
  );
});
