import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Prisma } from "@prisma/client";
import { Pool } from "pg";
import { blockUser } from "@/lib/services/moderation";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import {
  addGearPlanToTrip,
  addGearToTrip,
  getTripGear,
  removeGearFromTrip,
  setGearCommitment,
  togglePacked,
  updateTripGear,
} from "@/lib/services/tripGear";
import {
  deleteTrip,
  getTrip,
  getTrips,
  getFriendTrips,
} from "@/lib/services/trips";
import { createListing } from "@/lib/services/marketplace";
const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/supabase/api", () => ({
  getApiUser: vi.fn(async () =>
    session.userId ? { user: { id: session.userId } } : null,
  ),
}));
import { PATCH } from "@/app/api/v1/trip-gear/[id]/route";
import { POST as commitment } from "@/app/api/v1/trip-gear/[id]/commitment/route";

describe("crew gear handoffs", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>,
    organizer: typeof owner,
    carrier: typeof owner,
    outsider: typeof owner;
  let gear: Awaited<ReturnType<typeof prisma.gearItem.create>>,
    trip: Awaited<ReturnType<typeof prisma.trip.create>>;
  const makeTrip = (startDate = "2027-01-01", endDate = "2027-01-03") =>
    prisma.trip.create({
      data: {
        name: "Crew overnight",
        organizerId: organizer.id,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        participants: {
          create: [owner, organizer, carrier].map((user) => ({
            userId: user.id,
            status: "ACCEPTED" as const,
          })),
        },
      },
    });
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    organizer = await createTestUser();
    carrier = await createTestUser();
    outsider = await createTestUser();
    const category = await createTestCategory();
    gear = await prisma.gearItem.create({
      data: {
        userId: owner.id,
        categoryId: category.id,
        name: "Crew tent",
        notes: "Private ownership note",
      },
    });
    await prisma.friendship.createMany({
      data: [
        { userId: owner.id, friendId: organizer.id, status: "ACCEPTED" },
        { userId: owner.id, friendId: carrier.id, status: "ACCEPTED" },
      ],
    });
    trip = await makeTrip();
    session.userId = null;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(cleanDatabase);
  const proposal = async (tripId = trip.id) => {
    expect(
      (
        await addGearPlanToTrip(organizer.id, {
          tripId,
          gearItems: [
            { gearId: gear.id, isShared: true, carriedById: carrier.id },
          ],
        })
      ).success,
    ).toBe(true);
    return prisma.tripGear.findUniqueOrThrow({
      where: { tripId_gearId: { tripId, gearId: gear.id } },
    });
  };
  const accepted = async () => {
    const row = await proposal();
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, carrier.id, "CARRIER_ACCEPT")).success,
    ).toBe(true);
    return prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } });
  };
  const handedOver = async () => {
    const row = await accepted();
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(true);
    return prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } });
  };
  it("keeps a queued pickup from committing after the carrier blocks the owner", async () => {
    const row = await accepted();
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const gate = await pool.connect();
    let pending: ReturnType<typeof setGearCommitment> | undefined;
    try {
      await gate.query("BEGIN");
      await gate.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`friendship:${JSON.stringify([owner.id, carrier.id].sort())}`],
      );
      pending = setGearCommitment(row.id, owner.id, "OWNER_HANDOFF");
      let waiting = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await gate.query<{ waiting: boolean }>(`SELECT EXISTS (
          SELECT 1 FROM pg_locks held JOIN pg_locks queued
          ON queued.locktype = held.locktype AND queued.classid = held.classid AND queued.objid = held.objid AND queued.objsubid = held.objsubid
          WHERE held.pid = pg_backend_pid() AND held.locktype = 'advisory' AND held.granted AND NOT queued.granted
        ) AS waiting`);
        if (result.rows[0].waiting) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await gate.query(
        'INSERT INTO "Friendship" (id, "userId", "friendId", status, "updatedAt") VALUES ($1,$2,$3,\'BLOCKED\',NOW())',
        ["pickup-block", carrier.id, owner.id],
      );
      await gate.query("COMMIT");
      expect((await pending).success).toBe(false);
      expect(
        (await prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } }))
          .handedOverAt,
      ).toBeNull();
    } finally {
      await gate.query("ROLLBACK");
      await pending;
      gate.release();
      await pool.end();
    }
  });
  it("a committed block cannot interleave between the final check and pickup update", async () => {
    const row = await accepted();
    const original = prisma.$transaction.bind(prisma) as (
      callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => Promise<unknown>;
    let blocked: ReturnType<typeof blockUser> | undefined;
    vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
      callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) =>
      original(async (tx) => {
        const rows = new Proxy(tx.tripGear, {
          get(target, property) {
            if (property !== "update") return Reflect.get(target, property);
            return async (args: Prisma.TripGearUpdateArgs) => {
              blocked = blockUser(carrier.id, owner.id);
              // With the friendship lock held, the block waits through pickup commit.
              await new Promise((resolve) => setTimeout(resolve, 50));
              expect(
                await tx.friendship.findFirst({
                  where: {
                    userId: carrier.id,
                    friendId: owner.id,
                    status: "BLOCKED",
                  },
                }),
              ).toBeNull();
              return target.update(args);
            };
          },
        });
        return callback(
          new Proxy(tx, {
            get(target, property) {
              return property === "tripGear"
                ? rows
                : Reflect.get(target, property);
            },
          }),
        );
      })) as never);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(true);
    expect((await blocked)?.success).toBe(true);
    expect(
      (await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(true);
  });
  it("creates a proposal without inventing owner or carrier consent and sends scoped notifications", async () => {
    const row = await proposal();
    expect(row).toMatchObject({
      ownerApproval: "PENDING",
      carrierAcceptance: "PENDING",
      isPacked: false,
      handedOverAt: null,
      returnedAt: null,
    });
    expect(
      (await prisma.notification.findMany({ where: { sourceId: row.id } }))
        .map((note) => note.userId)
        .sort(),
    ).toEqual([owner.id, carrier.id].sort());
    expect((await togglePacked(row.id, true, organizer.id)).success).toBe(
      false,
    );
    expect(
      await prisma.gearItem.findUnique({ where: { id: gear.id } }),
    ).toMatchObject({ userId: owner.id, notes: "Private ownership note" });
  });
  it("allows an existing physical loan to be returned after a block without permitting new sharing", async () => {
    const row = await handedOver();
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect(
      (await getTripGear(trip.id, carrier.id)).data?.map((item) => item.id),
    ).toContain(row.id);
    expect(
      (await getTripGear(trip.id, owner.id)).data?.map((item) => item.id),
    ).toContain(row.id);
    expect(
      (await setGearCommitment(row.id, outsider.id, "REQUEST_RETURN")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, organizer.id, "CONFIRM_RETURN")).success,
    ).toBe(false);
    expect(
      (await updateTripGear(row.id, carrier.id, { isPacked: true })).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(true);
    expect(
      (await prisma.tripGear.findUnique({ where: { id: row.id } }))?.returnedAt,
    ).toBeInstanceOf(Date);
    expect(
      (await prisma.gearItem.findUnique({ where: { id: gear.id } }))?.userId,
    ).toBe(owner.id);
  });
  it("keeps a blocked proposal from using return decisions to bypass approval or pickup", async () => {
    const row = await proposal();
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect(
      (await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
  });
  it("allows blocked physical returns through the API while denying unrelated roles and new sharing", async () => {
    const row = await accepted();
    const context = { params: Promise.resolve({ id: row.id }) };
    const decide = async (userId: string, action: string) => {
      session.userId = userId;
      return commitment(
        new Request(
          "http://localhost/api/v1/trip-gear/" + row.id + "/commitment",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          },
        ),
        context,
      );
    };
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect((await decide(carrier.id, "REQUEST_RETURN")).status).toBe(403);
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { handedOverAt: new Date() },
    });
    expect((await decide(outsider.id, "REQUEST_RETURN")).status).toBe(403);
    expect((await decide(carrier.id, "CONFIRM_RETURN")).status).toBe(403);
    expect((await decide(owner.id, "OWNER_ACCEPT")).status).toBe(403);
    const requested = await decide(carrier.id, "REQUEST_RETURN");
    expect(requested.status).toBe(200);
    expect((await requested.json()).data.returnRequestedAt).toBeTruthy();
    const received = await decide(owner.id, "CONFIRM_RETURN");
    expect(received.status).toBe(200);
    expect((await received.json()).data.returnedAt).toBeTruthy();
    expect((await decide(owner.id, "CONFIRM_RETURN")).status).toBe(200);
    expect(
      (await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } }))
        .userId,
    ).toBe(owner.id);
  });
  it("auto-accepts only the actual caller’s roles for their own gear", async () => {
    const own = await addGearToTrip(trip.id, gear.id, owner.id);
    expect(own.data).toMatchObject({
      ownerApproval: "ACCEPTED",
      carrierAcceptance: "ACCEPTED",
      carriedById: owner.id,
    });
    expect((await togglePacked(own.data!.id, true, owner.id)).success).toBe(
      true,
    );
    expect(
      (await setGearCommitment(own.data!.id, owner.id, "OWNER_HANDOFF"))
        .success,
    ).toBe(false);
  });
  it("accepts both roles together when the owner is also the carrier", async () => {
    const row = (await addGearToTrip(trip.id, gear.id, organizer.id, true))
      .data!;
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).data,
    ).toMatchObject({
      ownerApproval: "ACCEPTED",
      carrierAcceptance: "ACCEPTED",
    });
  });
  it("requires owner and carrier decisions, then actual pickup before packing borrowed gear", async () => {
    const row = await accepted();
    expect((await togglePacked(row.id, true, carrier.id)).success).toBe(false);
    expect(
      (await setGearCommitment(row.id, organizer.id, "OWNER_HANDOFF")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(true);
    expect((await togglePacked(row.id, true, carrier.id)).success).toBe(true);
  });
  it("does not allow the organizer or another crew member to accept another person’s commitment", async () => {
    const row = await proposal();
    expect(
      (await setGearCommitment(row.id, organizer.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "CARRIER_ACCEPT")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, outsider.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
    expect(
      (await updateTripGear(row.id, outsider.id, { quantity: 2 })).success,
    ).toBe(false);
  });
  it("preserves declines and prevents packing until the declined commitment is accepted", async () => {
    const row = await proposal();
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_DECLINE")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, carrier.id, "CARRIER_ACCEPT")).success,
    ).toBe(true);
    expect((await togglePacked(row.id, true, carrier.id)).success).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(true);
  });
  it("resets packed state and consent after a quantity or carrier change", async () => {
    const row = await accepted();
    const changed = await updateTripGear(row.id, organizer.id, {
      quantity: 2,
      carriedById: owner.id,
    });
    expect(changed.data).toMatchObject({
      quantity: 2,
      carriedById: owner.id,
      isPacked: false,
      ownerApproval: "PENDING",
      carrierAcceptance: "PENDING",
    });
    const ownerChanged = await updateTripGear(row.id, owner.id, {
      quantity: 3,
    });
    expect(ownerChanged.data).toMatchObject({
      quantity: 3,
      ownerApproval: "ACCEPTED",
      carrierAcceptance: "ACCEPTED",
    });
    expect(
      (await updateTripGear(row.id, owner.id, { quantity: 4, isPacked: true }))
        .success,
    ).toBe(false);
  });
  it.each([0, 101, 1.5, -1])(
    "rejects invalid quantity %s",
    async (quantity) => {
      const row = await proposal();
      expect(
        (await updateTripGear(row.id, organizer.id, { quantity })).success,
      ).toBe(false);
      expect(
        (await prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } }))
          .quantity,
      ).toBe(1);
    },
  );
  it("rejects an invited carrier, departed owner, and either-direction block", async () => {
    const row = await proposal();
    await prisma.participant.create({
      data: { tripId: trip.id, userId: outsider.id, status: "INVITED" },
    });
    expect(
      (await updateTripGear(row.id, organizer.id, { carriedById: outsider.id }))
        .success,
    ).toBe(false);
    await prisma.participant.update({
      where: { userId_tripId: { userId: owner.id, tripId: trip.id } },
      data: { status: "INVITED" },
    });
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
    await prisma.participant.update({
      where: { userId_tripId: { userId: owner.id, tripId: trip.id } },
      data: { status: "ACCEPTED" },
    });
    await prisma.friendship.create({
      data: { userId: carrier.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
    expect((await getTripGear(trip.id, carrier.id)).data).toEqual([]);
  });
  it("serializes approvals and prevents two overlapping trips accepting the same physical gear", async () => {
    await accepted();
    const second = await makeTrip("2027-01-03", "2027-01-05");
    const row = await proposal(second.id);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, carrier.id, "CARRIER_ACCEPT")).success,
    ).toBe(false);
    expect(
      (await prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } }))
        .carrierAcceptance,
    ).toBe("PENDING");
  });
  it("allows nonoverlapping accepted plans before pickup but blocks overdue physical loans until return", async () => {
    const row = await accepted();
    const second = await makeTrip("2027-01-04", "2027-01-05");
    const next = await proposal(second.id);
    await setGearCommitment(next.id, owner.id, "OWNER_ACCEPT");
    expect(
      (await setGearCommitment(next.id, carrier.id, "CARRIER_ACCEPT")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(true);
    expect(
      (await setGearCommitment(next.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(false);
    await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN");
    await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN");
    expect(
      (await setGearCommitment(next.id, owner.id, "OWNER_HANDOFF")).success,
    ).toBe(true);
  });
  it("finishes the carrier-request and owner-confirm return loop without moving closet ownership", async () => {
    const row = await handedOver();
    expect(
      (await setGearCommitment(row.id, owner.id, "REQUEST_RETURN")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success,
    ).toBe(true);
    expect((await togglePacked(row.id, true, carrier.id)).success).toBe(false);
    const returned = await setGearCommitment(
      row.id,
      owner.id,
      "CONFIRM_RETURN",
    );
    expect(returned.data?.returnedAt).toBeInstanceOf(Date);
    expect(
      (await updateTripGear(row.id, owner.id, { quantity: 2 })).success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success,
    ).toBe(true);
    expect(
      (await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } }))
        .userId,
    ).toBe(owner.id);
  });
  it("prevents edit, decline, removal, and trip deletion from erasing an outstanding physical handoff", async () => {
    const row = await handedOver();
    expect(
      (await updateTripGear(row.id, owner.id, { carriedById: owner.id }))
        .success,
    ).toBe(false);
    expect(
      (await setGearCommitment(row.id, carrier.id, "CARRIER_DECLINE")).success,
    ).toBe(false);
    expect((await removeGearFromTrip(row.id, organizer.id)).success).toBe(
      false,
    );
    expect((await deleteTrip(trip.id, organizer.id)).success).toBe(false);
    await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN");
    await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN");
    expect((await deleteTrip(trip.id, organizer.id)).success).toBe(true);
  });
  it("makes duplicate approvals and pickup idempotent without duplicate notifications", async () => {
    const row = await proposal();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        setGearCommitment(row.id, owner.id, "OWNER_ACCEPT"),
      ),
    );
    expect(results.every((result) => result.success)).toBe(true);
    const count = await prisma.notification.count({
      where: { sourceId: row.id },
    });
    await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT");
    expect(
      await prisma.notification.count({ where: { sourceId: row.id } }),
    ).toBe(count);
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "blocks new decisions and assignments while a related deletion job is %s",
    async (status) => {
      const row = await proposal();
      await prisma.accountDeletionJob.create({
        data: { userId: carrier.id, status },
      });
      expect(
        (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
      ).toBe(false);
      expect(
        (await updateTripGear(row.id, organizer.id, { quantity: 2 })).success,
      ).toBe(false);
      await prisma.accountDeletionJob.create({
        data: { userId: owner.id, status },
      });
      const second = await makeTrip("2027-02-01", "2027-02-02");
      expect((await addGearToTrip(second.id, gear.id, owner.id)).success).toBe(
        false,
      );
    },
  );
  it.each((["organizer", "owner", "carrier"] as const).flatMap(role => (["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const).map(status => ({ role, status }))))("allows active loan parties to settle while $role has $status intent without notifying them", async ({ role, status }) => {
    const row = await handedOver();
    await prisma.notification.deleteMany({ where: { sourceId: row.id } });
    await prisma.accountDeletionJob.create({ data: { userId: { organizer, owner, carrier }[role].id, status } });
    if (role === "carrier") {
      expect((await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success).toBe(false);
      await prisma.tripGear.update({ where: { id: row.id }, data: { returnRequestedAt: new Date() } });
      expect((await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success).toBe(true);
    } else {
      expect((await setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")).success).toBe(true);
      if (role === "owner") expect((await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success).toBe(false);
      else expect((await setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")).success).toBe(true);
    }
    const deletingId = { organizer, owner, carrier }[role].id;
    expect(await prisma.notification.count({ where: { userId: deletingId, sourceId: row.id } })).toBe(0);
    expect((await setGearCommitment(row.id, organizer.id, "CONFIRM_RETURN")).success).toBe(false);
    expect((await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } })).userId).toBe(owner.id);
  });
  it("serializes repeated return requests and confirmations without duplicate notifications", async () => {
    const row = await handedOver();
    await prisma.accountDeletionJob.create({ data: { userId: organizer.id, status: "FAILED" } });
    const before = await prisma.notification.count({ where: { sourceId: row.id } });
    const requests = await Promise.all(Array.from({ length: 4 }, () => setGearCommitment(row.id, carrier.id, "REQUEST_RETURN")));
    expect(requests.every(result => result.success)).toBe(true);
    const requested = await prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } });
    expect(await prisma.notification.count({ where: { sourceId: row.id } })).toBe(before + 1);
    const confirms = await Promise.all(Array.from({ length: 4 }, () => setGearCommitment(row.id, owner.id, "CONFIRM_RETURN")));
    expect(confirms.every(result => result.success)).toBe(true);
    const returned = await prisma.tripGear.findUniqueOrThrow({ where: { id: row.id } });
    expect(returned.returnRequestedAt).toEqual(requested.returnRequestedAt);
    expect(returned.returnedAt).toBeInstanceOf(Date);
    expect(await prisma.notification.count({ where: { sourceId: row.id } })).toBe(before + 2);
  });
  it("keeps listed gear out of new proposals and rejects accepting legacy proposals while listed", async () => {
    const row = await proposal();
    expect(
      (
        await createListing(owner.id, {
          gearId: gear.id,
          description: "Tent",
          priceCents: 100,
          currency: "CAD",
          pickupArea: "Toronto",
        })
      ).success,
    ).toBe(false);
    await prisma.marketplaceListing.create({
      data: {
        gearId: gear.id,
        sellerId: owner.id,
        title: "Tent",
        description: "Tent",
        priceCents: 100,
        currency: "CAD",
        pickupArea: "Toronto",
        condition: "GOOD",
        categoryName: "Shelter",
      },
    });
    expect(
      (await setGearCommitment(row.id, owner.id, "OWNER_ACCEPT")).success,
    ).toBe(false);
  });
  it("protects private saved kit metadata in trip reads and discovery", async () => {
    await prisma.trip.update({
      where: { id: trip.id },
      data: {
        plannedKit: [{ name: "Private kit" }],
        importKey: "private-import",
        sourceTripId: trip.id,
      },
    });
    for (const result of [
      await getTrip(trip.id, owner.id),
      await getTrips(owner.id),
      await getFriendTrips(owner.id),
    ])
      expect(JSON.stringify(result)).not.toMatch(
        /plannedKit|importKey|sourceTripId|Private kit/,
      );
    expect((await getTrip(trip.id, organizer.id)).trip).toHaveProperty(
      "plannedKit",
    );
  });
  it("enforces body validation, roles, and authentication through the new API endpoints", async () => {
    const row = await proposal();
    const context = { params: Promise.resolve({ id: row.id }) };
    const request = (body: unknown) =>
      new Request("http://localhost/api/v1/trip-gear/" + row.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    expect(
      (await commitment(request({ action: "OWNER_ACCEPT" }), context)).status,
    ).toBe(401);
    session.userId = outsider.id;
    expect(
      (await commitment(request({ action: "OWNER_ACCEPT" }), context)).status,
    ).toBe(403);
    session.userId = owner.id;
    expect(
      (await commitment(request({ action: "UNKNOWN" }), context)).status,
    ).toBe(400);
    expect(
      (await commitment(request({ action: "OWNER_ACCEPT" }), context)).status,
    ).toBe(200);
    expect((await PATCH(request({ quantity: 101 }), context)).status).toBe(400);
    expect((await PATCH(request({ quantity: 2 }), context)).status).toBe(200);
  });
});
