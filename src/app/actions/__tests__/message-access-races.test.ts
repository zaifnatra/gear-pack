import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { Client } from "pg";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import * as chat from "@/lib/services/messages";
import { blockUser } from "@/lib/services/moderation";
const gate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: gate }));
let owner: Awaited<ReturnType<typeof createTestUser>>,
  friend: typeof owner,
  id: string;
beforeEach(async () => {
  await cleanDatabase();
  gate.mockReset();
  gate.mockResolvedValue({ allowed: true });
  owner = await createTestUser();
  friend = await createTestUser();
  await prisma.friendship.create({
    data: { userId: owner.id, friendId: friend.id, status: "ACCEPTED" },
  });
  id = (await chat.createConversation(owner.id, [friend.id])).data!.id;
});
afterEach(() => vi.restoreAllMocks());
afterAll(cleanDatabase);
async function queuedSend(conversationId: string, senderId: string, content: string, mutate: (blocker: Client) => Promise<void>, replyToId?: string) {
  const blocker = new Client({ connectionString: process.env.DATABASE_URL });
  await blocker.connect();
  let pending: ReturnType<typeof chat.sendMessage> | undefined;
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`messages:${conversationId}`]);
    pending = chat.sendMessage(conversationId, senderId, content, replyToId);
    const deadline = Date.now() + 3000;
    let waiting = false;
    while (Date.now() < deadline) {
      await blocker.query("SELECT pg_stat_clear_snapshot()");
      const result = await blocker.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event = 'advisory' AND query LIKE '%pg_advisory_xact_lock%' AND pid <> pg_backend_pid()) AS waiting");
      if (result.rows[0].waiting) { waiting = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true);
    await mutate(blocker);
    await blocker.query("COMMIT");
    return await pending;
  } finally {
    await blocker.query("ROLLBACK").catch(() => {});
    await blocker.end();
    if (pending) await pending;
  }
}
it("does not deliver a request whose direct peer blocks it after the preliminary access check", async () => {
  expect((await queuedSend(id, owner.id, "Queued private text", async () => {
    expect((await blockUser(friend.id, owner.id)).success).toBe(true);
  })).success).toBe(false);
  expect(await prisma.message.count()).toBe(0);
});
it("does not deliver after the sender leaves a trip while waiting to send", async () => {
  const trip = await prisma.trip.create({
    data: {
      organizerId: owner.id,
      name: "Camp",
      startDate: new Date(),
      participants: {
        create: [
          { userId: owner.id, status: "ACCEPTED", role: "ORGANIZER" },
          { userId: friend.id, status: "ACCEPTED" },
        ],
      },
    },
  });
  const conversation = await chat.getOrCreateTripConversation(
    trip.id,
    owner.id,
  );
  expect((await queuedSend(conversation.conversationId!, friend.id, "After departure", async () => {
    await prisma.participant.delete({ where: { userId_tripId: { userId: friend.id, tripId: trip.id } } });
  })).success).toBe(false);
  expect(await prisma.message.count()).toBe(0);
});
it("does not create a group after a friendship changes between precheck and transaction", async () => {
  const other = await createTestUser();
  await prisma.friendship.create({
    data: { userId: owner.id, friendId: other.id, status: "ACCEPTED" },
  });
  const original = prisma.$transaction.bind(prisma) as (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) => Promise<unknown>;
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) => {
    await blockUser(friend.id, owner.id);
    return original(callback);
  }) as never);
  expect(
    (await chat.createConversation(owner.id, [friend.id, other.id], "Crew"))
      .success,
  ).toBe(false);
  expect(await prisma.conversation.count()).toBe(1);
});
it("preserves the tombstone when a delete occurs after the editor loaded the message", async () => {
  const message = (
    await chat.sendMessage(id, owner.id, "Original private text")
  ).data!;
  const read = prisma.message.findUnique.bind(prisma.message);
  vi.spyOn(prisma.message, "findUnique").mockImplementationOnce((async (
    args,
  ) => {
    const snapshot = await read(args);
    expect((await chat.deleteMessage(message.id, owner.id)).success).toBe(true);
    return snapshot;
  }) as typeof prisma.message.findUnique);
  expect(
    (await chat.editMessage(message.id, owner.id, "Resurrected private text"))
      .success,
  ).toBe(false);
  expect(
    await prisma.message.findUnique({ where: { id: message.id } }),
  ).toMatchObject({
    content: "This message was deleted",
    deletedAt: expect.any(Date),
  });
});
it("recovers a delivered reply after its parent is deleted without another delivery or rate charge", async () => {
  const parent = (await chat.sendMessage(id, friend.id, "Meet here")).data!;
  const sent = await chat.sendMessage(id, owner.id, "On my way", parent.id, "reply-delivery");
  expect(sent.success).toBe(true);
  await chat.deleteMessage(parent.id, friend.id);
  gate.mockClear();
  gate.mockResolvedValue({ allowed: false });
  expect(await chat.sendMessage(id, owner.id, "On my way", parent.id, "reply-delivery")).toMatchObject({ success: true, data: { id: sent.data!.id } });
  expect(gate).not.toHaveBeenCalled();
  expect(await prisma.message.count()).toBe(2);
  expect(await chat.sendMessage(id, owner.id, "Changed reply", parent.id, "reply-delivery")).toMatchObject({ success: false, code: "CONFLICT" });
  gate.mockResolvedValue({ allowed: true });
  expect((await chat.sendMessage(id, owner.id, "New reply", parent.id, "new-delivery")).success).toBe(false);
  expect(await prisma.message.count()).toBe(2);
});
it("does not recover a delivered reply after access is revoked even if its parent is deleted", async () => {
  const parent = (await chat.sendMessage(id, friend.id, "Meet here")).data!;
  await chat.sendMessage(id, owner.id, "On my way", parent.id, "reply-delivery");
  await chat.deleteMessage(parent.id, friend.id);
  await blockUser(friend.id, owner.id);
  expect((await chat.sendMessage(id, owner.id, "On my way", parent.id, "reply-delivery")).success).toBe(false);
});
it("rejects a reply deleted after its initial validation", async () => {
  const parent = (await chat.sendMessage(id, friend.id, "Meet here")).data!;
  expect((await queuedSend(id, owner.id, "On my way", async blocker => {
    await blocker.query('UPDATE "Message" SET content = $1, "deletedAt" = now() WHERE id = $2', ["This message was deleted", parent.id]);
  }, parent.id)).success).toBe(false);
  expect(await prisma.message.count()).toBe(1);
});
it("does not add messages or conversations to accounts pending deletion", async () => {
  expect((await queuedSend(id, owner.id, "After deletion intent", async () => {
    await prisma.accountDeletionJob.create({ data: { userId: friend.id } });
  })).success).toBe(false);
  expect((await chat.createConversation(owner.id, [friend.id])).success).toBe(
    false,
  );
  expect(await chat.isConversationParticipant(id, friend.id)).toBe(false);
  expect(await prisma.message.count()).toBe(0);
});
it.each(["block", "delete", "account"])(
  "does not commit a reaction after %s changes before its transaction",
  async (operation) => {
    const message = (await chat.sendMessage(id, friend.id, "React here")).data!;
    const original = prisma.$transaction.bind(prisma) as (
      callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => Promise<unknown>;
    vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
      callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => {
      if (operation === "block") await blockUser(friend.id, owner.id);
      else if (operation === "delete")
        await chat.deleteMessage(message.id, friend.id);
      else
        await prisma.accountDeletionJob.create({ data: { userId: owner.id } });
      return original(callback);
    }) as never);
    expect(
      (await chat.reactToMessage(message.id, owner.id, "🌲")).success,
    ).toBe(false);
    expect(await prisma.reaction.count()).toBe(0);
  },
);
it("serializes concurrent reaction toggles so both valid clicks succeed", async () => {
  const message = (await chat.sendMessage(id, friend.id, "Toggle here")).data!;
  const results = await Promise.all([
    chat.reactToMessage(message.id, owner.id, "🌲"),
    chat.reactToMessage(message.id, owner.id, "🌲"),
  ]);
  expect(results.map((result) => result.success)).toEqual([true, true]);
  expect(await prisma.reaction.count()).toBe(0);
});
it("does not return history after access is revoked before its snapshot starts", async () => {
  await chat.sendMessage(id, friend.id, "Private history");
  const original = prisma.$transaction.bind(prisma) as (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    options?: { isolationLevel: string },
  ) => Promise<unknown>;
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    options?: { isolationLevel: string },
  ) => {
    await blockUser(friend.id, owner.id);
    return original(callback, options);
  }) as never);
  expect(await chat.getAuthorizedMessages(id, owner.id)).toMatchObject({
    success: false,
    data: [],
    code: "FORBIDDEN",
  });
});
it("history cannot include messages committed after its authorization snapshot", async () => {
  await chat.sendMessage(id, friend.id, "Before snapshot");
  const original = prisma.$transaction.bind(prisma) as (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    options?: { isolationLevel: string },
  ) => Promise<unknown>;
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    options?: { isolationLevel: string },
  ) =>
    original(async (tx) => {
      const message = new Proxy(tx.message, {
        get(target, property) {
          if (property !== "findMany") return Reflect.get(target, property);
          return async (args: Prisma.MessageFindManyArgs) => {
            await prisma.message.create({
              data: {
                conversationId: id,
                senderId: friend.id,
                content: "After snapshot",
              },
            });
            return target.findMany(args);
          };
        },
      });
      return callback(
        new Proxy(tx, {
          get(target, property) {
            return property === "message"
              ? message
              : Reflect.get(target, property);
          },
        }),
      );
    }, options)) as never);
  const result = await chat.getAuthorizedMessages(id, owner.id);
  expect(result.success).toBe(true);
  expect(result.data.map((message) => message.content)).toEqual([
    "Before snapshot",
  ]);
});
it("does not commit a reaction after leaving the trip before its transaction", async () => {
  const trip = await prisma.trip.create({
    data: {
      organizerId: owner.id,
      name: "Camp",
      startDate: new Date(),
      participants: {
        create: [
          { userId: owner.id, status: "ACCEPTED", role: "ORGANIZER" },
          { userId: friend.id, status: "ACCEPTED" },
        ],
      },
    },
  });
  const conversation = await chat.getOrCreateTripConversation(
    trip.id,
    owner.id,
  );
  const message = (
    await chat.sendMessage(conversation.conversationId!, owner.id, "Campfire")
  ).data!;
  const original = prisma.$transaction.bind(prisma) as (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) => Promise<unknown>;
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) => {
    await prisma.participant.delete({
      where: { userId_tripId: { userId: friend.id, tripId: trip.id } },
    });
    return original(callback);
  }) as never);
  expect((await chat.reactToMessage(message.id, friend.id, "🌲")).success).toBe(
    false,
  );
  expect(await prisma.reaction.count()).toBe(0);
});

