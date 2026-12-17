import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import {
  addGearToTrip,
  addMultipleGearToTrip,
  addGearPlanToTrip,
} from "@/lib/services/tripGear";

describe("trip proposal access after waiting for locks", () => {
  let actor: Awaited<ReturnType<typeof createTestUser>>,
    owner: typeof actor,
    carrier: typeof actor;
  let tripId: string, gearId: string;
  beforeEach(async () => {
    await cleanDatabase();
    actor = await createTestUser();
    owner = await createTestUser();
    carrier = await createTestUser();
    const category = await createTestCategory();
    gearId = (
      await prisma.gearItem.create({
        data: { userId: owner.id, categoryId: category.id, name: "Tent" },
      })
    ).id;
    tripId = (
      await prisma.trip.create({
        data: {
          organizerId: actor.id,
          name: "Crew",
          startDate: new Date(),
          participants: {
            create: [actor, owner, carrier].map((user) => ({
              userId: user.id,
              status: "ACCEPTED",
            })),
          },
        },
      })
    ).id;
    await prisma.friendship.create({
      data: { userId: actor.id, friendId: owner.id, status: "ACCEPTED" },
    });
  });
  afterAll(cleanDatabase);
  const propose = (path: string) =>
    path === "single"
      ? addGearToTrip(tripId, gearId, actor.id, true)
      : path === "multiple"
        ? addMultipleGearToTrip(tripId, [gearId], actor.id, true)
        : addGearPlanToTrip(actor.id, {
            tripId,
            gearItems: [{ gearId, isShared: true, carriedById: carrier.id }],
          });

  it("retains third-party carrier proposals with pending commitments", async () => {
    expect((await propose("plan")).success).toBe(true);
    expect(await prisma.tripGear.findFirst()).toMatchObject({
      gearId,
      carriedById: carrier.id,
      ownerApproval: "PENDING",
      carrierAcceptance: "PENDING",
    });
  });
  it.each(["actor-carrier", "owner-carrier"])(
    "rejects a blocked %s pair without changing gear ownership",
    async (pair) => {
      await prisma.friendship.create({
        data: {
          userId: pair === "actor-carrier" ? actor.id : owner.id,
          friendId: carrier.id,
          status: "BLOCKED",
        },
      });
      expect((await propose("plan")).success).toBe(false);
      expect(await prisma.tripGear.count()).toBe(0);
      expect(
        (await prisma.gearItem.findUniqueOrThrow({ where: { id: gearId } }))
          .userId,
      ).toBe(owner.id);
    },
  );
  it.each(["single", "multiple", "plan"])(
    "rejects a block committed while %s waits on the selected gear",
    async (path) => {
      const control = new Client({
        connectionString: process.env.DATABASE_URL,
      });
      await control.connect();
      let pending: ReturnType<typeof propose> | undefined;
      try {
        await control.query("BEGIN");
        await control.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`marketplace:gear:${gearId}`],
        );
        const {
          rows: [{ pid }],
        } = await control.query("SELECT pg_backend_pid() AS pid");
        let settled = false;
        pending = propose(path).finally(() => {
          settled = true;
        });
        let waiting = false;
        const deadline = Date.now() + 2000;
        while (!settled && !waiting && Date.now() < deadline) {
          waiting = (
            await control.query(
              "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
              [pid],
            )
          ).rows[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
        await control.query(
          `INSERT INTO "Friendship" (id, "userId", "friendId", status, "updatedAt") VALUES ($1,$2,$3,'BLOCKED',now())`,
          [randomUUID(), owner.id, actor.id],
        );
        await control.query("COMMIT");
        expect((await pending).success).toBe(false);
        expect(await prisma.tripGear.count()).toBe(0);
        expect(await prisma.notification.count()).toBe(0);
      } finally {
        await control.query("ROLLBACK");
        await control.end();
        await pending;
      }
    },
  );
  it("rejects an account deletion committed while a new carrier assignment waits", async () => {
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let pending: ReturnType<typeof propose> | undefined;
    try {
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`account-delete:${carrier.id}`],
      );
      await control.query(
        'INSERT INTO "AccountDeletionJob" (id,"userId") VALUES ($1,$2)',
        [randomUUID(), carrier.id],
      );
      const {
        rows: [{ pid }],
      } = await control.query("SELECT pg_backend_pid() AS pid");
      let settled = false;
      pending = propose("plan").finally(() => {
        settled = true;
      });
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!settled && !waiting && Date.now() < deadline) {
        waiting = (
          await control.query(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'gearpack' AND $1 = ANY(pg_blocking_pids(pid))) AS waiting",
            [pid],
          )
        ).rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query("COMMIT");
      expect((await pending).success).toBe(false);
      expect(await prisma.tripGear.count()).toBe(0);
    } finally {
      await control.query("ROLLBACK");
      await control.end();
      await pending;
    }
  });
});
