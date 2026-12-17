import { beforeEach, afterAll, describe, it, expect, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import * as service from "@/lib/services/marketplace";
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: vi.fn().mockResolvedValue(null),
  unauthorizedAction: { success: false, error: "Sign in to continue." },
}));
import * as actions from "@/app/actions/marketplace";
import { getActionUserId } from "@/lib/action-auth";
import {
  addGearToTrip,
  addMultipleGearToTrip,
  addGearPlanToTrip,
} from "@/lib/services/tripGear";
import { deleteGearItem, updateGearItem } from "@/lib/services/gear";
import { isConversationParticipant } from "@/lib/services/messages";

describe("marketplace security and lifecycle", () => {
  let seller: Awaited<ReturnType<typeof createTestUser>>,
    buyer: typeof seller,
    stranger: typeof seller;
  let gear: Awaited<ReturnType<typeof prisma.gearItem.create>>;
  const input = () => ({
    gearId: gear.id,
    description: "Good tent, local pickup.",
    priceCents: 12500,
    currency: "CAD" as const,
    pickupArea: "Toronto",
  });
  async function listing() {
    const r = await service.createListing(seller.id, input());
    expect(r.success).toBe(true);
    return r.data!;
  }
  beforeEach(async () => {
    await cleanDatabase();
    vi.mocked(getActionUserId).mockResolvedValue(null);
    seller = await createTestUser({ preferences: { secret: "private" } });
    buyer = await createTestUser();
    stranger = await createTestUser();
    const category = await createTestCategory();
    gear = await prisma.gearItem.create({
      data: {
        userId: seller.id,
        categoryId: category.id,
        name: "Trail Tent",
        notes: "private closet note",
        weightGrams: 1200,
      },
    });
  });
  afterAll(cleanDatabase);
  it("publishes public snapshots without private gear or user data", async () => {
    const row = await listing();
    const result = await service.getListing(row.id);
    expect(result.data?.title).toBe("Trail Tent");
    expect(JSON.stringify(result)).not.toMatch(
      /private|email|reservedById|gearId|preferences/,
    );
    expect((await service.browseListings()).data).toHaveLength(1);
  });
  it("validates prices, text, currencies and ownership", async () => {
    expect((await service.createListing(stranger.id, input())).success).toBe(
      false,
    );
    for (const patch of [
      { priceCents: -1 },
      { priceCents: 1.5 },
      { priceCents: 10000001 },
      { description: " " },
      { currency: "GBP" },
      { currency: "USD" },
    ]) {
      expect(
        (
          await service.createListing(seller.id, {
            ...input(),
            ...patch,
          } as service.CreateListingInput)
        ).success,
      ).toBe(false);
    }
    expect(
      (await service.browseListings({ minPriceCents: 10, maxPriceCents: 1 }))
        .success,
    ).toBe(false);
    expect((await service.browseListings({ cursor: "bad" })).success).toBe(
      false,
    );
  });
  it("never accepts a forged caller at server action boundaries", async () => {
    expect((await actions.createListing(input())).success).toBe(false);
    expect((await actions.reserveListing(gear.id)).success).toBe(false);
    vi.mocked(getActionUserId).mockResolvedValue(stranger.id);
    expect((await actions.createListing(input())).success).toBe(false);
  });
  it("allows one reservation under concurrent buyers, idempotently retries own hold", async () => {
    const row = await listing();
    const results = await Promise.all([
      service.reserveListing(buyer.id, row.id),
      service.reserveListing(stranger.id, row.id),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    const stored = await prisma.marketplaceListing.findUniqueOrThrow({
      where: { id: row.id },
    });
    const repeat = await service.reserveListing(stored.reservedById!, row.id);
    expect(repeat.success).toBe(true);
    expect(repeat.data?.listing.reservedUntil).toEqual(stored.reservedUntil);
    expect(await prisma.notification.count()).toBe(1);
    expect(await prisma.conversation.count()).toBe(1);
  });
  it("deduplicates simultaneous publishing of a closet item", async () => {
    const results = await Promise.all([
      service.createListing(seller.id, input()),
      service.createListing(seller.id, input()),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(2);
    expect(await prisma.marketplaceListing.count()).toBe(1);
  });
  it("blocks self-reservation and either-direction blocked contacts", async () => {
    const row = await listing();
    expect((await service.reserveListing(seller.id, row.id)).success).toBe(
      false,
    );
    await prisma.friendship.create({
      data: { userId: seller.id, friendId: buyer.id, status: "BLOCKED" },
    });
    expect((await service.reserveListing(buyer.id, row.id)).success).toBe(
      false,
    );
    expect(await service.openListingConversation(buyer.id, row.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  });
  it("creates a scoped chat only for its seller and buyer without requiring friendship", async () => {
    const row = await listing();
    const r = await service.reserveListing(buyer.id, row.id);
    expect(r.success).toBe(true);
    expect(
      await isConversationParticipant(r.data!.conversationId, buyer.id),
    ).toBe(true);
    expect(
      await isConversationParticipant(r.data!.conversationId, seller.id),
    ).toBe(true);
    expect(
      await isConversationParticipant(r.data!.conversationId, stranger.id),
    ).toBe(false);
    expect(
      (await service.getMyReservation(stranger.id, row.id)).data,
    ).toBeNull();
    expect((await service.getMyReservations(buyer.id)).data).toHaveLength(1);
    expect((await service.getMyListings(stranger.id)).data).toHaveLength(0);
  });
  it.each(["cancel", "withdraw", "sold", "new-buyer"] as const)("rejects stale cancellation after %s without modifying or notifying", async operation => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    if (operation === "sold") await service.markSold(seller.id, row.id, (await service.getSaleConfirmation(seller.id, row.id)).data);
    else if (operation === "withdraw") await service.withdrawListing(seller.id, row.id);
    else {
      expect(await service.cancelReservation(buyer.id, row.id)).toMatchObject({ success: true });
      if (operation === "new-buyer") await service.reserveListing(stranger.id, row.id);
    }
    const stored = await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: row.id } });
    const notifications = await prisma.notification.count();
    expect(await service.cancelReservation(buyer.id, row.id)).toMatchObject({ success: false, code: "CONFLICT" });
    expect(await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: row.id } })).toEqual(stored);
    expect(await prisma.notification.count()).toBe(notifications);
  });

  it("only the reserved buyer may cancel and only seller may finish or withdraw", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    expect((await service.cancelReservation(stranger.id, row.id)).success).toBe(
      false,
    );
    expect(
      (
        await service.markSold(
          buyer.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).success,
    ).toBe(false);
    expect((await service.withdrawListing(buyer.id, row.id)).success).toBe(
      false,
    );
    expect((await service.cancelReservation(buyer.id, row.id)).success).toBe(
      true,
    );
    expect(
      (
        await service.markSold(
          seller.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).success,
    ).toBe(false);
    expect((await service.withdrawListing(seller.id, row.id)).success).toBe(
      true,
    );
    expect((await service.getListing(row.id)).data).toBeNull();
    expect((await service.createListing(seller.id, input())).success).toBe(
      true,
    );
  });
  it("links reservation withdrawal notifications to the available marketplace", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    expect((await service.withdrawListing(seller.id, row.id)).success).toBe(
      true,
    );
    const notification = await prisma.notification.findFirst({
      where: { userId: buyer.id, sourceId: row.id },
    });
    expect(notification?.link).toBe("/marketplace");
    expect((await service.getListing(row.id)).data).toBeNull();
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)("suppresses cleanup notices to %s counterparties while preserving the transition", async status => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.notification.deleteMany();
    await prisma.accountDeletionJob.create({ data: { userId: buyer.id, status } });
    expect(await service.withdrawListing(seller.id, row.id)).toMatchObject({ success: true });
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "WITHDRAWN", reservedById: null });
    await prisma.accountDeletionJob.deleteMany();
    const next = await listing();
    await service.reserveListing(buyer.id, next.id);
    await prisma.notification.deleteMany();
    await prisma.accountDeletionJob.create({ data: { userId: seller.id, status } });
    expect(await service.cancelReservation(buyer.id, next.id)).toMatchObject({ success: true });
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ status: "ACTIVE", reservedById: null });
  });
  it.each(["cancel", "withdraw"] as const)("preserves %s cleanup for deleting callers and notifies only the active counterparty", async operation => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.notification.deleteMany();
    const caller = operation === "cancel" ? buyer : seller;
    const recipient = operation === "cancel" ? seller : buyer;
    await prisma.accountDeletionJob.create({ data: { userId: caller.id, status: "FAILED" } });
    expect(await (operation === "cancel" ? service.cancelReservation(caller.id, row.id) : service.withdrawListing(caller.id, row.id))).toMatchObject({ success: true });
    expect(await prisma.notification.findMany()).toMatchObject([{ userId: recipient.id, sourceId: row.id }]);
  });
  it("rejects a changed cleanup buyer snapshot without locking a new account after the gear lock", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.notification.deleteMany();
    const locks: string[] = [];
    const original = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => original(async tx => callback(new Proxy(tx, {
      get(target, property) {
        if (property !== "$executeRaw") return Reflect.get(target, property);
        return async (sql: TemplateStringsArray, key: string) => {
          locks.push(key);
          if (key === `marketplace:gear:${gear.id}`)
            await prisma.marketplaceListing.update({ where: { id: row.id }, data: { reservedById: stranger.id } });
          return target.$executeRaw(sql, key);
        };
      },
    })))) as never);
    expect(await service.withdrawListing(seller.id, row.id)).toMatchObject({ success: false, code: "CONFLICT" });
    expect(locks.slice(0, 2)).toEqual([buyer.id, seller.id].sort().map(id => `account-delete:${id}`));
    expect(locks).not.toContain(`account-delete:${stranger.id}`);
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "RESERVED", reservedById: stranger.id });
    vi.restoreAllMocks();
  });
  it("completes a sale without removing or transferring closet gear", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    expect(
      (
        await service.markSold(
          seller.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).data?.status,
    ).toBe("SOLD");
    expect(
      await prisma.gearItem.findUnique({ where: { id: gear.id } }),
    ).toMatchObject({ userId: seller.id, notes: "private closet note" });
    expect((await service.createListing(seller.id, input())).success).toBe(
      false,
    );
    expect((await service.reserveListing(stranger.id, row.id)).success).toBe(
      false,
    );
    expect((await service.browseListings()).data).toHaveLength(0);
  });
  it("provides the seller's sale snapshot through the authorized mine API", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    vi.mocked(getApiUser).mockResolvedValue({
      user: { id: seller.id },
      accessToken: "token",
    } as Awaited<ReturnType<typeof getApiUser>>);
    try {
      const response = await mineRoute.GET(
        new Request("http://localhost/api/v1/marketplace/mine"),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data[0].saleConfirmation).toEqual(
        (await service.getSaleConfirmation(seller.id, row.id)).data,
      );
      const sold = await soldRoute.POST(
        new Request(`http://localhost/api/v1/marketplace/${row.id}/sold`, {
          method: "POST",
          body: JSON.stringify(body.data[0].saleConfirmation),
        }),
        { params: Promise.resolve({ id: row.id }) },
      );
      expect(sold.status).toBe(200);
    } finally {
      vi.mocked(getApiUser).mockResolvedValue(null);
    }
  });
  it("rejects a stale sale when another buyer replaces the reservation", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    const snapshot = (await service.getSaleConfirmation(seller.id, row.id))
      .data;
    await service.cancelReservation(buyer.id, row.id);
    await service.reserveListing(stranger.id, row.id);
    const notifications = await prisma.notification.count();
    expect(await service.markSold(seller.id, row.id, snapshot)).toMatchObject({
      success: false,
      code: "CONFLICT",
    });
    expect(
      await prisma.marketplaceListing.findUnique({ where: { id: row.id } }),
    ).toMatchObject({ status: "RESERVED", reservedById: stranger.id });
    expect(await prisma.notification.count()).toBe(notifications);
    expect(
      (await service.getSaleConfirmation(buyer.id, row.id)).data,
    ).toBeNull();
    expect(await service.markSold(seller.id, row.id)).toMatchObject({
      success: false,
      code: "BAD_REQUEST",
    });
  });
  it("rejects a stale sale when the same buyer reserves again after expiry", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    const snapshot = (await service.getSaleConfirmation(seller.id, row.id))
      .data;
    await prisma.marketplaceListing.update({
      where: { id: row.id },
      data: {
        createdAt: new Date(Date.now() - 172800000),
        reservedUntil: new Date(Date.now() - 1000),
      },
    });
    await service.reserveListing(buyer.id, row.id);
    expect(await service.markSold(seller.id, row.id, snapshot)).toMatchObject({
      success: false,
      code: "CONFLICT",
    });
  });
  it.each(["PENDING", "RUNNING", "FAILED"] as const)(
    "hides deleting seller inventory and prevents sale while deletion is %s",
    async (status) => {
      const row = await listing();
      await service.reserveListing(buyer.id, row.id);
      const snapshot = (await service.getSaleConfirmation(seller.id, row.id))
        .data;
      await prisma.accountDeletionJob.create({
        data: { userId: seller.id, status },
      });
      expect((await service.browseListings({ limit: 1 })).data).toEqual([]);
      expect((await service.getListing(row.id)).data).toBeNull();
      expect((await service.getMyReservations(buyer.id)).data).toEqual([]);
      expect(
        (await service.getMyReservation(buyer.id, row.id)).data,
      ).toBeNull();
      expect(await service.getMyListings(seller.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await service.markSold(seller.id, row.id, snapshot)).toMatchObject(
        { success: false, code: "CONFLICT" },
      );
    },
  );
  it("waits for an in-flight buyer deletion before confirming sale", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    const snapshot = (await service.getSaleConfirmation(seller.id, row.id))
      .data;
    const notifications = await prisma.notification.count();
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let sale: ReturnType<typeof service.markSold> | undefined;
    try {
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`account-delete:${buyer.id}`],
      );
      await control.query(
        'INSERT INTO "AccountDeletionJob" (id, "userId") VALUES ($1, $2)',
        [randomUUID(), buyer.id],
      );
      const {
        rows: [{ pid }],
      } = await control.query("SELECT pg_backend_pid() AS pid");
      let settled = false;
      sale = service.markSold(seller.id, row.id, snapshot).finally(() => {
        settled = true;
      });
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!settled && !waiting && Date.now() < deadline) {
        const result = await control.query(
          "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
          [pid],
        );
        waiting = result.rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query("COMMIT");
      expect(await sale).toMatchObject({ success: false, code: "CONFLICT" });
      expect(
        await prisma.marketplaceListing.findUnique({ where: { id: row.id } }),
      ).toMatchObject({ status: "RESERVED", reservedById: buyer.id });
      expect(await prisma.notification.count()).toBe(notifications);
    } finally {
      await control.query("ROLLBACK");
      await control.end();
      await sale;
    }
  });
  it("binds marketplace actions to the viewer who opened the page", async () => {
    vi.mocked(getActionUserId).mockImplementation(async (expected) =>
      expected === buyer.id ? buyer.id : null,
    );
    expect(
      (await actions.reserveListing(randomUUID(), seller.id)).success,
    ).toBe(false);
    expect((await actions.createListing(input(), seller.id)).success).toBe(
      false,
    );
    expect(vi.mocked(getActionUserId)).toHaveBeenCalledWith(seller.id);
    expect((await actions.reserveListing(randomUUID())).success).toBe(false);
    expect(await prisma.marketplaceListing.count()).toBe(0);
  });
  it("hides a deleting buyer identity while preserving the seller's listing", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.accountDeletionJob.create({
      data: { userId: buyer.id, status: "FAILED" },
    });
    expect((await service.getMyListings(seller.id)).data).toMatchObject([
      {
        id: row.id,
        reservedBy: null,
        conversationId: null,
        saleConfirmation: null,
      },
    ]);
    expect(
      (await service.getSaleConfirmation(seller.id, row.id)).data,
    ).toBeNull();
    expect(await service.getMyReservations(buyer.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
  });
  it("filters deleting inventory before pagination and excludes legacy currencies from private reads", async () => {
    const row = await listing();
    const otherGear = await prisma.gearItem.create({
      data: { name: "Pack", categoryId: gear.categoryId, userId: stranger.id },
    });
    const other = await service.createListing(stranger.id, {
      ...input(),
      gearId: otherGear.id,
    });
    await prisma.marketplaceListing.update({
      where: { id: row.id },
      data: { createdAt: new Date(Date.now() + 1000) },
    });
    await prisma.accountDeletionJob.create({ data: { userId: seller.id } });
    expect(
      (await service.browseListings({ limit: 1 })).data?.map((item) => item.id),
    ).toEqual([other.data!.id]);
    await service.reserveListing(buyer.id, other.data!.id);
    await prisma.marketplaceListing.update({
      where: { id: other.data!.id },
      data: { currency: "USD" },
    });
    expect((await service.getMyListings(stranger.id)).data).toEqual([]);
    expect((await service.getMyReservations(buyer.id)).data).toEqual([]);
    expect(
      (await service.getMyReservation(buyer.id, other.data!.id)).data,
    ).toBeNull();
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: other.data!.id },
      }),
    ).toMatchObject({ currency: "USD", priceCents: 12500, status: "RESERVED" });
  });
  it("rejects stale private page actions with explicit authentication codes", async () => {
    vi.mocked(getActionUserId).mockImplementation(async (expected) => expected === buyer.id ? buyer.id : null);
    for (const handler of [actions.getMyListings, actions.getMyReservations]) {
      expect(await handler({}, seller.id)).toMatchObject({ success: false, code: "UNAUTHENTICATED", nextCursor: null });
      expect(await handler({})).toMatchObject({ success: false, code: "UNAUTHENTICATED", nextCursor: null });
    }
  });
  it("pages beyond 100 seller listings with tied timestamps and a stable cursor", async () => {
    const timestamp = new Date("2026-01-01T00:00:00Z");
    const ids = Array.from({ length: 105 }, () => randomUUID()).sort().reverse();
    await prisma.marketplaceListing.createMany({ data: ids.map((id) => ({ id, sellerId: seller.id, title: id, description: "Historical item", priceCents: 100, currency: "CAD", pickupArea: "Toronto", condition: "GOOD", categoryName: "Shelter", status: "WITHDRAWN", createdAt: timestamp })) });
    const loaded: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.getMyListings(seller.id, { cursor });
      expect(page.success).toBe(true);
      expect(page.data!.length).toBeLessThanOrEqual(30);
      loaded.push(...page.data!.map((row) => row.id));
      cursor = page.nextCursor ?? undefined;
      if (loaded.length === 30) await prisma.marketplaceListing.update({ where: { id: loaded[0] }, data: { title: "Updated history" } });
    } while (cursor);
    expect(loaded).toEqual(ids);
    expect(new Set(loaded).size).toBe(105);
    const first = await service.getMyListings(seller.id, { limit: 1 });
    expect(await service.getMyReservations(buyer.id, { cursor: first.nextCursor! })).toMatchObject({ success: false, code: "BAD_REQUEST", nextCursor: null });
    for (const input of [{ cursor: "bad" }, { cursor: "x".repeat(301) }, { limit: 51 }, { limit: 0 }])
      expect(await service.getMyListings(seller.id, input)).toMatchObject({ success: false, code: "BAD_REQUEST", nextCursor: null });
    await prisma.accountDeletionJob.create({ data: { userId: seller.id } });
    expect(await service.getMyListings(seller.id, { cursor: first.nextCursor! })).toMatchObject({ success: false, code: "FORBIDDEN", nextCursor: null });
  });
  it("pages reservations after filtering deleting sellers and expired or non-CAD holds", async () => {
    const timestamp = new Date("2026-01-01T00:00:00Z");
    const expires = new Date(Date.now() + 86400000);
    const visibleIds = Array.from({ length: 35 }, () => randomUUID()).sort().reverse();
    const hiddenIds = Array.from({ length: 35 }, () => randomUUID());
    const data = [...visibleIds.map((id) => ({ id, sellerId: stranger.id })), ...hiddenIds.map((id) => ({ id, sellerId: seller.id }))];
    const gearItems = data.map(() => ({ id: randomUUID(), userId: stranger.id, categoryId: gear.categoryId, name: "Reserved gear" }));
    await prisma.gearItem.createMany({ data: gearItems });
    await prisma.marketplaceListing.createMany({ data: data.map((row, i) => ({ ...row, gearId: gearItems[i].id, title: row.id, description: "Local pickup", priceCents: 100, currency: "CAD", pickupArea: "Toronto", condition: "GOOD", categoryName: "Shelter", status: "RESERVED", reservedById: buyer.id, reservedUntil: expires, createdAt: timestamp })) });
    await prisma.accountDeletionJob.create({ data: { userId: seller.id } });
    const first = await service.getMyReservations(buyer.id);
    expect(first.data?.map((row) => row.id)).toEqual(visibleIds.slice(0, 30));
    expect(first.nextCursor).toBeTruthy();
    await prisma.marketplaceListing.update({ where: { id: visibleIds[30] }, data: { currency: "USD" } });
    await prisma.marketplaceListing.update({ where: { id: visibleIds[31] }, data: { reservedUntil: new Date(Date.now() - 1000) } });
    const second = await service.getMyReservations(buyer.id, { cursor: first.nextCursor! });
    expect(second.data?.map((row) => row.id)).toEqual(visibleIds.slice(32));
    expect(second.nextCursor).toBeNull();
    await prisma.accountDeletionJob.create({ data: { userId: buyer.id } });
    expect(await service.getMyReservations(buyer.id, { cursor: first.nextCursor! })).toMatchObject({ success: false, code: "FORBIDDEN" });
  });
  it("projects expired holds as available and permits the next buyer", async () => {
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.marketplaceListing.update({
      where: { id: row.id },
      data: {
        createdAt: new Date(Date.now() - 48 * 3600000),
        reservedUntil: new Date(Date.now() - 3600000),
      },
    });
    expect((await service.getListing(row.id)).data?.status).toBe("ACTIVE");
    expect((await service.getMyReservations(buyer.id)).data).toHaveLength(0);
    expect((await service.getMyListings(seller.id)).data?.[0]).toMatchObject({
      status: "ACTIVE",
      reservedBy: null,
      conversationId: null,
    });
    expect((await service.reserveListing(stranger.id, row.id)).success).toBe(
      true,
    );
  });
  it("does not publish gear while its owner has an unfinished account deletion", async () => {
    await prisma.accountDeletionJob.create({
      data: { userId: seller.id, status: "FAILED" },
    });
    expect((await service.createListing(seller.id, input())).success).toBe(
      false,
    );
    expect(await prisma.marketplaceListing.count()).toBe(0);
  });
  it.each(["seller", "buyer"] as const)(
    "prevents new reservations and inquiries when the %s is being removed",
    async (account) => {
      const row = await listing();
      await prisma.accountDeletionJob.create({
        data: { userId: account === "seller" ? seller.id : buyer.id },
      });
      expect((await service.reserveListing(buyer.id, row.id)).success).toBe(
        false,
      );
      expect(await service.openListingConversation(buyer.id, row.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(
        await prisma.marketplaceListing.findUnique({ where: { id: row.id } }),
      ).toMatchObject({ status: "ACTIVE", reservedById: null });
      expect(await prisma.conversation.count()).toBe(0);
      expect(await prisma.notification.count()).toBe(0);
    },
  );
  it("does not reopen the reserved buyer's chat while that buyer is being removed", async () => {
    const row = await listing();
    const held = await service.reserveListing(buyer.id, row.id);
    expect(held.success).toBe(true);
    await prisma.conversationParticipant.updateMany({
      data: { isArchived: true },
    });
    await prisma.accountDeletionJob.create({ data: { userId: buyer.id } });
    expect(await service.openListingConversation(seller.id, row.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(
      await prisma.conversationParticipant.count({
        where: { isArchived: false },
      }),
    ).toBe(0);
  });
  it.each(["deletion", "block"] as const)(
    "waits for an in-flight %s before creating a reservation",
    async (change) => {
      const row = await listing();
      const control = new Client({
        connectionString: process.env.DATABASE_URL,
      });
      await control.connect();
      let reservation: ReturnType<typeof service.reserveListing> | undefined;
      try {
        await control.query("BEGIN");
        const key =
          change === "deletion"
            ? `account-delete:${seller.id}`
            : `friendship:${JSON.stringify([seller.id, buyer.id].sort())}`;
        await control.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [key],
        );
        if (change === "deletion")
          await control.query(
            'INSERT INTO "AccountDeletionJob" (id, "userId") VALUES ($1, $2)',
            [randomUUID(), seller.id],
          );
        else
          await control.query(
            'INSERT INTO "Friendship" (id, "userId", "friendId", status, "updatedAt") VALUES ($1, $2, $3, \'BLOCKED\', now())',
            [randomUUID(), seller.id, buyer.id],
          );
        const {
          rows: [{ pid }],
        } = await control.query("SELECT pg_backend_pid() AS pid");
        let settled = false;
        reservation = service.reserveListing(buyer.id, row.id).finally(() => {
          settled = true;
        });
        let waiting = false;
        const deadline = Date.now() + 2000;
        while (!settled && !waiting && Date.now() < deadline) {
          const result = await control.query(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
            [pid],
          );
          waiting = result.rows[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
        await control.query("COMMIT");
        expect((await reservation).success).toBe(false);
        expect(
          await prisma.marketplaceListing.findUnique({ where: { id: row.id } }),
        ).toMatchObject({ status: "ACTIVE", reservedById: null });
        expect(await prisma.conversation.count()).toBe(0);
        expect(await prisma.notification.count()).toBe(0);
      } finally {
        await control.query("ROLLBACK");
        await control.end();
        await reservation;
      }
    },
  );
  it.each(["ACTIVE", "RESERVED"] as const)(
    "rejects retirement while a listing is %s, then permits it after withdrawal",
    async (status) => {
      const row = await listing();
      if (status === "RESERVED")
        expect((await service.reserveListing(buyer.id, row.id)).success).toBe(
          true,
        );
      const data = {
        name: gear.name,
        categoryId: gear.categoryId,
        condition: "RETIRED",
      };
      expect((await updateGearItem(gear.id, seller.id, data)).success).toBe(
        false,
      );
      expect(
        (await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } }))
          .condition,
      ).toBe("GOOD");
      expect((await service.withdrawListing(seller.id, row.id)).success).toBe(
        true,
      );
      expect((await updateGearItem(gear.id, seller.id, data)).success).toBe(
        true,
      );
      expect((await service.createListing(seller.id, input())).success).toBe(
        false,
      );
    },
  );
  it("rechecks a concurrently published listing after waiting on the shared gear lock", async () => {
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let retirement: ReturnType<typeof updateGearItem> | undefined;
    try {
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`marketplace:gear:${gear.id}`],
      );
      await control.query(
        `INSERT INTO "MarketplaceListing" (id, "gearId", "sellerId", title, description, "priceCents", "pickupArea", condition, "categoryName", "updatedAt") VALUES ($1, $2, $3, 'Tent', 'Good tent', 100, 'Toronto', 'GOOD', 'Shelter', now())`,
        [randomUUID(), gear.id, seller.id],
      );
      const {
        rows: [{ pid }],
      } = await control.query("SELECT pg_backend_pid() AS pid");
      let settled = false;
      retirement = updateGearItem(gear.id, seller.id, {
        name: gear.name,
        categoryId: gear.categoryId,
        condition: "RETIRED",
      }).finally(() => {
        settled = true;
      });
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!settled && !waiting && Date.now() < deadline) {
        const result = await control.query(
          "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
          [pid],
        );
        waiting = result.rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query("COMMIT");
      expect((await retirement).success).toBe(false);
      expect(
        (await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } }))
          .condition,
      ).toBe("GOOD");
    } finally {
      await control.query("ROLLBACK");
      await control.end();
      await retirement;
    }
  });
  it("rejects deletion while live, retains withdrawn history when gear is deleted", async () => {
    const row = await listing();
    await expect(
      prisma.gearItem.delete({ where: { id: gear.id } }),
    ).rejects.toThrow();
    await service.withdrawListing(seller.id, row.id);
    await prisma.gearItem.delete({ where: { id: gear.id } });
    expect(
      await prisma.marketplaceListing.findUnique({ where: { id: row.id } }),
    ).toMatchObject({ gearId: null, title: "Trail Tent" });
  });
  it("prevents selling gear committed to an upcoming accepted trip", async () => {
    const trip = await prisma.trip.create({
      data: {
        name: "Upcoming",
        organizerId: seller.id,
        startDate: new Date(Date.now() + 86400000),
      },
    });
    await prisma.tripGear.create({
      data: { tripId: trip.id, gearId: gear.id },
    });
    expect((await service.createListing(seller.id, input())).success).toBe(
      false,
    );
    await prisma.tripGear.deleteMany();
    const row = await listing();
    await service.reserveListing(buyer.id, row.id);
    await prisma.tripGear.create({
      data: { tripId: trip.id, gearId: gear.id },
    });
    expect(
      (
        await service.markSold(
          seller.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).success,
    ).toBe(false);
  });
  async function upcomingTrip() {
    return prisma.trip.create({
      data: {
        name: "Crew hike",
        organizerId: seller.id,
        startDate: new Date(Date.now() + 86400000),
        participants: { create: { userId: seller.id, status: "ACCEPTED" } },
      },
    });
  }
  it("blocks every packing path for active and sold gear, permits withdrawn gear", async () => {
    const trip = await upcomingTrip();
    const row = await listing();
    for (const attempt of [
      () => addGearToTrip(trip.id, gear.id, seller.id),
      () => addMultipleGearToTrip(trip.id, [gear.id], seller.id),
      () =>
        addGearPlanToTrip(seller.id, {
          tripId: trip.id,
          gearItems: [{ gearId: gear.id }],
        }),
    ]) {
      expect((await attempt()).success).toBe(false);
    }
    await service.reserveListing(buyer.id, row.id);
    await service.markSold(
      seller.id,
      row.id,
      (await service.getSaleConfirmation(seller.id, row.id)).data,
    );
    expect((await addGearToTrip(trip.id, gear.id, seller.id)).success).toBe(
      false,
    );
    const nextGear = await prisma.gearItem.create({
      data: {
        userId: seller.id,
        categoryId: gear.categoryId,
        name: "Other tent",
      },
    });
    const next = await service.createListing(seller.id, {
      ...input(),
      gearId: nextGear.id,
    });
    await service.withdrawListing(seller.id, next.data!.id);
    expect((await addGearToTrip(trip.id, nextGear.id, seller.id)).success).toBe(
      true,
    );
  });
  it("serializes listing publication against assigning the same gear to a trip", async () => {
    const trip = await upcomingTrip();
    const results = await Promise.all([
      service.createListing(seller.id, input()),
      addGearToTrip(trip.id, gear.id, seller.id),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    const active = await prisma.marketplaceListing.count({
      where: { gearId: gear.id, status: "ACTIVE" },
    });
    const packed = await prisma.tripGear.count({ where: { gearId: gear.id } });
    expect(active + packed).toBe(1);
  });
  it("returns a friendly deletion error for live listings and permits withdrawn deletion", async () => {
    const row = await listing();
    const rejected = await deleteGearItem(gear.id, seller.id);
    expect(rejected.success).toBe(false);
    expect(rejected.error).toMatch(/withdraw/i);
    await service.withdrawListing(seller.id, row.id);
    expect((await deleteGearItem(gear.id, seller.id)).success).toBe(true);
  });
  it("blocks publishing and selling overdue physical loans until confirmed return", async () => {
    const trip = await prisma.trip.create({
      data: {
        organizerId: seller.id,
        name: "Past trip",
        startDate: new Date(0),
        endDate: new Date(86400000),
      },
    });
    const loan = await prisma.tripGear.create({
      data: {
        tripId: trip.id,
        gearId: gear.id,
        carriedById: buyer.id,
        ownerApproval: "ACCEPTED",
        carrierAcceptance: "ACCEPTED",
        handedOverAt: new Date(0),
      },
    });
    expect((await service.createListing(seller.id, input())).success).toBe(
      false,
    );
    await prisma.tripGear.update({
      where: { id: loan.id },
      data: { returnedAt: new Date() },
    });
    const row = await listing();
    expect((await service.reserveListing(buyer.id, row.id)).success).toBe(true);
    await prisma.tripGear.update({
      where: { id: loan.id },
      data: { returnedAt: null },
    });
    expect(
      (
        await service.markSold(
          seller.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).success,
    ).toBe(false);
    await prisma.tripGear.update({
      where: { id: loan.id },
      data: { returnedAt: new Date() },
    });
    expect(
      (
        await service.markSold(
          seller.id,
          row.id,
          (await service.getSaleConfirmation(seller.id, row.id)).data,
        )
      ).success,
    ).toBe(true);
  });
  it("defaults new listings to CAD and preserves legacy USD prices without displaying them", async () => {
    const cadInput = {
      gearId: gear.id,
      description: "Good tent",
      priceCents: 12500,
      pickupArea: "Toronto",
    };
    const created = await service.createListing(seller.id, cadInput);
    expect(created.data?.currency).toBe("CAD");
    await prisma.marketplaceListing.update({
      where: { id: created.data!.id },
      data: { currency: "USD" },
    });
    expect((await service.browseListings()).data).toEqual([]);
    expect((await service.getListing(created.data!.id)).data).toBeNull();
    expect(
      (await service.reserveListing(buyer.id, created.data!.id)).success,
    ).toBe(false);
    expect(
      (await service.openListingConversation(buyer.id, created.data!.id))
        .success,
    ).toBe(false);
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: created.data!.id },
      }),
    ).toMatchObject({ currency: "USD", priceCents: 12500 });
    expect(
      (await service.withdrawListing(seller.id, created.data!.id)).success,
    ).toBe(true);
  });
  it("filters currency and keyset pagination without duplicates", async () => {
    await listing();
    for (let n = 0; n < 2; n++) {
      const next = await prisma.gearItem.create({
        data: {
          userId: seller.id,
          categoryId: gear.categoryId,
          name: `Tent ${n}`,
        },
      });
      const created = await service.createListing(seller.id, {
        ...input(),
        gearId: next.id,
      });
      if (n === 0)
        await prisma.marketplaceListing.update({
          where: { id: created.data!.id },
          data: { currency: "USD" },
        });
    }
    const first = await service.browseListings({ limit: 1 });
    expect(first.nextCursor).toBeTruthy();
    const second = await service.browseListings({
      currency: "CAD",
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.data?.[0].id).not.toBe(first.data?.[0].id);
    expect(second.nextCursor).toBeNull();
  });
});

