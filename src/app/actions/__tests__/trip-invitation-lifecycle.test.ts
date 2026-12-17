import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { getTrips, getTripInvites, inviteUserToTrip, respondToTripInvite } from "@/lib/services/trips";

describe("trip invitation account lifecycle", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>, member: typeof owner, invitee: typeof owner;
  let tripId: string;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser(); member = await createTestUser(); invitee = await createTestUser();
    tripId = (await prisma.trip.create({ data: { name: "Crew trip", organizerId: owner.id, startDate: new Date(), participants: { create: [owner.id, member.id].map((userId) => ({ userId, status: "ACCEPTED" })) } } })).id;
    await prisma.friendship.createMany({ data: [owner.id, member.id].map((userId) => ({ userId, friendId: invitee.id, status: "ACCEPTED" })) });
  });
  afterAll(cleanDatabase);
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)("denies new invitation and acceptance for %s intent but permits decline", async (status) => {
    await prisma.accountDeletionJob.create({ data: { userId: invitee.id, status } });
    expect(await inviteUserToTrip(tripId, invitee.id, owner.id)).toMatchObject({ success: false, code: "CONFLICT" });
    await prisma.participant.create({ data: { tripId, userId: invitee.id, status: "INVITED" } });
    expect(await respondToTripInvite(tripId, invitee.id, "ACCEPTED")).toMatchObject({ success: false, code: "CONFLICT" });
    expect((await respondToTripInvite(tripId, invitee.id, "DECLINED")).success).toBe(true);
    expect(await prisma.notification.count()).toBe(0);
  });
  it.each(["INVITED", "ACCEPTED"] as const)("acknowledges %s delivery without duplicate notices", async status => {
    expect(await inviteUserToTrip(tripId, invitee.id, owner.id)).toMatchObject({ success: true });
    await prisma.participant.update({ where: { userId_tripId: { userId: invitee.id, tripId } }, data: { status } });
    const participant = await prisma.participant.findUniqueOrThrow({ where: { userId_tripId: { userId: invitee.id, tripId } } });
    const notices = await prisma.notification.count();
    expect(await inviteUserToTrip(tripId, invitee.id, owner.id)).toMatchObject({ success: true });
    expect(await prisma.participant.findUniqueOrThrow({ where: { userId_tripId: { userId: invitee.id, tripId } } })).toEqual(participant);
    expect(await prisma.notification.count()).toBe(notices);
  });
  it.each(["block", "deleting", "friendship", "performer", "declined"] as const)("rechecks %s before acknowledging an existing invitation", async change => {
    await inviteUserToTrip(tripId, invitee.id, owner.id);
    if (change === "block") await prisma.friendship.updateMany({ where: { userId: owner.id, friendId: invitee.id }, data: { status: "BLOCKED" } });
    else if (change === "deleting") await prisma.accountDeletionJob.create({ data: { userId: invitee.id } });
    else if (change === "friendship") await prisma.friendship.deleteMany({ where: { userId: owner.id, friendId: invitee.id } });
    else await prisma.participant.update({ where: { userId_tripId: { userId: change === "performer" ? owner.id : invitee.id, tripId } }, data: { status: "DECLINED" } });
    const notices = await prisma.notification.count();
    expect((await inviteUserToTrip(tripId, invitee.id, owner.id)).success).toBe(false);
    expect(await prisma.notification.count()).toBe(notices);
  });
  it("omits deleting organizer trips and invitations and filters deleting crew identities", async () => {
    await inviteUserToTrip(tripId, invitee.id, owner.id);
    await prisma.accountDeletionJob.create({ data: { userId: member.id, status: "FAILED" } });
    expect((await getTrips(owner.id)).data?.[0].participants.map((person) => person.userId)).toEqual([owner.id]);
    expect(await getTrips(member.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
    await prisma.accountDeletionJob.create({ data: { userId: owner.id, status: "FAILED" } });
    expect((await getTripInvites(invitee.id)).data).toEqual([]);
    await prisma.accountDeletionJob.create({ data: { userId: invitee.id, status: "FAILED" } });
    expect(await getTripInvites(invitee.id)).toMatchObject({ success: false, code: "FORBIDDEN" });
  });
  it.each(["invite", "accept"] as const)("waits for account deletion before queued %s", async (operation) => {
    if (operation === "accept") await inviteUserToTrip(tripId, invitee.id, owner.id);
    const beforeNotifications = await prisma.notification.count();
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let mutation: ReturnType<typeof inviteUserToTrip> | ReturnType<typeof respondToTripInvite> | undefined;
    try {
      await control.query("BEGIN");
      await control.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`account-delete:${invitee.id}`]);
      await control.query('INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)', [randomUUID(), invitee.id]);
      const { rows: [{ pid }] } = await control.query("SELECT pg_backend_pid() AS pid");
      let settled = false;
      mutation = (operation === "invite" ? inviteUserToTrip(tripId, invitee.id, member.id) : respondToTripInvite(tripId, invitee.id, "ACCEPTED")).finally(() => { settled = true; });
      let waiting = false; const deadline = Date.now() + 2000;
      while (!settled && !waiting && Date.now() < deadline) {
        await control.query("SELECT pg_stat_clear_snapshot()");
        const result = await control.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting", [pid]);
        waiting = result.rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query("COMMIT");
      expect(await mutation).toMatchObject({ success: false, code: "CONFLICT" });
      const participant = await prisma.participant.findUnique({ where: { userId_tripId: { userId: invitee.id, tripId } } });
      expect(participant?.status ?? null).toBe(operation === "accept" ? "INVITED" : null);
      expect(await prisma.notification.count()).toBe(beforeNotifications);
    } finally { await control.query("ROLLBACK"); await control.end(); await mutation; }
  });
});
