import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { getBasecamp } from "@/lib/services/basecamp";

const now = new Date("2027-01-10T12:00:00Z");
describe("personal Basecamp actions and access", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>,
    carrier: typeof owner,
    outsider: typeof owner;
  let trip: Awaited<ReturnType<typeof prisma.trip.create>>;
  let gear: Awaited<ReturnType<typeof prisma.gearItem.create>>;
  let row: Awaited<ReturnType<typeof prisma.tripGear.create>>;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    carrier = await createTestUser();
    outsider = await createTestUser();
    const category = await createTestCategory();
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: carrier.id, status: "ACCEPTED" },
    });
    trip = await prisma.trip.create({
      data: {
        name: "Future crew trip",
        organizerId: owner.id,
        startDate: new Date("2027-02-01"),
        visibility: "PRIVATE",
        participants: {
          create: [
            { userId: owner.id, status: "ACCEPTED", role: "ORGANIZER" },
            { userId: carrier.id, status: "ACCEPTED" },
          ],
        },
      },
    });
    gear = await prisma.gearItem.create({
      data: {
        name: "Shared tent",
        userId: owner.id,
        categoryId: category.id,
        notes: "Private owner note",
        condition: "GOOD",
      },
    });
    row = await prisma.tripGear.create({
      data: {
        tripId: trip.id,
        gearId: gear.id,
        carriedById: carrier.id,
        isShared: true,
        ownerApproval: "PENDING",
        carrierAcceptance: "PENDING",
      },
    });
  });
  afterAll(cleanDatabase);
  const load = (userId: string) => getBasecamp(userId, now);

  it("projects only each user's decisions with exact gear links and no private fields", async () => {
    const own = await load(owner.id),
      carrying = await load(carrier.id),
      unrelated = await load(outsider.id);
    expect(own.actions.map((action) => action.kind)).toEqual([
      "owner_approval",
    ]);
    expect(carrying.actions.map((action) => action.kind)).toEqual([
      "carrier_acceptance",
    ]);
    expect(own.actions[0].href).toBe(
      `/dashboard/trips/${trip.id}?gear=${row.id}#trip-gear-${row.id}`,
    );
    expect(unrelated.actions).toEqual([]);
    expect(unrelated.upcomingTrips).toEqual([]);
    expect(unrelated.friends).toEqual([]);
    expect(carrying.friends[0]).toMatchObject({
      id: owner.id,
      _count: { gearCloset: 1 },
    });
    expect(JSON.stringify(carrying)).not.toMatch(
      /Private owner note|"email"|"notes"|"plannedKit"/,
    );
  });
  it("shows a pending member only their invitation, then refreshes consent tasks after joining", async () => {
    await prisma.participant.update({
      where: { userId_tripId: { userId: carrier.id, tripId: trip.id } },
      data: { status: "INVITED" },
    });
    expect(
      (await load(carrier.id)).actions.map((action) => action.kind),
    ).toEqual(["trip_invite"]);
    expect((await load(owner.id)).actions).toEqual([]);
    await prisma.participant.update({
      where: { userId_tripId: { userId: carrier.id, tripId: trip.id } },
      data: { status: "ACCEPTED" },
    });
    expect(
      (await load(carrier.id)).actions.map((action) => action.kind),
    ).toEqual(["carrier_acceptance"]);
  });
  it("excludes reverse-blocked friends and new commitments while retaining actual loan settlement", async () => {
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect((await load(owner.id)).actions).toEqual([]);
    expect((await load(carrier.id)).actions).toEqual([]);
    expect((await load(owner.id)).friends).toEqual([]);
    expect((await load(carrier.id)).friends).toEqual([]);
    await prisma.trip.update({
      where: { id: trip.id },
      data: { startDate: new Date("2027-01-01") },
    });
    await prisma.tripGear.update({
      where: { id: row.id },
      data: {
        ownerApproval: "ACCEPTED",
        carrierAcceptance: "ACCEPTED",
        handedOverAt: new Date("2027-01-01"),
      },
    });
    expect(
      (await load(carrier.id)).actions.map((action) => action.kind),
    ).toEqual(["return_request"]);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { returnRequestedAt: new Date("2027-01-02") },
    });
    expect((await load(owner.id)).actions.map((action) => action.kind)).toEqual(
      ["return_confirmation"],
    );
    expect((await load(carrier.id)).actions).toEqual([]);
  });
  it("excludes invitations from blocked organizers and stale invitations for ended trips", async () => {
    await prisma.participant.update({
      where: { userId_tripId: { userId: carrier.id, tripId: trip.id } },
      data: { status: "INVITED" },
    });
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect((await load(carrier.id)).actions).toEqual([]);
    await prisma.friendship.deleteMany({ where: { status: "BLOCKED" } });
    await prisma.trip.update({
      where: { id: trip.id },
      data: { startDate: new Date("2027-01-01") },
    });
    expect((await load(carrier.id)).actions).toEqual([]);
  });
  it.each(["PENDING", "RUNNING", "FAILED"] as const)(
    "does not offer commitments involving an account whose deletion is %s",
    async (status) => {
      await prisma.accountDeletionJob.create({
        data: { userId: owner.id, status },
      });
      expect((await load(carrier.id)).actions).toEqual([]);
      expect((await load(carrier.id)).friends).toEqual([]);
      expect((await load(owner.id)).actions).toEqual([]);
    },
  );
  it("shows owner pickup first, then carrier packing only after the recorded handoff", async () => {
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" },
    });
    expect((await load(owner.id)).actions.map((action) => action.kind)).toEqual(
      ["pickup"],
    );
    expect((await load(carrier.id)).actions).toEqual([]);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { handedOverAt: new Date("2027-01-10") },
    });
    expect(
      (await load(carrier.id)).actions.map((action) => action.kind),
    ).toEqual(["packing"]);
    expect((await load(owner.id)).actions).toEqual([]);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { isPacked: true },
    });
    expect((await load(carrier.id)).actions).toEqual([]);
  });
  it("does not revive declined requests, retired gear, or past-trip preparation", async () => {
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { carrierAcceptance: "DECLINED" },
    });
    expect((await load(owner.id)).actions).toEqual([]);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { carrierAcceptance: "PENDING" },
    });
    await prisma.gearItem.update({
      where: { id: gear.id },
      data: { condition: "RETIRED" },
    });
    expect((await load(owner.id)).actions).toEqual([]);
    await prisma.gearItem.update({
      where: { id: gear.id },
      data: { condition: "GOOD" },
    });
    await prisma.trip.update({
      where: { id: trip.id },
      data: { startDate: new Date("2027-01-01") },
    });
    expect((await load(owner.id)).actions).toEqual([]);
    expect((await load(carrier.id)).actions).toEqual([]);
  });
  it("bounds the inbox and reports overflow rather than claiming completion", async () => {
    await prisma.participant.update({
      where: { userId_tripId: { userId: carrier.id, tripId: trip.id } },
      data: { status: "INVITED" },
    });
    for (let i = 0; i < 7; i++)
      await prisma.trip.create({
        data: {
          name: `Invitation ${i}`,
          organizerId: owner.id,
          startDate: new Date("2027-02-02"),
          participants: { create: { userId: carrier.id, status: "INVITED" } },
        },
      });
    const inbox = await load(carrier.id);
    expect(inbox.actions).toHaveLength(6);
    expect(inbox.hasMoreActions).toBe(true);
  });
});