vi.mock("@/lib/supabase/api", () => ({
  getApiUser: vi.fn().mockResolvedValue(null),
}));
import { getApiUser } from "@/lib/supabase/api";
import * as listingRoute from "@/app/api/v1/marketplace/route";
import * as mineRoute from "@/app/api/v1/marketplace/mine/route";
import * as reservationsRoute from "@/app/api/v1/marketplace/reservations/route";
import * as reserveRoute from "@/app/api/v1/marketplace/[id]/reserve/route";
import * as cancelRoute from "@/app/api/v1/marketplace/[id]/cancel/route";
import * as withdrawRoute from "@/app/api/v1/marketplace/[id]/withdraw/route";
import * as soldRoute from "@/app/api/v1/marketplace/[id]/sold/route";
import * as conversationRoute from "@/app/api/v1/marketplace/[id]/conversation/route";

describe("marketplace API authorization", () => {
  it.each([
    listingRoute.POST,
    mineRoute.GET,
    reservationsRoute.GET,
    reserveRoute.POST,
    cancelRoute.POST,
    withdrawRoute.POST,
    soldRoute.POST,
    conversationRoute.POST,
  ])(
    "requires a session before accessing private data or mutating",
    async (handler) => {
      const response = await handler(
        new Request("http://localhost/api/v1/marketplace"),
        { params: Promise.resolve({ id: "missing" }) },
      );
      expect(response.status).toBe(401);
    },
  );
  it("validates native private page inputs without weakening authentication", async () => {
    vi.mocked(getApiUser).mockResolvedValue({ user: { id: randomUUID() }, accessToken: "token" } as Awaited<ReturnType<typeof getApiUser>>);
    try {
      for (const handler of [mineRoute.GET, reservationsRoute.GET]) {
        for (const query of ["limit=NaN", "limit=51", "cursor=bad", "other=1"])
          expect((await handler(new Request(`http://localhost/api/v1/marketplace/mine?${query}`))).status).toBe(400);
        const response = await handler(new Request("http://localhost/api/v1/marketplace/mine?limit=1"));
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ success: true, data: [], nextCursor: null });
      }
    } finally { vi.mocked(getApiUser).mockResolvedValue(null); }
  });
  it("rejects legacy and malformed sale API requests before mutation", async () => {
    vi.mocked(getApiUser).mockResolvedValue({
      user: { id: randomUUID() },
      accessToken: "token",
    } as Awaited<ReturnType<typeof getApiUser>>);
    for (const body of [
      undefined,
      {},
      { buyerId: "invalid", reservedUntil: "invalid", updatedAt: "invalid" },
    ]) {
      const response = await soldRoute.POST(
        new Request("http://localhost/api/v1/marketplace/id/sold", {
          method: "POST",
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        { params: Promise.resolve({ id: randomUUID() }) },
      );
      expect(response.status).toBe(400);
    }
    vi.mocked(getApiUser).mockResolvedValue(null);
  });
  it("allows unauthenticated public browsing and rejects malformed queries", async () => {
    expect(
      (
        await listingRoute.GET(
          new Request("http://localhost/api/v1/marketplace"),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await listingRoute.GET(
          new Request("http://localhost/api/v1/marketplace?limit=NaN"),
        )
      ).status,
    ).toBe(400);
  });
});