it.each([false, true])('uses the accepted roster after a queued opener resumes (existing chat: %s)', async existing => {
  const trip = await prisma.trip.create({ data: {
    organizerId: owner.id, name: 'Camp', startDate: new Date(),
    participants: { create: [{ userId: owner.id, status: 'ACCEPTED', role: 'ORGANIZER' }, { userId: friend.id, status: 'INVITED' }] },
  } })
  if (existing) expect((await chat.getOrCreateTripConversation(trip.id, owner.id)).success).toBe(true)
  const original = prisma.$transaction.bind(prisma) as (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown>
  vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    const { respondToTripInvite } = await import('@/lib/services/trips')
    expect((await respondToTripInvite(trip.id, friend.id, 'ACCEPTED')).success).toBe(true)
    return original(callback)
  }) as never)
  const result = await chat.getOrCreateTripConversation(trip.id, owner.id)
  expect(result.success).toBe(true)
  expect((await prisma.conversationParticipant.findMany({ where: { conversationId: result.conversationId }, select: { userId: true } })).map(person => person.userId).sort()).toEqual([owner.id, friend.id].sort())
  expect((await chat.getConversation(friend.id, result.conversationId!)).success).toBe(true)
})
it('does not restore a departed caller captured before a queued chat transaction', async () => {
  const trip = await prisma.trip.create({ data: {
    organizerId: owner.id, name: 'Camp', startDate: new Date(),
    participants: { create: [{ userId: owner.id, status: 'ACCEPTED', role: 'ORGANIZER' }, { userId: friend.id, status: 'ACCEPTED' }] },
  } })
  const original = prisma.$transaction.bind(prisma) as (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown>
  vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    await prisma.participant.delete({ where: { userId_tripId: { userId: friend.id, tripId: trip.id } } })
    return original(callback)
  }) as never)
  expect(await chat.getOrCreateTripConversation(trip.id, friend.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.conversation.count({ where: { tripId: trip.id } })).toBe(0)
})
it.each(['caller', 'organizer', 'member'] as const)('rechecks %s deletion intent before syncing the trip chat roster', async deleting => {
  const other = await createTestUser()
  const trip = await prisma.trip.create({ data: {
    organizerId: owner.id, name: 'Camp', startDate: new Date(),
    participants: { create: [{ userId: owner.id, status: 'ACCEPTED', role: 'ORGANIZER' }, { userId: friend.id, status: 'ACCEPTED' }, { userId: other.id, status: 'ACCEPTED' }] },
  } })
  const original = prisma.$transaction.bind(prisma) as (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown>
  vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    await prisma.accountDeletionJob.create({ data: { userId: deleting === 'caller' ? friend.id : deleting === 'organizer' ? owner.id : other.id, status: 'FAILED' } })
    return original(callback)
  }) as never)
  const result = await chat.getOrCreateTripConversation(trip.id, friend.id)
  if (deleting !== 'member') {
    expect(result).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await prisma.conversation.count({ where: { tripId: trip.id } })).toBe(0)
  } else {
    expect(result.success).toBe(true)
    expect((await prisma.conversationParticipant.findMany({ where: { conversationId: result.conversationId }, select: { userId: true } })).map(person => person.userId).sort()).toEqual([owner.id, friend.id].sort())
  }
})

