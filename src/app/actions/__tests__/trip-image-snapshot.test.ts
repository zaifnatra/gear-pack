import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";
import { updateTripImage } from "@/lib/services/trips";

let owner: Awaited<ReturnType<typeof createTestUser>>, other: typeof owner, tripId: string;
const original = "https://example.com/original.jpg", newer = "https://example.com/newer.jpg", late = "https://example.com/late.jpg";
beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://gear-test.supabase.co");
  await cleanDatabase();
  owner = await createTestUser(); other = await createTestUser();
  tripId = (await prisma.trip.create({ data: { organizerId: owner.id, name: "Camp", startDate: new Date(), imageUrl: original } })).id;
});
afterAll(async () => { await cleanDatabase(); vi.unstubAllEnvs(); });

it("rejects an old cover replacement after a newer save and accepts its identical retry", async () => {
  expect(await updateTripImage(tripId, newer, owner.id, original)).toMatchObject({ success: true });
  expect(await updateTripImage(tripId, late, owner.id, original)).toMatchObject({ success: false, code: "CONFLICT" });
  expect(await updateTripImage(tripId, newer, owner.id, original)).toMatchObject({ success: true });
  expect(await prisma.trip.findUnique({ where: { id: tripId } })).toMatchObject({ imageUrl: newer });
});
it("compares a null cover snapshot and keeps omission compatible with legacy clients", async () => {
  await prisma.trip.update({ where: { id: tripId }, data: { imageUrl: null } });
  expect(await updateTripImage(tripId, newer, owner.id, null)).toMatchObject({ success: true });
  expect(await updateTripImage(tripId, late, owner.id, null)).toMatchObject({ success: false, code: "CONFLICT" });
  expect(await updateTripImage(tripId, late, owner.id)).toMatchObject({ success: true });
});
it("validates snapshots and new URLs before attempting replacement", async () => {
  expect(await updateTripImage(tripId, newer, owner.id, "invalid")).toMatchObject({ success: false, code: "BAD_REQUEST" });
  expect(await updateTripImage(tripId, "javascript:alert(1)", owner.id, original)).toMatchObject({ success: false, code: "BAD_REQUEST" });
  expect(await updateTripImage(tripId, newer, owner.id, "https://example.com/" + "x".repeat(2048))).toMatchObject({ success: false, code: "BAD_REQUEST" });
  expect(await prisma.trip.findUnique({ where: { id: tripId } })).toMatchObject({ imageUrl: original });
});
it("checks fresh account and organizer access before returning success or conflict", async () => {
  expect(await updateTripImage(tripId, original, other.id, null)).toMatchObject({ success: false, code: "FORBIDDEN" });
  await prisma.accountDeletionJob.create({ data: { userId: owner.id } });
  expect(await updateTripImage(tripId, original, owner.id, original)).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(await updateTripImage(tripId, newer, owner.id, null)).toMatchObject({ success: false, code: "FORBIDDEN" });
});
