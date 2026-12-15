import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { addGearToTrip, createTrip } from "@/lib/ai/tools";

vi.mock("@/lib/ai/open-meteo", () => ({
  fetchWeatherForecast: vi.fn().mockResolvedValue({ summary: {} }),
}));

describe("PackBot mutation access", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>;
  let friend: typeof owner;
  let outsider: typeof owner;
  let tripId: string;
  let gearId: string;
  let foreignGearId: string;
  const tripInput = {
    name: "Crew weekend",
    location: "Ontario",
    startDate: "2027-01-01",
    endDate: "2027-01-02",
    type: "OVERNIGHT" as const,
    difficulty: "MODERATE" as const,
    distance: 0,
    elevationGain: 0,
    description: "",
  };
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    friend = await createTestUser();
    outsider = await createTestUser();
    const category = await createTestCategory();
    const trip = await createTrip(owner.id, tripInput);
    expect(trip.success).toBe(true);
    tripId = (trip as { tripId: string }).tripId;
    gearId = (
      await prisma.gearItem.create({
        data: { name: "Tent", userId: owner.id, categoryId: category.id },
      })
    ).id;
    foreignGearId = (
      await prisma.gearItem.create({
        data: {
          name: "Other tent",
          userId: friend.id,
          categoryId: category.id,
        },
      })
    ).id;
  });
  afterAll(cleanDatabase);

  it("rejects an outsider even when they name a real trip and gear", async () => {
    expect(
      (await addGearToTrip(outsider.id, { tripId, gearItems: [{ gearId }] }))
        .success,
    ).toBe(false);
    expect(await prisma.tripGear.count()).toBe(0);
  });
  it("rejects invited participants", async () => {
    await prisma.participant.create({
      data: { tripId, userId: friend.id, status: "INVITED" },
    });
    expect(
      (
        await addGearToTrip(friend.id, {
          tripId,
          gearItems: [{ gearId: foreignGearId }],
        })
      ).success,
    ).toBe(false);
  });
  it("rejects a mixed-ownership plan without adding the valid item", async () => {
    expect(
      (
        await addGearToTrip(owner.id, {
          tripId,
          gearItems: [{ gearId }, { gearId: foreignGearId }],
        })
      ).success,
    ).toBe(false);
    expect(await prisma.tripGear.count()).toBe(0);
  });
  it("rejects a carrier outside the accepted crew", async () => {
    expect(
      (
        await addGearToTrip(owner.id, {
          tripId,
          gearItems: [{ gearId, carriedById: outsider.id }],
        })
      ).success,
    ).toBe(false);
    expect(await prisma.tripGear.count()).toBe(0);
  });
  it("preserves valid quantity, sharing, and accepted carrier assignment", async () => {
    await prisma.participant.create({
      data: { tripId, userId: friend.id, status: "ACCEPTED" },
    });
    expect(
      (
        await addGearToTrip(owner.id, {
          tripId,
          gearItems: [
            { gearId, quantity: 2, isShared: true, carriedById: friend.id },
          ],
        })
      ).success,
    ).toBe(true);
    expect(await prisma.tripGear.findFirst()).toMatchObject({
      quantity: 2,
      isShared: true,
      carriedById: friend.id,
    });
  });
  it("makes repeated and simultaneous plans idempotent", async () => {
    const plan = { tripId, gearItems: [{ gearId }] };
    const results = await Promise.all([
      addGearToTrip(owner.id, plan),
      addGearToTrip(owner.id, plan),
    ]);
    expect(results.every((result) => result.success)).toBe(true);
    expect(await prisma.tripGear.count()).toBe(1);
    expect(await addGearToTrip(owner.id, plan)).toMatchObject({
      success: true,
      count: 0,
    });
  });
  it("rejects invalid quantities and duplicate input IDs", async () => {
    for (const quantity of [0, -1, 1.5, 101])
      expect(
        (
          await addGearToTrip(owner.id, {
            tripId,
            gearItems: [{ gearId, quantity }],
          })
        ).success,
      ).toBe(false);
    expect(
      (
        await addGearToTrip(owner.id, {
          tripId,
          gearItems: [{ gearId }, { gearId }],
        })
      ).success,
    ).toBe(false);
  });
  it("validates AI-created trip dates and links through the shared service", async () => {
    for (const patch of [
      { startDate: "bad" },
      { endDate: "2026-01-01" },
      { externalUrl: "javascript:alert(1)" },
      { latitude: 91 },
    ])
      expect(
        (await createTrip(owner.id, { ...tripInput, ...patch })).success,
      ).toBe(false);
    expect(await prisma.trip.count()).toBe(1);
  });
  it("retains zero coordinates on a valid AI-created trip", async () => {
    const result = await createTrip(owner.id, {
      ...tripInput,
      latitude: 0,
      longitude: 0,
    });
    expect(result.success).toBe(true);
    expect(
      await prisma.trip.findUnique({
        where: { id: (result as { tripId: string }).tripId },
      }),
    ).toMatchObject({ latitude: 0, longitude: 0, distance: 0 });
  });
});