it.each(["read", "archive", "retry"] as const)("rechecks %s access after a block before its transaction", async operation => {
  const sent = (await chat.sendMessage(id, owner.id, "Private retry", undefined, "retry-key")).data!;
  const unread = operation === "read" ? (await chat.sendMessage(id, friend.id, "Unread marker")).data! : sent;
  const marker = await prisma.conversationParticipant.findUniqueOrThrow({ where: { userId_conversationId: { userId: owner.id, conversationId: id } } });
  const original = prisma.$transaction.bind(prisma);
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    await blockUser(friend.id, owner.id);
    return original(callback);
  }) as never);
  const result = operation === "read" ? await chat.markAsRead(id, owner.id, unread.id)
    : operation === "archive" ? await chat.archiveConversation(id, owner.id)
    : await chat.sendMessage(id, owner.id, "Private retry", undefined, "retry-key");
  expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(result).not.toHaveProperty("data");
  expect(await prisma.conversationParticipant.findUniqueOrThrow({ where: { id: marker.id } })).toMatchObject({ lastReadSequence: marker.lastReadSequence, isArchived: false });
});
it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)("denies read and archive mutations for %s lifecycle callers", async status => {
  const sent = (await chat.sendMessage(id, friend.id, "Unread")).data!;
  await prisma.accountDeletionJob.create({ data: { userId: owner.id, status } });
  expect(await chat.markAsRead(id, owner.id, sent.id)).toMatchObject({ code: "FORBIDDEN" });
  expect(await chat.archiveConversation(id, owner.id)).toMatchObject({ code: "FORBIDDEN" });
  expect(await prisma.conversationParticipant.findUniqueOrThrow({ where: { userId_conversationId: { userId: owner.id, conversationId: id } } })).toMatchObject({ lastReadSequence: 0, isArchived: false });
});
it("returns idempotent retries without charging the send limit or duplicating delivery", async () => {
  const sent = await chat.sendMessage(id, owner.id, "Retry me", undefined, "same-id");
  gate.mockClear();
  gate.mockResolvedValue({ allowed: false });
  expect(await chat.sendMessage(id, owner.id, "Retry me", undefined, "same-id")).toMatchObject({ success: true, data: { id: sent.data!.id } });
  expect(gate).not.toHaveBeenCalled();
  expect(await chat.sendMessage(id, owner.id, "Changed payload", undefined, "same-id")).toMatchObject({ success: false, error: "Message identifier already used.", code: "CONFLICT" });
  expect(await prisma.message.count()).toBe(1);
});
it.each(["archive-first", "send-first"])("orders archive and reopening by the messages lock: %s", async order => {
  let locked!: () => void, release!: () => void;
  const acquired = new Promise<void>(resolve => { locked = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const original = prisma.$transaction.bind(prisma);
  vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => original(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`messages:${id}`}, 0))::text AS locked`;
    locked();
    await held;
    return callback(tx);
  })) as never);
  const first = order === "archive-first" ? chat.archiveConversation(id, owner.id) : chat.sendMessage(id, friend.id, "Reopen");
  await acquired;
  const second = order === "archive-first" ? chat.sendMessage(id, friend.id, "Reopen") : chat.archiveConversation(id, owner.id);
  release();
  expect((await first).success).toBe(true);
  expect((await second).success).toBe(true);
  expect(await prisma.conversationParticipant.findUniqueOrThrow({ where: { userId_conversationId: { userId: owner.id, conversationId: id } } })).toMatchObject({ isArchived: order === "send-first" });
});
