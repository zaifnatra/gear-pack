import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { canViewTrip } from "@/lib/services/tripAccess";
import { searchGlobal } from "@/lib/services/search";
import { getTrip } from "@/lib/services/trips";
import { getTripGear, setGearCommitment } from "@/lib/services/tripGear";
import type { ParticipantStatus, TripVisibility } from "@prisma/client";

describe("relational trip search and participant privacy", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>;
  let viewer: typeof owner;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser({
      username: "trail-owner",
      fullName: "Trail Owner",
    });
    viewer = await createTestUser({ username: "trail-viewer" });
  });
  afterAll(cleanDatabase);
  const createTrip = (visibility: TripVisibility, status?: ParticipantStatus) =>
    prisma.trip.create({
      data: {
        organizerId: owner.id,
        name: `Trail ${visibility}`,
        visibility,
        startDate: new Date("2027-01-01"),
        plannedKit: [{ name: "Private planning note" }],
        importKey: `private-${visibility}`,
        sourceTripId: "private-source",
        participants: {
          create: [
            { userId: owner.id, role: "ORGANIZER", status: "ACCEPTED" },
            ...(status ? [{ userId: viewer.id, status }] : []),
          ],
        },
      },
    });
  const tripIds = async () => {
    const result = await searchGlobal("Trail", viewer.id);
    expect(result.success).toBe(true);
    return result
      .results!.filter((item) => item.type === "trip")
      .map((item) => item.id)
      .sort();
  };

  it("shows only public trips to an unrelated observer and keeps organizer access", async () => {
    const publicTrip = await createTrip("PUBLIC");
    const friendsTrip = await createTrip("FRIENDS_ONLY");
    const privateTrip = await createTrip("PRIVATE", "DECLINED");
    expect(await tripIds()).toEqual([publicTrip.id]);
    expect(await canViewTrip(publicTrip.id, viewer.id)).toBe(true);
    expect(await canViewTrip(friendsTrip.id, viewer.id)).toBe(false);
    expect(await canViewTrip(privateTrip.id, viewer.id)).toBe(false);
    await prisma.participant.delete({
      where: { userId_tripId: { userId: owner.id, tripId: privateTrip.id } },
    });
    expect(await canViewTrip(privateTrip.id, owner.id)).toBe(true);
  });

  it.each(["outgoing", "incoming"] as const)(
    "recognizes %s friendships without leaking private trips",
    async (direction) => {
      await prisma.friendship.create({
        data: {
          userId: direction === "outgoing" ? viewer.id : owner.id,
          friendId: direction === "outgoing" ? owner.id : viewer.id,
          status: "ACCEPTED",
        },
      });
      const publicTrip = await createTrip("PUBLIC");
      const friendsTrip = await createTrip("FRIENDS_ONLY");
      const privateTrip = await createTrip("PRIVATE");
      expect(await tripIds()).toEqual([publicTrip.id, friendsTrip.id].sort());
      expect(await canViewTrip(publicTrip.id, viewer.id)).toBe(true);
      expect(await canViewTrip(friendsTrip.id, viewer.id)).toBe(true);
      expect(await canViewTrip(privateTrip.id, viewer.id)).toBe(false);
      const projected = (await getTrip(friendsTrip.id, viewer.id)).trip!;
      expect(projected).not.toHaveProperty("plannedKit");
      expect(projected).not.toHaveProperty("importKey");
      expect(projected).not.toHaveProperty("sourceTripId");
    },
  );

  it.each(["outgoing", "incoming"] as const)(
    "lets a %s block override an accepted reverse edge",
    async (direction) => {
      await prisma.friendship.createMany({
        data: [
          {
            userId: viewer.id,
            friendId: owner.id,
            status: direction === "outgoing" ? "BLOCKED" : "ACCEPTED",
          },
          {
            userId: owner.id,
            friendId: viewer.id,
            status: direction === "incoming" ? "BLOCKED" : "ACCEPTED",
          },
        ],
      });
      const publicTrip = await createTrip("PUBLIC");
      const friendsTrip = await createTrip("FRIENDS_ONLY");
      expect(await canViewTrip(publicTrip.id, viewer.id)).toBe(false);
      expect(await canViewTrip(friendsTrip.id, viewer.id)).toBe(false);
      expect(await tripIds()).toEqual([]);
      expect(
        (await searchGlobal("Trail", viewer.id)).results!.some(
          (item) => item.id === owner.id,
        ),
      ).toBe(false);
      expect(await canViewTrip(publicTrip.id, owner.id)).toBe(true);
    },
  );

  it.each(["INVITED", "ACCEPTED"] as const)(
    "retains explicit %s access despite a block",
    async (status) => {
      const trip = await createTrip("PRIVATE", status);
      await prisma.friendship.create({
        data: { userId: owner.id, friendId: viewer.id, status: "BLOCKED" },
      });
      expect(await canViewTrip(trip.id, viewer.id)).toBe(true);
      expect(await tripIds()).toEqual([trip.id]);
      expect((await getTripGear(trip.id, viewer.id)).success).toBe(
        status === "ACCEPTED",
      );
    },
  );

  it("keeps packing private for public observers and exposes only joined or own invited participant rows", async () => {
    const trip = await createTrip("PUBLIC", "INVITED");
    const outsider = await createTestUser();
    const otherInvite = await createTestUser();
    await prisma.participant.create({
      data: { tripId: trip.id, userId: otherInvite.id, status: "INVITED" },
    });
    const ownInvite = (await getTrip(trip.id, viewer.id)).trip!;
    expect(ownInvite.participants.map((row) => row.userId).sort()).toEqual(
      [owner.id, viewer.id].sort(),
    );
    expect(
      (await getTrip(trip.id, outsider.id)).trip!.participants.map(
        (row) => row.userId,
      ),
    ).toEqual([owner.id]);
    for (const userId of [viewer.id, outsider.id]) {
      expect(await canViewTrip(trip.id, userId)).toBe(true);
      const packing = await getTripGear(trip.id, userId);
      expect(packing.success).toBe(false);
      expect(packing.data).toBeUndefined();
    }
    await prisma.participant.update({
      where: { userId_tripId: { userId: viewer.id, tripId: trip.id } },
      data: { status: "DECLINED" },
    });
    await prisma.trip.update({
      where: { id: trip.id },
      data: { visibility: "PRIVATE" },
    });
    expect(await canViewTrip(trip.id, viewer.id)).toBe(false);
  });

  it("lets joined borrowers settle actual loans while hiding new sharing after a block", async () => {
    const trip = await createTrip("PRIVATE", "ACCEPTED");
    const category = await createTestCategory();
    const [loan, proposed] = await Promise.all(
      ["Tent", "Stove"].map((name) =>
        prisma.gearItem.create({
          data: {
            name,
            userId: owner.id,
            categoryId: category.id,
            notes: "Private closet notes",
          },
        }),
      ),
    );
    await prisma.tripGear.createMany({
      data: [
        {
          tripId: trip.id,
          gearId: loan.id,
          carriedById: viewer.id,
          handedOverAt: new Date(),
        },
        { tripId: trip.id, gearId: proposed.id, carriedById: viewer.id },
      ],
    });
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: viewer.id, status: "BLOCKED" },
    });
    const packing = await getTripGear(trip.id, viewer.id);
    expect(packing.success).toBe(true);
    expect(packing.data!.map((row) => row.gearId)).toEqual([loan.id]);
    expect(packing.data![0].gear).not.toHaveProperty("notes");
    const loanRow = packing.data![0];
    expect(
      (await setGearCommitment(loanRow.id, viewer.id, "REQUEST_RETURN"))
        .success,
    ).toBe(true);
    expect(
      (await setGearCommitment(loanRow.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(true);
    expect(
      (await prisma.tripGear.findUnique({ where: { id: loanRow.id } }))
        ?.returnedAt,
    ).not.toBeNull();
  });

  it("executes bounded search in one actor-validated snapshot and one relational visibility statement", async () => {
    const trip = await createTrip("PUBLIC", "ACCEPTED");
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { name: "Trail tent", userId: owner.id, categoryId: category.id },
    });
    await prisma.tripGear.create({
      data: { tripId: trip.id, gearId: gear.id, carriedById: viewer.id },
    });
    const querySpy = vi.spyOn(Client.prototype, "query");
    try {
      expect((await searchGlobal("Trail", viewer.id)).success).toBe(true);
      const searchQueries = querySpy.mock.calls.map(([query]) => (typeof query === "string" ? query : (query as { text?: string }).text ?? "").trim());
      const reads = searchQueries.filter(query => query.startsWith("SELECT"));
      expect(reads).toHaveLength(5); // Actor deletion/existence, users, trips, own gear.
      expect(searchQueries.filter(query => query.includes("REPEATABLE READ"))).toHaveLength(1);
      expect(searchQueries.filter(query => query === "BEGIN")).toHaveLength(1);
      expect(searchQueries.filter(query => query === "COMMIT")).toHaveLength(1);
      const candidates = reads.filter(query => query.includes("ORDER BY"));
      expect(candidates).toHaveLength(3);
      for (const query of candidates) expect(query).toMatch(/LIMIT(?: 5| \$\d+)/);
      const userSearch = candidates.find(query => query.includes('FROM "User" u'))!;
      const tripSearch = candidates.find(query => query.includes('FROM "Trip" t'))!;
      for (const query of [userSearch, tripSearch]) {
        expect(query).toContain('NOT EXISTS (SELECT 1 FROM "AccountDeletionJob"');
        expect(query).toContain('"Friendship"');
      }
      expect(tripSearch).toContain('"Participant"');
      expect(candidates.find(query => query.includes('"GearItem"'))).toContain('"userId"');
      querySpy.mockClear();
      expect(await canViewTrip(trip.id, viewer.id)).toBe(true);
      expect(querySpy).toHaveBeenCalledTimes(1);
      querySpy.mockClear();
      expect((await getTrip(trip.id, viewer.id)).success).toBe(true);
      const detailQueries = querySpy.mock.calls.map(([query]) => typeof query === "string" ? query : (query as { text?: string }).text ?? "");
      expect(detailQueries.filter((query) => query.startsWith("SELECT"))).toHaveLength(7);
      expect(detailQueries.some((query) => query.includes("REPEATABLE READ"))).toBe(true);
      expect(detailQueries.some((query) => query.includes('"Friendship"') && query.includes('"Trip"'))).toBe(true);
      querySpy.mockClear();
      expect((await getTripGear(trip.id, viewer.id)).success).toBe(true);
      expect(querySpy).toHaveBeenCalledTimes(10);
    } finally {
      querySpy.mockRestore();
    }
  });

  it("keeps result limits stable and only searches the caller’s closet", async () => {
    const category = await createTestCategory();
    for (let index = 6; index >= 0; index--)
      await prisma.gearItem.create({
        data: {
          name: `Trail ${index}`,
          userId: viewer.id,
          categoryId: category.id,
        },
      });
    await prisma.gearItem.create({
      data: {
        name: "Trail private",
        userId: owner.id,
        categoryId: category.id,
      },
    });
    const result = await searchGlobal("Trail", viewer.id);
    expect(
      result
        .results!.filter((row) => row.type === "gear")
        .map((row) => row.title),
    ).toEqual(["Trail 0", "Trail 1", "Trail 2", "Trail 3", "Trail 4"]);
  });
});
