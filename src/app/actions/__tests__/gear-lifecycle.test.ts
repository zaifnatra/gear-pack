import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  createGearItem,
  deleteGearItem,
  getGearItems,
  updateGearItem,
} from "@/lib/services/gear";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";

describe("gear owner deletion lifecycle", () => {
  let user: Awaited<ReturnType<typeof createTestUser>>;
  let category: Awaited<ReturnType<typeof createTestCategory>>;
  let gearId: string;
  beforeEach(async () => {
    await cleanDatabase();
    user = await createTestUser();
    category = await createTestCategory();
    gearId = (
      await prisma.gearItem.create({
        data: {
          userId: user.id,
          categoryId: category.id,
          name: "Original tent",
        },
      })
    ).id;
  });
  afterAll(cleanDatabase);
  const input = () => ({
    name: "New tent",
    categoryId: category.id,
    imageUrl: "https://example.com/new-photo.jpg",
  });

  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "rejects new references and closet reads with %s deletion intent",
    async (status) => {
      await prisma.accountDeletionJob.create({
        data: { userId: user.id, status },
      });
      expect(await createGearItem(user.id, input())).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await updateGearItem(gearId, user.id, input())).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await getGearItems(user.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(
        await prisma.gearItem.findMany({ where: { userId: user.id } }),
      ).toMatchObject([{ name: "Original tent", imageUrl: null }]);
    },
  );

  it("rejects writes to missing users without reporting a database outage", async () => {
    await prisma.user.delete({ where: { id: user.id } });
    expect(await createGearItem(user.id, input())).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(await updateGearItem(gearId, user.id, input())).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
  });

  it("allows safe removal while failed deletion awaits retry", async () => {
    await prisma.accountDeletionJob.create({
      data: { userId: user.id, status: "FAILED" },
    });
    expect(await deleteGearItem(gearId, user.id)).toMatchObject({
      success: true,
    });
    expect(
      await prisma.gearItem.findUnique({ where: { id: gearId } }),
    ).toBeNull();
    expect(
      await prisma.accountDeletionJob.findUnique({
        where: { userId: user.id },
      }),
    ).not.toBeNull();
  });

  it.each(["create", "update"] as const)(
    "waits for deletion intent before %s and rereads it after the lock",
    async (operation) => {
      const control = new Client({
        connectionString: process.env.DATABASE_URL,
      });
      await control.connect();
      let pending: ReturnType<typeof createGearItem> | ReturnType<typeof updateGearItem> | undefined;
      try {
        await control.query("BEGIN");
        await control.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [`account-delete:${user.id}`],
        );
        await control.query(
          'INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)',
          [randomUUID(), user.id],
        );
        const {
          rows: [{ pid }],
        } = await control.query("SELECT pg_backend_pid() AS pid");
        let settled = false;
        pending = (
          operation === "create"
            ? createGearItem(user.id, input())
            : updateGearItem(gearId, user.id, input())
        ).finally(() => {
          settled = true;
        });
        let waiting = false;
        const deadline = Date.now() + 2000;
        while (!settled && !waiting && Date.now() < deadline) {
          waiting = (
            await control.query(
              "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='gearpack' AND $1=ANY(pg_blocking_pids(pid))) AS waiting",
              [pid],
            )
          ).rows[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
        if (operation === "update") {
          // A blocked owner check must not already hold a gear lock that deletion needs.
          expect(
            (
              await control.query(
                "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired",
                [`marketplace:gear:${gearId}`],
              )
            ).rows[0].acquired,
          ).toBe(true);
        }
        await control.query("COMMIT");
        expect(await pending).toMatchObject({
          success: false,
          code: "FORBIDDEN",
        });
        expect(
          await prisma.gearItem.findMany({ where: { userId: user.id } }),
        ).toMatchObject([{ name: "Original tent" }]);
      } finally {
        await control.query("ROLLBACK");
        if (pending) await pending;
        await control.end();
      }
    },
  );
});
