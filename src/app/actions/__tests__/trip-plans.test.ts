import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { createTrip } from "@/lib/services/trips";
import { addGearPlanToTrip, removeGearFromTrip } from "@/lib/services/tripGear";
import {
  applyPlannedKit,
  createReviewedTrip,
  getTripPlanContext,
} from "@/lib/services/tripPlans";
import {
  GET as getImport,
  POST as postImport,
} from "@/app/api/v1/trips/import/route";
import {
  GET as getKit,
  POST as postKit,
} from "@/app/api/v1/trips/[id]/kit/route";
vi.mock("@/lib/supabase/api", () => ({
  getApiUser: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: vi.fn().mockResolvedValue(null),
  unauthorizedAction: { success: false, error: "Sign in to continue." },
}));
import * as actions from "@/app/actions/tripPlans";

describe("reviewed demo import and reusable crew kits", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>,
    friend: typeof owner,
    outsider: typeof owner;
  let ownGear: Awaited<ReturnType<typeof prisma.gearItem.create>>,
    friendGear: typeof ownGear,
    sourceId: string;
  const input = (patch: Record<string, unknown> = {}) => ({
    importKey: randomUUID(),
    trip: {
      name: "Reviewed trip",
      startDate: "2027-03-01",
      type: "OVERNIGHT",
      difficulty: "MODERATE",
      visibility: "FRIENDS_ONLY",
    },
    friendIds: [friend.id],
    gearIds: [ownGear.id],
    ...patch,
  });
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    friend = await createTestUser();
    outsider = await createTestUser();
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: friend.id, status: "ACCEPTED" },
    });
    const category = await createTestCategory();
    ownGear = await prisma.gearItem.create({
      data: {
        userId: owner.id,
        categoryId: category.id,
        name: "Real tent",
        notes: "Private owner note",
      },
    });
    friendGear = await prisma.gearItem.create({
      data: {
        userId: friend.id,
        categoryId: category.id,
        name: "Real stove",
        notes: "Private friend note",
      },
    });
    const source = await createTrip(owner.id, {
      name: "Previous crew trip",
      startDate: "2027-02-01",
      type: "OVERNIGHT",
      difficulty: "MODERATE",
    });
    expect(source.success).toBe(true);
    sourceId = source.data!.id;
    await prisma.participant.create({
      data: { userId: friend.id, tripId: sourceId, status: "ACCEPTED" },
    });
    await prisma.tripGear.createMany({
      data: [ownGear, friendGear].map((gear) => ({
        tripId: sourceId,
        gearId: gear.id,
        carriedById: gear.userId,
        isShared: true,
        isPacked: true,
        ownerApproval: "ACCEPTED",
        carrierAcceptance: "ACCEPTED",
      })),
    });
  });
  afterAll(cleanDatabase);
  it("rejects an invitation blocked while the reviewed trip waits for its gear lock", async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const blocker = await pool.connect();
    let pending: ReturnType<typeof createReviewedTrip> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`marketplace:gear:${ownGear.id}`],
      );
      const reviewed = input();
      pending = createReviewedTrip(owner.id, reviewed);
      let waiting = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await blocker.query<{
          waiting: boolean;
        }>(`SELECT EXISTS (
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
      // Publish the friendship change directly: blockUser now serializes accounts,
      // which this import already holds while the test controls its gear lock.
      await prisma.friendship.create({ data: { userId: friend.id, friendId: owner.id, status: "BLOCKED" } });
      await blocker.query("COMMIT");
      expect((await pending).success).toBe(false);
      expect(await prisma.trip.count()).toBe(1);
      expect(
        await prisma.notification.count({
          where: { userId: friend.id, type: "TRIP_INVITE" },
        }),
      ).toBe(0);
    } finally {
      await blocker.query("ROLLBACK");
      await pending;
      blocker.release();
      await pool.end();
    }
  });
  it("atomically imports real owned gear and invitations once under concurrent retries", async () => {
    const reviewed = input();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => createReviewedTrip(owner.id, reviewed)),
    );
    expect(results.every((result) => result.success)).toBe(true);
    const ids = results.flatMap((result) =>
      result.success ? [result.tripId] : [],
    );
    expect(new Set(ids).size).toBe(1);
    const created = await prisma.trip.findUniqueOrThrow({
      where: { id: ids[0] },
      include: { participants: true, gearList: true },
    });
    expect(
      created.participants.find((person) => person.userId === friend.id)
        ?.status,
    ).toBe("INVITED");
    expect(created.gearList).toHaveLength(1);
    expect(created.gearList[0]).toMatchObject({
      gearId: ownGear.id,
      carriedById: owner.id,
      isPacked: false,
      ownerApproval: "ACCEPTED",
      carrierAcceptance: "ACCEPTED",
    });
    expect(
      await prisma.notification.count({ where: { sourceId: created.id } }),
    ).toBe(1);
    expect(await prisma.user.count()).toBe(3);
    expect(await prisma.gearItem.count()).toBe(2);
    expect((await createReviewedTrip(owner.id, reviewed)).success).toBe(true);
  });
  it("rejects sample IDs, foreign closets, blocked friends and unavailable listings without creating a trip", async () => {
    expect(
      (await createReviewedTrip(owner.id, input({ gearIds: ["tent"] })))
        .success,
    ).toBe(false);
    expect(
      (await createReviewedTrip(owner.id, input({ gearIds: [friendGear.id] })))
        .success,
    ).toBe(false);
    expect(
      (await createReviewedTrip(owner.id, input({ friendIds: [outsider.id] })))
        .success,
    ).toBe(false);
    await prisma.friendship.create({
      data: { userId: friend.id, friendId: owner.id, status: "BLOCKED" },
    });
    expect((await createReviewedTrip(owner.id, input())).success).toBe(false);
    await prisma.marketplaceListing.create({
      data: {
        sellerId: owner.id,
        gearId: ownGear.id,
        title: "Tent",
        description: "Listing",
        pickupArea: "Toronto",
        categoryName: "Shelter",
        condition: "GOOD",
        priceCents: 1000,
      },
    });
    expect(
      (await createReviewedTrip(owner.id, input({ friendIds: [] }))).success,
    ).toBe(false);
    expect(await prisma.trip.count()).toBe(1);
  });
  it("keeps reusable manifests private and excludes unconfirmed equipment", async () => {
    expect((await getTripPlanContext(outsider.id, sourceId)).success).toBe(
      false,
    );
    expect(
      (
        await createReviewedTrip(
          outsider.id,
          input({ sourceTripId: sourceId, friendIds: [], gearIds: [] }),
        )
      ).success,
    ).toBe(false);
    await prisma.tripGear.update({
      where: { tripId_gearId: { tripId: sourceId, gearId: friendGear.id } },
      data: { ownerApproval: "PENDING" },
    });
    const review = await getTripPlanContext(owner.id, sourceId);
    expect(review.success && review.items.map((item) => item.gearId)).toEqual([
      ownGear.id,
    ]);
    expect(JSON.stringify(review)).not.toMatch(
      /Private owner note|Private friend note|notes|email/,
    );
    expect(
      (
        await createReviewedTrip(
          owner.id,
          input({ sourceTripId: sourceId, gearIds: [friendGear.id] }),
        )
      ).success,
    ).toBe(false);
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "denies reviewed import retries and kit cleanup during %s deletion",
    async (status) => {
      const reviewed = input();
      const created = await createReviewedTrip(owner.id, reviewed);
      expect(created.success).toBe(true);
      if (!created.success) throw new Error("fixture import failed");
      const kit = [
        { gearId: ownGear.id, ownerId: owner.id, quantity: 1, isShared: true },
      ];
      await prisma.trip.update({
        where: { id: created.tripId },
        data: { plannedKit: kit },
      });
      await prisma.accountDeletionJob.create({
        data: { userId: owner.id, status },
      });
      expect(await createReviewedTrip(owner.id, reviewed)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await createReviewedTrip(owner.id, input())).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(
        await applyPlannedKit(owner.id, created.tripId, [ownGear.id]),
      ).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(
        (await prisma.trip.findUniqueOrThrow({ where: { id: created.tripId } }))
          .plannedKit,
      ).toEqual(kit);
      expect(
        await prisma.trip.count({
          where: { organizerId: owner.id, name: "Reviewed trip" },
        }),
      ).toBe(1);
    },
  );

  it("rechecks deletion intent after waiting to finish an already applied kit", async () => {
    const reviewed = input();
    const created = await createReviewedTrip(owner.id, reviewed);
    if (!created.success) throw new Error("fixture import failed");
    const kit = [
      { gearId: ownGear.id, ownerId: owner.id, quantity: 1, isShared: true },
    ];
    await prisma.trip.update({
      where: { id: created.tripId },
      data: { plannedKit: kit },
    });
    const connection = new URL(process.env.DATABASE_URL!);
    const pool = new Pool({ connectionString: connection.toString(), max: 1 });
    const blocker = await pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        created.tripId,
      ]);
      const pending = applyPlannedKit(owner.id, created.tripId, [ownGear.id]);
      await vi.waitFor(
        async () => {
          await blocker.query("SELECT pg_stat_clear_snapshot()");
          const waiting = await blocker.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name='gearpack' AND wait_event='advisory' AND query LIKE '%hashtext%'",
          );
          expect(waiting.rows[0].n).toBeGreaterThan(0);
        },
        { timeout: 5000 },
      );
      await blocker.query(
        'INSERT INTO "AccountDeletionJob" (id,"userId",status,"updatedAt") VALUES ($1,$2,$3,now())',
        [randomUUID(), owner.id, "FAILED"],
      );
      await blocker.query("COMMIT");
      expect(await pending).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(
        (await prisma.trip.findUniqueOrThrow({ where: { id: created.tripId } }))
          .plannedKit,
      ).toEqual(kit);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await pool.end();
    }
  });

  it.each([false, true])("retains removed draft references when cleanup races a gear removal (partial=%s)", async partial => {
    const extra = await prisma.gearItem.create({ data: { userId: friend.id, categoryId: friendGear.categoryId, name: "Pot" } });
    await prisma.tripGear.create({ data: { tripId: sourceId, gearId: extra.id, carriedById: friend.id, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED", isShared: true } });
    const chosen = partial ? [friendGear.id, extra.id] : [friendGear.id];
    const created = await createReviewedTrip(owner.id, input({ sourceTripId: sourceId, gearIds: chosen }));
    if (!created.success) throw new Error(created.error);
    await prisma.participant.update({ where: { userId_tripId: { userId: friend.id, tripId: created.tripId } }, data: { status: "ACCEPTED" } });
    let reached!: () => void, resume!: () => void;
    const paused = new Promise<void>(resolve => { reached = resolve }), released = new Promise<void>(resolve => { resume = resolve });
    const original = Client.prototype.query;
    let intercepted = false;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
      // addGearPlanToTrip uses $queryRaw SELECT; final cleanup uses $executeRaw SELECT.
      if (!intercepted && text?.startsWith("SELECT pg_advisory_xact_lock(hashtext(") && !text.includes("::text")) {
        intercepted = true;
        return released.then(() => Reflect.apply(original, this, args));
      }
      return Reflect.apply(original, this, args);
    } as typeof original);
    let applying: ReturnType<typeof applyPlannedKit> | undefined;
    try {
      // Notify when proposal commit is visible and cleanup has been intercepted.
      applying = applyPlannedKit(owner.id, created.tripId, chosen);
      await vi.waitFor(async () => {
        expect(intercepted).toBe(true);
        expect(await prisma.tripGear.count({ where: { tripId: created.tripId } })).toBe(chosen.length);
        reached();
      });
      await paused;
      const row = await prisma.tripGear.findUniqueOrThrow({ where: { tripId_gearId: { tripId: created.tripId, gearId: friendGear.id } } });
      expect(await removeGearFromTrip(row.id, friend.id)).toMatchObject({ success: true });
      resume();
      expect(await applying).toMatchObject({ success: false, code: "CONFLICT" });
      const current = await prisma.trip.findUniqueOrThrow({ where: { id: created.tripId } });
      expect(current.plannedKit).toEqual([{ gearId: friendGear.id, ownerId: friend.id, quantity: 1, isShared: true }]);
      expect(await prisma.tripGear.count({ where: { tripId: created.tripId } })).toBe(partial ? 1 : 0);
    } finally { resume(); await applying; spy.mockRestore(); }
  });
  it("waits for a source organizer deletion before creating a reused trip", async () => {
    await prisma.trip.update({ where: { id: sourceId }, data: { organizerId: outsider.id } });
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let creating: ReturnType<typeof createReviewedTrip> | undefined;
    try {
      await control.query("BEGIN");
      await control.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`account-delete:${outsider.id}`]);
      await control.query('INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)', [randomUUID(), outsider.id]);
      const { rows: [{ pid }] } = await control.query("SELECT pg_backend_pid() AS pid");
      creating = createReviewedTrip(owner.id, input({ sourceTripId: sourceId, gearIds: [ownGear.id] }));
      await vi.waitFor(async () => {
        await control.query("SELECT pg_stat_clear_snapshot()");
        expect((await control.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting", [pid])).rows[0].waiting).toBe(true);
      });
      await control.query("COMMIT");
      expect(await creating).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(await prisma.trip.count()).toBe(1);
      expect(await prisma.notification.count()).toBe(0);
    } finally { await control.query("ROLLBACK"); await creating; await control.end(); }
  });
  it("retains friend kit proposals until they join and starts fresh commitments", async () => {
    const result = await createReviewedTrip(
      owner.id,
      input({ sourceTripId: sourceId, gearIds: [ownGear.id, friendGear.id] }),
    );
    expect(result.success).toBe(true);
    if (!result.success) throw new Error(result.error);
    const pending = await prisma.trip.findUniqueOrThrow({
      where: { id: result.tripId },
      include: { gearList: true },
    });
    expect(pending.gearList.map((item) => item.gearId)).toEqual([ownGear.id]);
    expect(pending.plannedKit).toEqual([
      {
        gearId: friendGear.id,
        ownerId: friend.id,
        quantity: 1,
        isShared: true,
      },
    ]);
    expect(
      (await getTripPlanContext(friend.id, undefined, result.tripId)).success,
    ).toBe(false);
    expect(
      (await applyPlannedKit(owner.id, result.tripId, [friendGear.id])).success,
    ).toBe(false);
    await prisma.participant.update({
      where: { userId_tripId: { userId: friend.id, tripId: result.tripId } },
      data: { status: "ACCEPTED" },
    });
    expect(
      (await applyPlannedKit(owner.id, result.tripId, [friendGear.id])).success,
    ).toBe(true);
    const proposed = await prisma.tripGear.findUniqueOrThrow({
      where: {
        tripId_gearId: { tripId: result.tripId, gearId: friendGear.id },
      },
    });
    expect(proposed).toMatchObject({
      isPacked: false,
      ownerApproval: "PENDING",
      carrierAcceptance: "PENDING",
      carriedById: friend.id,
    });
    expect(
      (await prisma.trip.findUniqueOrThrow({ where: { id: result.tripId } }))
        .plannedKit,
    ).toEqual([]);
  });
  it("treats a completed kit submission and mixed applied/pending items as idempotent", async () => {
    const extra = await prisma.gearItem.create({
      data: {
        userId: friend.id,
        categoryId: friendGear.categoryId,
        name: "Real pot",
      },
    });
    await prisma.tripGear.create({
      data: {
        tripId: sourceId,
        gearId: extra.id,
        carriedById: friend.id,
        isShared: true,
        ownerApproval: "ACCEPTED",
        carrierAcceptance: "ACCEPTED",
      },
    });
    const result = await createReviewedTrip(
      owner.id,
      input({ sourceTripId: sourceId, gearIds: [friendGear.id, extra.id] }),
    );
    if (!result.success) throw new Error(result.error);
    await prisma.participant.update({
      where: { userId_tripId: { userId: friend.id, tripId: result.tripId } },
      data: { status: "ACCEPTED" },
    });
    expect(
      (await applyPlannedKit(owner.id, result.tripId, [friendGear.id])).success,
    ).toBe(true);
    const afterFirst = await prisma.notification.count();
    expect(
      (await applyPlannedKit(owner.id, result.tripId, [friendGear.id])).success,
    ).toBe(true);
    expect(await prisma.notification.count()).toBe(afterFirst);
    expect(
      (
        await applyPlannedKit(owner.id, result.tripId, [
          friendGear.id,
          randomUUID(),
        ])
      ).success,
    ).toBe(false);
    expect(
      (
        await applyPlannedKit(owner.id, result.tripId, [
          friendGear.id,
          extra.id,
        ])
      ).success,
    ).toBe(true);
    const afterMixed = await prisma.notification.count();
    expect(
      (
        await applyPlannedKit(owner.id, result.tripId, [
          friendGear.id,
          extra.id,
        ])
      ).success,
    ).toBe(true);
    expect(await prisma.notification.count()).toBe(afterMixed);
    expect(
      await prisma.tripGear.count({ where: { tripId: result.tripId } }),
    ).toBe(2);
    expect(
      (await prisma.trip.findUniqueOrThrow({ where: { id: result.tripId } }))
        .plannedKit,
    ).toEqual([]);
    expect(
      (await applyPlannedKit(outsider.id, result.tripId, [friendGear.id]))
        .success,
    ).toBe(false);
  });
  it("recovers a cleanup failure after the gear proposal committed", async () => {
    const result = await createReviewedTrip(
      owner.id,
      input({ sourceTripId: sourceId, gearIds: [friendGear.id] }),
    );
    if (!result.success) throw new Error(result.error);
    await prisma.participant.update({
      where: { userId_tripId: { userId: friend.id, tripId: result.tripId } },
      data: { status: "ACCEPTED" },
    });
    // Simulate the durable state after proposal commit but before reference cleanup.
    expect(
      (
        await addGearPlanToTrip(owner.id, {
          tripId: result.tripId,
          gearItems: [
            {
              gearId: friendGear.id,
              quantity: 1,
              isShared: true,
              carriedById: friend.id,
            },
          ],
        })
      ).success,
    ).toBe(true);
    expect(
      (await prisma.trip.findUniqueOrThrow({ where: { id: result.tripId } }))
        .plannedKit,
    ).toHaveLength(1);
    expect(
      await prisma.tripGear.count({ where: { tripId: result.tripId } }),
    ).toBe(1);
    const notifications = await prisma.notification.count();
    expect(
      (await applyPlannedKit(owner.id, result.tripId, [friendGear.id])).success,
    ).toBe(true);
    expect(await prisma.notification.count()).toBe(notifications);
    expect(
      (await prisma.trip.findUniqueOrThrow({ where: { id: result.tripId } }))
        .plannedKit,
    ).toEqual([]);
  });
  it("rejects reused gear after friendship changes and gear still physically on loan", async () => {
    await prisma.tripGear.update({
      where: { tripId_gearId: { tripId: sourceId, gearId: ownGear.id } },
      data: { handedOverAt: new Date() },
    });
    expect(
      (await createReviewedTrip(owner.id, input({ friendIds: [] }))).success,
    ).toBe(false);
    await prisma.friendship.deleteMany();
    const context = await getTripPlanContext(owner.id, sourceId);
    expect(
      context.success &&
        context.items.some((item) => item.gearId === friendGear.id),
    ).toBe(false);
  });
  it("guards every new API and action route before reading trip or closet data", async () => {
    const request = new Request("http://localhost/api/v1/trips/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input()),
    });
    expect(
      (await getImport(new Request("http://localhost/api/v1/trips/import")))
        .status,
    ).toBe(401);
    expect((await postImport(request)).status).toBe(401);
    expect(
      (
        await getKit(new Request("http://localhost"), {
          params: Promise.resolve({ id: sourceId }),
        })
      ).status,
    ).toBe(401);
    expect(
      (await postKit(request, { params: Promise.resolve({ id: sourceId }) }))
        .status,
    ).toBe(401);
    expect((await actions.getTripPlanContext(sourceId)).success).toBe(false);
    expect((await actions.createReviewedTrip(input(), owner.id)).success).toBe(
      false,
    );
    expect(
      (await actions.applyPlannedKit(sourceId, [ownGear.id], owner.id)).success,
    ).toBe(false);
  });
  it("does not add new commitments or invitations to accounts pending deletion", async () => {
    await prisma.accountDeletionJob.create({ data: { userId: friend.id } });
    expect((await createReviewedTrip(owner.id, input())).success).toBe(false);
    expect(await prisma.trip.count()).toBe(1);
    expect(await prisma.notification.count()).toBe(0);
  });
});
