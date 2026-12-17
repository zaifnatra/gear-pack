import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";
import { getFriendClosetPage } from "@/lib/services/friendCloset";

describe("authorized bounded friend closet pages", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>, viewer: typeof owner;
  let categoryId: string;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    viewer = await createTestUser();
    categoryId = (await createTestCategory()).id;
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: viewer.id, status: "ACCEPTED" },
    });
  });
  afterAll(cleanDatabase);
  it("pages identical timestamps without duplicates and omits private notes for friends", async () => {
    await prisma.gearItem.createMany({
      data: Array.from({ length: 65 }, (_, index) => ({
        userId: owner.id,
        categoryId,
        name: `Tent ${index}`,
        notes: "Private note",
        createdAt: new Date("2026-01-01"),
      })),
    });
    const first = await getFriendClosetPage(owner.id, viewer.id);
    expect(first.data).toHaveLength(30);
    expect(first.nextCursor).toBeTruthy();
    expect(first.data!.every((row) => !("notes" in row))).toBe(true);
    const second = await getFriendClosetPage(
      owner.id,
      viewer.id,
      first.nextCursor!,
    );
    const third = await getFriendClosetPage(
      owner.id,
      viewer.id,
      second.nextCursor!,
    );
    expect(second.data).toHaveLength(30);
    expect(third.data).toHaveLength(5);
    expect(third.nextCursor).toBeNull();
    expect(
      new Set(
        [...first.data!, ...second.data!, ...third.data!].map((row) => row.id),
      ).size,
    ).toBe(65);
    expect((await getFriendClosetPage(owner.id, owner.id)).data![0].notes).toBe(
      "Private note",
    );
  });
  it("reauthorizes every page and gives a reverse block precedence over accepted friendship", async () => {
    await prisma.gearItem.createMany({
      data: Array.from({ length: 31 }, () => ({
        userId: owner.id,
        categoryId,
        name: "Tent",
      })),
    });
    const first = await getFriendClosetPage(owner.id, viewer.id);
    await prisma.friendship.create({
      data: { userId: viewer.id, friendId: owner.id, status: "BLOCKED" },
    });
    const denied = await getFriendClosetPage(
      owner.id,
      viewer.id,
      first.nextCursor!,
    );
    expect(denied).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(denied.data).toBeUndefined();
  });
  it.each(["owner", "viewer"])(
    "rejects a deleting %s account and malformed cursors",
    async (who) => {
      await prisma.accountDeletionJob.create({
        data: { userId: who === "owner" ? owner.id : viewer.id },
      });
      expect((await getFriendClosetPage(owner.id, viewer.id)).success).toBe(
        false,
      );
      expect(
        await getFriendClosetPage(owner.id, viewer.id, "invalid"),
      ).toMatchObject({ success: false, code: "BAD_REQUEST" });
    },
  );
  it("does not expose new gear committed after a block during a snapshot read", async () => {
    const original = Client.prototype.query;
    let reached!: () => void, resume!: () => void;
    const paused = new Promise<void>((resolve) => {
        reached = resolve;
      }),
      released = new Promise<void>((resolve) => {
        resume = resolve;
      });
    let intercepted = false;
    const spy = vi
      .spyOn(Client.prototype, "query")
      .mockImplementation(function (this: Client, ...args: unknown[]) {
        const sql =
          typeof args[0] === "string"
            ? args[0]
            : (args[0] as { text?: string }).text;
        const result = Reflect.apply(original, this, args);
        if (
          !intercepted &&
          sql?.startsWith("SELECT") &&
          sql.includes('"Friendship"')
        ) {
          intercepted = true;
          return Promise.resolve(result).then(async (value) => {
            reached();
            await released;
            return value;
          });
        }
        return result;
      } as typeof original);
    let pending: ReturnType<typeof getFriendClosetPage> | undefined;
    try {
      pending = getFriendClosetPage(owner.id, viewer.id);
      await paused;
      await prisma.friendship.create({
        data: { userId: viewer.id, friendId: owner.id, status: "BLOCKED" },
      });
      await prisma.gearItem.create({
        data: { userId: owner.id, categoryId, name: "Private new gear" },
      });
      resume();
      expect((await pending).data).toEqual([]);
      expect((await getFriendClosetPage(owner.id, viewer.id)).success).toBe(
        false,
      );
    } finally {
      resume();
      await pending;
      spy.mockRestore();
    }
  });
});

it('filters before pagination and binds metadata and cursors to the closet query', async () => {
  await cleanDatabase(); const owner = await createTestUser(), viewer = await createTestUser(), other = await createTestUser();
  const a = await createTestCategory('Shelter'), b = await createTestCategory('Cooking');
  await prisma.friendship.create({ data: { userId: owner.id, friendId: viewer.id, status: 'ACCEPTED' } });
  await prisma.gearItem.createMany({ data: Array.from({ length: 65 }, (_,i) => ({ userId: owner.id, categoryId: i < 40 ? a.id : b.id, name: i === 64 ? 'Rare stove' : 'Trail kit', brand: 'Trail', notes: 'private', createdAt: new Date('2026-01-01') })) });
  const rare = await getFriendClosetPage(owner.id, viewer.id, undefined, { query: ' rare ' });
  expect(rare).toMatchObject({ success: true, total: 1, categoryCounts: [{ id: b.id, name: 'Cooking', count: 1 }] });
  expect(rare.data?.[0].name).toBe('Rare stove'); expect(rare.data?.[0]).not.toHaveProperty('notes');
  expect(await getFriendClosetPage(owner.id, viewer.id, undefined, { query: 'Cooking' })).toMatchObject({ success: true, total: 25 });
  const first = await getFriendClosetPage(owner.id, viewer.id, undefined, { query: 'Trail', category: a.id });
  expect(first).toMatchObject({ success: true, total: 40 }); expect(first.data).toHaveLength(30);
  expect('categoryCounts' in first && first.categoryCounts?.reduce((sum,item) => sum+item.count,0)).toBe(65);
  const next = await getFriendClosetPage(owner.id, viewer.id, first.nextCursor!, { query: 'Trail', category: a.id }); expect(next.data).toHaveLength(10);
  for (const [target,actor,options] of [[owner.id,viewer.id,{ query: 'Other', category: a.id }],[owner.id,viewer.id,{ query: 'Trail', category: b.id }],[other.id,viewer.id,{ query:'Trail',category:a.id }],[owner.id,owner.id,{ query:'Trail',category:a.id }]] as const)
    expect(await getFriendClosetPage(target,actor,first.nextCursor!,options)).toMatchObject({ success:false,code:'BAD_REQUEST' });
  const legacy = Buffer.from(JSON.stringify({ id:first.data![29].id,createdAt:first.data![29].createdAt.toISOString() })).toString('base64url');
  expect((await getFriendClosetPage(owner.id,viewer.id,legacy)).success).toBe(true);
  expect(await getFriendClosetPage(owner.id,viewer.id,legacy,{query:'Trail'})).toMatchObject({success:false,code:'BAD_REQUEST'});
  await prisma.friendship.create({data:{userId:viewer.id,friendId:owner.id,status:'BLOCKED'}});
  const denied=await getFriendClosetPage(owner.id,viewer.id,undefined,{query:'Trail'}); expect(denied).toMatchObject({success:false,code:'FORBIDDEN'}); expect(denied).not.toHaveProperty('total'); expect(denied).not.toHaveProperty('categoryCounts');
  await cleanDatabase();
});
