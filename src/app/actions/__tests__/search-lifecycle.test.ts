import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { searchGlobal } from "@/lib/services/search";
import { searchUsers } from "@/lib/services/social";
import { canViewTrip } from "@/lib/services/tripAccess";
import { Prisma, type Trip } from "@prisma/client";

describe("search lifecycle and bounded eligibility", () => {
  let actor: Awaited<ReturnType<typeof createTestUser>>;
  beforeEach(async () => { await cleanDatabase(); actor = await createTestUser(); });
  afterAll(cleanDatabase);

  it("fills both user search windows after excluding every deletion job state", async () => {
    for (let i = 0; i < 12; i++) {
      const user = await createTestUser({ username: `trail-a${String(i).padStart(2, "0")}` });
      await prisma.accountDeletionJob.create({ data: { userId: user.id, status: (["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)[i % 4] } });
    }
    const active: Awaited<ReturnType<typeof createTestUser>>[] = [];
    for (let i = 0; i < 11; i++) active.push(await createTestUser({ username: `trail-z${i}` }));
    const social = await searchUsers("TRAIL", actor.id);
    expect(social.success).toBe(true);
    expect(social.data).toHaveLength(10);
    expect(social.data?.every(user => active.some(candidate => candidate.id === user.id))).toBe(true);
    const global = await searchGlobal("trail", actor.id);
    expect(global.success).toBe(true);
    expect(global.results).toHaveLength(5);
    expect(global.results?.every(user => active.some(candidate => candidate.id === user.id))).toBe(true);
  });

  it("fills the trip window after excluding deleting organizers and inaccessible trips", async () => {
    const deleting = await createTestUser(), owner = await createTestUser();
    await prisma.accountDeletionJob.create({ data: { userId: deleting.id } });
    for (let i = 0; i < 6; i++) {
      for (const [organizerId, visibility, prefix] of [[deleting.id, "PUBLIC", "a"], [owner.id, "PRIVATE", "b"], [owner.id, "PUBLIC", "z"]] as const)
        await prisma.trip.create({ data: { name: `Trail ${prefix}${i}`, organizerId, visibility, startDate: new Date() } });
    }
    const result = await searchGlobal("Trail", actor.id);
    expect(result.success).toBe(true);
    expect(result.results).toHaveLength(5);
    expect(result.results?.every(trip => trip.title.startsWith("Trail z"))).toBe(true);
  });

  it("preserves social relationship exclusions and global block exclusions in both directions", async () => {
    const expectedGlobal = [];
    for (const status of ["PENDING", "ACCEPTED", "BLOCKED"] as const) {
      for (const reverse of [false, true]) {
        const user = await createTestUser({ username: `trail-${status}-${reverse}` });
        await prisma.friendship.create({ data: { userId: reverse ? user.id : actor.id, friendId: reverse ? actor.id : user.id, status } });
        if (status !== "BLOCKED") expectedGlobal.push(user.id);
      }
    }
    const stranger = await createTestUser({ username: "trail-stranger" });
    expect((await searchUsers("trail", actor.id)).data?.map(user => user.id)).toEqual([stranger.id]);
    expect((await searchGlobal("trail", actor.id)).results?.map(user => user.id).sort()).toEqual([...expectedGlobal, stranger.id].sort());
  });

  it("matches trip visibility for owner, participant, friend, stranger and blocked actors", async () => {
    const owner = await createTestUser(), friend = await createTestUser(), blocked = await createTestUser();
    await prisma.friendship.createMany({ data: [
      { userId: owner.id, friendId: friend.id, status: "ACCEPTED" },
      { userId: blocked.id, friendId: owner.id, status: "BLOCKED" },
    ] });
    const trips: Trip[] = [];
    for (const visibility of ["PRIVATE", "FRIENDS_ONLY", "PUBLIC"] as const)
      trips.push(await prisma.trip.create({ data: { name: `Trail ${visibility}`, organizerId: owner.id, visibility, startDate: new Date() } }));
    for (const viewer of [actor, owner, friend, blocked]) {
      const expected = [];
      for (const trip of trips) if (await canViewTrip(trip.id, viewer.id)) expected.push(trip.id);
      expect((await searchGlobal("Trail", viewer.id)).results?.filter(item => item.type === "trip").map(item => item.id).sort()).toEqual(expected.sort());
    }
    for (const status of ["INVITED", "ACCEPTED", "DECLINED"] as const) {
      await prisma.participant.upsert({ where: { userId_tripId: { userId: blocked.id, tripId: trips[0].id } }, create: { userId: blocked.id, tripId: trips[0].id, status }, update: { status } });
      expect((await searchGlobal("Trail", blocked.id)).results?.some(item => item.id === trips[0].id)).toBe(status !== "DECLINED");
    }
  });

  it("treats percent, underscore and backslash literally", async () => {
    const literal = await createTestUser({ username: "trail_%\\name" });
    await createTestUser({ username: "trail-ordinary" });
    for (const query of ["_%", "%\\", "TRAIL_%"]) {
      expect((await searchUsers(query, actor.id)).data?.map(user => user.id)).toEqual([literal.id]);
      expect((await searchGlobal(query, actor.id)).results?.map(user => user.id)).toEqual([literal.id]);
    }
  });

  it("denies missing and deleting callers in all job states", async () => {
    for (const status of ["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const) {
      await prisma.accountDeletionJob.upsert({ where: { userId: actor.id }, create: { userId: actor.id, status }, update: { status } });
      expect(await searchUsers("trail", actor.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(await searchGlobal("trail", actor.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
    }
    await prisma.accountDeletionJob.deleteMany();
    await prisma.user.delete({ where: { id: actor.id } });
    expect(await searchUsers("trail", actor.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(await searchGlobal("trail", actor.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  });

  it.each(["global", "social"] as const)("keeps %s caller validation and candidates in one snapshot during deletion", async (scope) => {
    const candidate = await createTestUser({ username: "trail-candidate" });
    const transaction = prisma.$transaction.bind(prisma);
    const spy = vi.spyOn(prisma, "$transaction").mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options: object) => {
      return transaction(async tx => {
        let checked = false;
        const wrapped = new Proxy(tx, { get(target, key) {
          if (key !== "accountDeletionJob") return Reflect.get(target, key);
          return { ...target.accountDeletionJob, findUnique: async (args: Parameters<typeof tx.accountDeletionJob.findUnique>[0]) => {
            const result = await target.accountDeletionJob.findUnique(args);
            if (!checked) { checked = true; await prisma.accountDeletionJob.create({ data: { userId: actor.id } }); }
            return result;
          } };
        } });
        return callback(wrapped);
      }, options);
    }) as typeof prisma.$transaction);
    try {
      const ids = scope === "global"
        ? (await searchGlobal("trail", actor.id)).results?.map(item => item.id)
        : (await searchUsers("trail", actor.id)).data?.map(item => item.id);
      expect(ids).toEqual([candidate.id]);
    } finally { spy.mockRestore(); }
    expect(await searchGlobal("trail", actor.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  });
});
