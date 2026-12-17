import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import {
  sendFriendRequest,
  respondToFriendRequest,
  getPendingRequests,
  getSentRequests,
  cancelFriendRequest,
} from "@/lib/services/social";

describe("friend request account lifecycle", () => {
  let sender: Awaited<ReturnType<typeof createTestUser>>,
    receiver: typeof sender;
  beforeEach(async () => {
    await cleanDatabase();
    sender = await createTestUser();
    receiver = await createTestUser();
  });
  afterAll(cleanDatabase);
  it.each(["sender", "receiver"])(
    "denies creation and acceptance for a deleting %s",
    async (who) => {
      const request = await prisma.friendship.create({
        data: { userId: sender.id, friendId: receiver.id },
      });
      await prisma.accountDeletionJob.create({
        data: { userId: who === "sender" ? sender.id : receiver.id },
      });
      expect(
        await respondToFriendRequest(request.id, "ACCEPTED"),
      ).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(
        (
          await prisma.friendship.findUniqueOrThrow({
            where: { id: request.id },
          })
        ).status,
      ).toBe("PENDING");
      expect((await getPendingRequests(receiver.id)).data ?? []).toEqual([]);
      expect((await getSentRequests(sender.id)).data ?? []).toEqual([]);
      expect((await cancelFriendRequest(request.id, sender.id)).success).toBe(
        true,
      );
      expect(await sendFriendRequest(sender.id, receiver.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await prisma.notification.count()).toBe(0);
    },
  );
  it("preserves decline/removal safety after the other account starts deleting", async () => {
    const request = await prisma.friendship.create({
      data: { userId: sender.id, friendId: receiver.id },
    });
    await prisma.accountDeletionJob.create({ data: { userId: sender.id } });
    expect((await respondToFriendRequest(request.id, "DECLINED")).success).toBe(
      true,
    );
    expect(await prisma.friendship.count()).toBe(0);
  });
  it.each(["create", "accept"])(
    "waits for an account deletion before %s and rechecks it",
    async (operation) => {
      const request =
        operation === "accept"
          ? await prisma.friendship.create({
              data: { userId: sender.id, friendId: receiver.id },
            })
          : null;
      const control = new Client({
        connectionString: process.env.DATABASE_URL,
      });
      await control.connect();
      let pending:
        | ReturnType<typeof sendFriendRequest>
        | ReturnType<typeof respondToFriendRequest>
        | undefined;
      try {
        await control.query("BEGIN");
        await control.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [`account-delete:${receiver.id}`],
        );
        await control.query(
          'INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)',
          [randomUUID(), receiver.id],
        );
        const {
          rows: [{ pid }],
        } = await control.query("SELECT pg_backend_pid() AS pid");
        let settled = false;
        pending = (
          operation === "create"
            ? sendFriendRequest(sender.id, receiver.id)
            : respondToFriendRequest(request!.id, "ACCEPTED")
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
        await control.query("COMMIT");
        expect(await pending).toMatchObject({
          success: false,
          code: "FORBIDDEN",
        });
        expect(
          await prisma.friendship.count({ where: { status: "ACCEPTED" } }),
        ).toBe(0);
        expect(await prisma.notification.count()).toBe(0);
      } finally {
        await control.query("ROLLBACK");
        await control.end();
        await pending;
      }
    },
  );
});
