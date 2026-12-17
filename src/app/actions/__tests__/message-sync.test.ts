import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { syncMessages } from "@/lib/services/message-sync";
import { getConversationPage, getMessages } from "@/lib/services/messages";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
describe("bounded message change sync", () => {
  let user: Awaited<ReturnType<typeof createTestUser>>;
  let chat: string;
  beforeEach(async () => {
    await cleanDatabase();
    user = await createTestUser();
    chat = (
      await prisma.conversation.create({
        data: { isGroup: true, participants: { create: { userId: user.id } } },
      })
    ).id;
  });
  afterAll(async () => {
    await cleanDatabase();
    await pool.end();
  });
  const add = (content: string, replyToId?: string) =>
    prisma.message.create({
      data: { conversationId: chat, senderId: user.id, content, replyToId },
    });

  it("snapshots newest 30, pages changes at 100 and preserves edits, reactions and deletion", async () => {
    const rows: Awaited<ReturnType<typeof add>>[] = [];
    for (let i = 0; i < 125; i++) rows.push(await add(`message ${i}`));
    const snapshot = await syncMessages(chat, user.id);
    expect(snapshot.success).toBe(true);
    if (!snapshot.success) throw new Error(snapshot.error);
    expect(snapshot.data).toHaveLength(30);
    expect(snapshot.nextCursor).toBe(`sequence:${rows[95].sequence}`);
    expect(snapshot.cursor).toBe("125");
    await prisma.message.update({
      where: { id: rows[0].id },
      data: { content: "ancient edit" },
    });
    await prisma.reaction.create({
      data: { messageId: rows[1].id, userId: user.id, emoji: "🌲" },
    });
    await prisma.message.delete({ where: { id: rows[2].id } });
    await add("reply", rows[0].id);
    const delta = await syncMessages(chat, user.id, snapshot.cursor);
    expect(delta.success).toBe(true);
    if (!delta.success) throw new Error(delta.error);
    expect(delta.data.find((row) => row.id === rows[0].id)?.content).toBe(
      "ancient edit",
    );
    expect(
      delta.data.find((row) => row.id === rows[1].id)?.reactions,
    ).toHaveLength(1);
    expect(delta.removedIds).toEqual([rows[2].id]);
    expect(delta.data.at(-1)?.replyTo?.content).toBe("ancient edit");
    const catchup = await syncMessages(chat, user.id, "0");
    expect(catchup.success).toBe(true);
    if (!catchup.success) throw new Error(catchup.error);
    expect(catchup.hasMore).toBe(true);
    expect(catchup.cursor).toBe("100");
    expect(catchup.data.length).toBeLessThanOrEqual(100);
    const rest = await syncMessages(chat, user.id, catchup.cursor);
    expect(rest.success && rest.hasMore).toBe(false);
    const idle = await syncMessages(chat, user.id, delta.cursor);
    expect(idle.success && idle.data).toEqual([]);
  });

  it("continues historical pagination after its anchor message is hard-deleted", async () => {
    const rows: Awaited<ReturnType<typeof add>>[] = [];
    for (let i = 0; i < 35; i++) rows.push(await add(`row ${i}`));
    const page = await getMessages(chat);
    expect(page.nextCursor).toBe(`sequence:${rows[5].sequence}`);
    await prisma.message.delete({ where: { id: rows[5].id } });
    const older = await getMessages(chat, page.nextCursor!);
    expect(older.success).toBe(true);
    expect(older.data.map((row) => row.id)).toEqual(
      rows.slice(0, 5).map((row) => row.id),
    );
  });

  it("retains exactly 2000 IDs and explicitly resets expired cursors", async () => {
    await prisma.message.createMany({
      data: Array.from({ length: 2005 }, (_, i) => ({
        conversationId: chat,
        senderId: user.id,
        content: `row ${i}`,
      })),
    });
    expect(
      await prisma.messageChange.count({ where: { conversationId: chat } }),
    ).toBe(2000);
    const state = await prisma.conversationMessageSync.findUniqueOrThrow({
      where: { conversationId: chat },
    });
    expect(state.retainedThrough).toBe(BigInt(5));
    const reset = await syncMessages(chat, user.id, "4");
    expect(reset.success && reset.reset).toBe(true);
    expect(reset.success && reset.data.length).toBe(30);
    expect(reset.success && reset.cursor).toBe("2005");
    const valid = await syncMessages(chat, user.id, "5");
    expect(valid.success && valid.reset).toBe(false);
  });

  it("rejects malformed/future cursors and rechecks departed/blocked access", async () => {
    for (const cursor of ["-1", "1.2", "9223372036854775808", "1"])
      expect(await syncMessages(chat, user.id, cursor)).toMatchObject({
        success: false,
        code: "BAD_REQUEST",
      });
    await prisma.conversationParticipant.deleteMany({
      where: { conversationId: chat },
    });
    expect(await syncMessages(chat, user.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    const other = await createTestUser();
    await prisma.conversation.update({
      where: { id: chat },
      data: {
        isGroup: false,
        participants: { create: [{ userId: user.id }, { userId: other.id }] },
      },
    });
    await prisma.friendship.create({
      data: { userId: other.id, friendId: user.id, status: "BLOCKED" },
    });
    expect(await syncMessages(chat, user.id)).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
  });

  it("serializes journal revisions through concurrent commits and resumes without lost writes", async () => {
    const a = await pool.connect(),
      b = await pool.connect();
    try {
      await a.query("BEGIN");
      await b.query("BEGIN");
      await a.query(
        'INSERT INTO "Message" (id, content, "senderId", "conversationId", "updatedAt") VALUES ($1,$2,$3,$4,NOW())',
        ["parallel-a", "first", user.id, chat],
      );
      // B waits on the conversation sync row until A commits.
      const second = b.query(
        'INSERT INTO "Message" (id, content, "senderId", "conversationId", "updatedAt") VALUES ($1,$2,$3,$4,NOW())',
        ["parallel-b", "second", user.id, chat],
      );
      const before = await syncMessages(chat, user.id);
      expect(before.success && before.cursor).toBe("0");
      expect(before.success && before.data).toEqual([]);
      await a.query("COMMIT");
      await second;
      const between = await syncMessages(chat, user.id, "0");
      expect(between.success && between.cursor).toBe("1");
      expect(between.success && between.data.map((row) => row.id)).toEqual([
        "parallel-a",
      ]);
      await b.query("COMMIT");
      const after = await syncMessages(chat, user.id, "1");
      expect(after.success && after.cursor).toBe("2");
      expect(after.success && after.data.map((row) => row.id)).toEqual([
        "parallel-b",
      ]);
    } finally {
      await a.query("ROLLBACK");
      await b.query("ROLLBACK");
      a.release();
      b.release();
    }
  });

  it("cascades account/conversation deletes without resurrecting journals", async () => {
    const message = await add("delete me");
    await prisma.reaction.create({
      data: { messageId: message.id, userId: user.id, emoji: "🌲" },
    });
    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.message.count()).toBe(0);
    await prisma.conversation.delete({ where: { id: chat } });
    expect(await prisma.messageChange.count()).toBe(0);
    expect(await prisma.conversationMessageSync.count()).toBe(0);
  });

  it("pages conversation summaries without transmitting group rosters", async () => {
    const other = await createTestUser();
    for (let i = 0; i < 34; i++)
      await prisma.conversation.create({
        data: {
          isGroup: true,
          participants: { create: [{ userId: user.id }, { userId: other.id }] },
        },
      });
    const first = await getConversationPage(user.id);
    expect(first.success && first.data.length).toBe(30);
    if (!first.success) throw new Error(first.error);
    expect(
      first.data.every(
        (row) =>
          row.participants.length === 1 &&
          row.participants[0].userId === user.id,
      ),
    ).toBe(true);
    const second = await getConversationPage(user.id, first.nextCursor!);
    expect(second.success && second.data.length).toBe(5);
    expect(second.success && second.nextCursor).toBeNull();
  });
});
