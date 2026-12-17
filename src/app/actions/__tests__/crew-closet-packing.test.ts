import { beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import {
  getTripClosetGear,
  getTripGear,
  addGearToTrip,
  addMultipleGearToTrip,
  addGearPlanToTrip,
  setGearCommitment,
  updateTripGear,
} from "@/lib/services/tripGear";
import { updateGearItem, deleteGearItem } from "@/lib/services/gear";
import { getFriends } from "@/lib/services/social";
import { createListing } from "@/lib/services/marketplace";
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: vi.fn().mockResolvedValue(null),
  unauthorizedAction: { success: false, error: "Sign in to continue." },
}));
import { getGearItems as readCloset } from "@/app/actions/gear";
import * as actions from "@/app/actions/tripGear";
import { getActionUserId } from "@/lib/action-auth";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("accepted friend crew closet packing", () => {
  let caller: Awaited<ReturnType<typeof createTestUser>>,
    friend: typeof caller,
    outsider: typeof caller;
  let trip: Awaited<ReturnType<typeof prisma.trip.create>>,
    gear: Awaited<ReturnType<typeof prisma.gearItem.create>>;
  beforeEach(async () => {
    await cleanDatabase();
    vi.mocked(getActionUserId).mockResolvedValue(null);
    caller = await createTestUser();
    friend = await createTestUser();
    outsider = await createTestUser();
    const category = await createTestCategory();
    gear = await prisma.gearItem.create({
      data: {
        userId: friend.id,
        categoryId: category.id,
        name: "Friend tent",
        notes: "private note",
      },
    });
    trip = await prisma.trip.create({
      data: {
        name: "Crew trip",
        organizerId: caller.id,
        startDate: new Date(Date.now() + 86400000),
        participants: {
          create: [{ userId: caller.id }, { userId: friend.id }],
        },
      },
    });
    await prisma.friendship.create({
      data: { userId: friend.id, friendId: caller.id, status: "ACCEPTED" },
    });
  });
  afterAll(cleanDatabase);
  const plan = () => ({
    tripId: trip.id,
    gearItems: [{ gearId: gear.id, isShared: true }],
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)("excludes crew closet owners with %s deletion intent", async (status) => {
    await prisma.accountDeletionJob.create({ data: { userId: friend.id, status } });
    const result = await getTripClosetGear(trip.id, caller.id);
    expect(result.success).toBe(true);
    expect(result.data).toEqual([]);
  });
  it("projects eligible friend gear without private notes or identity data", async () => {
    const result = await getTripClosetGear(trip.id, caller.id);
    expect(result.success).toBe(true);
    expect(result.data?.[0]).toMatchObject({
      id: gear.id,
      user: { id: friend.id },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /private note|email|preferences|notes/,
    );
    expect(
      (await getTripClosetGear(trip.id, caller.id, false)).data,
    ).toHaveLength(0);
  });
  it.each(["single", "bulk", "plan"])(
    "allows %s selection while retaining ownership and defaulting carrier to owner",
    async (mode) => {
      const result =
        mode === "single"
          ? await addGearToTrip(trip.id, gear.id, caller.id, true)
          : mode === "bulk"
            ? await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true)
            : await addGearPlanToTrip(caller.id, plan());
      expect(result.success).toBe(true);
      expect(
        JSON.stringify(await getTripGear(trip.id, caller.id)),
      ).not.toContain("private note");
      expect(
        await prisma.tripGear.findFirst({ where: { tripId: trip.id } }),
      ).toMatchObject({
        gearId: gear.id,
        carriedById: friend.id,
        isShared: true,
      });
      expect(
        await prisma.gearItem.findUnique({ where: { id: gear.id } }),
      ).toMatchObject({ userId: friend.id, notes: "private note" });
      expect(
        (
          await updateGearItem(gear.id, caller.id, {
            name: "Hijack",
            categoryId: gear.categoryId,
          })
        ).success,
      ).toBe(false);
      expect((await deleteGearItem(gear.id, caller.id)).success).toBe(false);
    },
  );
  it("allows choosing an accepted carrier while rejecting outsiders", async () => {
    expect(
      (
        await addGearPlanToTrip(caller.id, {
          ...plan(),
          gearItems: [
            { gearId: gear.id, isShared: true, carriedById: outsider.id },
          ],
        })
      ).success,
    ).toBe(false);
    expect(
      (
        await addGearPlanToTrip(caller.id, {
          ...plan(),
          gearItems: [
            { gearId: gear.id, isShared: true, carriedById: caller.id },
          ],
        })
      ).success,
    ).toBe(true);
  });
  it("does not allow another person’s gear in personal packing mode", async () => {
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, false)).success,
    ).toBe(false);
    expect(
      (await addMultipleGearToTrip(trip.id, [gear.id], caller.id, false))
        .success,
    ).toBe(false);
    expect(
      (
        await addGearPlanToTrip(caller.id, {
          ...plan(),
          gearItems: [{ gearId: gear.id, isShared: false }],
        })
      ).success,
    ).toBe(false);
  });
  it.each(["INVITED", "DECLINED"])(
    "hides gear and rejects all additions for a %s gear owner",
    async (status) => {
      await prisma.participant.update({
        where: { userId_tripId: { userId: friend.id, tripId: trip.id } },
        data: { status: status as "INVITED" | "DECLINED" },
      });
      expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(
        0,
      );
      expect(
        (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
      ).toBe(false);
      expect(
        (await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true))
          .success,
      ).toBe(false);
      expect((await addGearPlanToTrip(caller.id, plan())).success).toBe(false);
    },
  );
  it("requires accepted membership for the caller even when they are a friend", async () => {
    await prisma.participant.update({
      where: { userId_tripId: { userId: caller.id, tripId: trip.id } },
      data: { status: "INVITED" },
    });
    expect((await getTripClosetGear(trip.id, caller.id)).success).toBe(false);
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
    ).toBe(false);
  });
  it.each(["PENDING", "BLOCKED", "deleted"])(
    "rechecks current friendship at selection when relationship is %s",
    async (status) => {
      if (status === "deleted") await prisma.friendship.deleteMany();
      else
        await prisma.friendship.updateMany({
          data: { status: status as "PENDING" | "BLOCKED" },
        });
      expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(
        0,
      );
      expect(
        (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
      ).toBe(false);
      expect(
        (await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true))
          .success,
      ).toBe(false);
      expect((await addGearPlanToTrip(caller.id, plan())).success).toBe(false);
    },
  );
  it("rejects reverse blocks even with an accepted forward relationship", async () => {
    await prisma.friendship.create({
      data: { userId: caller.id, friendId: friend.id, status: "BLOCKED" },
    });
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0);
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
    ).toBe(false);
  });
  it("rejects strangers in the crew and friends outside the crew", async () => {
    await prisma.friendship.deleteMany();
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
    ).toBe(false);
    await prisma.friendship.create({
      data: { userId: caller.id, friendId: friend.id, status: "ACCEPTED" },
    });
    await prisma.participant.delete({
      where: { userId_tripId: { userId: friend.id, tripId: trip.id } },
    });
    expect(
      (await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true))
        .success,
    ).toBe(false);
  });
  it("keeps listed gear unavailable for shared selection", async () => {
    expect(
      (
        await createListing(friend.id, {
          gearId: gear.id,
          description: "Tent",
          priceCents: 100,
          currency: "CAD",
          pickupArea: "Toronto",
        })
      ).success,
    ).toBe(true);
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0);
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
    ).toBe(false);
  });
  it("excludes retired gear and rejects stale selection across every packing entry point", async () => {
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(1);
    await prisma.gearItem.update({
      where: { id: gear.id },
      data: { condition: "RETIRED" },
    });
    expect((await getTripClosetGear(trip.id, caller.id)).data).toHaveLength(0);
    expect(
      (await addGearToTrip(trip.id, gear.id, caller.id, true)).success,
    ).toBe(false);
    expect(
      (await addMultipleGearToTrip(trip.id, [gear.id], caller.id, true))
        .success,
    ).toBe(false);
    expect((await addGearPlanToTrip(caller.id, plan())).success).toBe(false);
    expect(await prisma.tripGear.count({ where: { tripId: trip.id } })).toBe(0);
  });
  it("rejects new acceptance and packing after retirement but preserves physical return handling", async () => {
    const row = await prisma.tripGear.create({
      data: {
        tripId: trip.id,
        gearId: gear.id,
        carriedById: caller.id,
        isShared: true,
        ownerApproval: "PENDING",
        carrierAcceptance: "ACCEPTED",
      },
    });
    await prisma.gearItem.update({
      where: { id: gear.id },
      data: { condition: "RETIRED" },
    });
    expect(
      (await setGearCommitment(row.id, friend.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { ownerApproval: "ACCEPTED", handedOverAt: new Date() },
    });
    expect(
      (await updateTripGear(row.id, caller.id, { isPacked: true })).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, caller.id, "REQUEST_RETURN")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, friend.id, "CONFIRM_RETURN")).success,
    ).toBe(true);
  });
  it("rechecks retirement after a concurrent closet update releases the gear lock", async () => {
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let pending: ReturnType<typeof addGearToTrip> | undefined;
    try {
      await control.query("BEGIN");
      const pid = (await control.query("SELECT pg_backend_pid() AS pid"))
        .rows[0].pid;
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`marketplace:gear:${gear.id}`],
      );
      pending = addGearToTrip(trip.id, gear.id, caller.id, true);
      let waiting = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        waiting = (
          await control.query(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
            [pid],
          )
        ).rows[0].waiting;
        if (waiting) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query(
        'UPDATE "GearItem" SET "condition" = $1 WHERE "id" = $2',
        ["RETIRED", gear.id],
      );
      await control.query("COMMIT");
      expect((await pending).success).toBe(false);
      expect(await prisma.tripGear.count({ where: { tripId: trip.id } })).toBe(
        0,
      );
    } finally {
      await control.query("ROLLBACK");
      await control.end();
      await pending;
    }
  });
  it("redacts private notes in friend closet actions and preserves them for the owner", async () => {
    vi.mocked(getActionUserId).mockResolvedValue(caller.id);
    expect((await readCloset(friend.id)).data?.[0].notes).toBeNull();
    vi.mocked(getActionUserId).mockResolvedValue(friend.id);
    expect((await readCloset(friend.id)).data?.[0].notes).toBe("private note");
    vi.mocked(getActionUserId).mockResolvedValue(caller.id);
    await prisma.friendship.create({
      data: { userId: caller.id, friendId: friend.id, status: "BLOCKED" },
    });
    expect((await readCloset(friend.id)).success).toBe(false);
  });
  it("excludes blocked friends from discovery even with an accepted reverse relation", async () => {
    expect((await getFriends(caller.id)).data?.map((user) => user.id)).toEqual([
      friend.id,
    ]);
    await prisma.friendship.create({
      data: { userId: caller.id, friendId: friend.id, status: "BLOCKED" },
    });
    expect((await getFriends(caller.id)).data).toHaveLength(0);
    expect((await getFriends(friend.id)).data).toHaveLength(0);
  });
  it("guards actions with real session identity and trip membership", async () => {
    expect((await actions.getTripClosetGear(trip.id)).success).toBe(false);
    vi.mocked(getActionUserId).mockResolvedValue(outsider.id);
    expect((await actions.getTripClosetGear(trip.id)).success).toBe(false);
    vi.mocked(getActionUserId).mockResolvedValue(caller.id);
    expect((await actions.getTripClosetGear(trip.id)).data).toHaveLength(1);
  });
});
