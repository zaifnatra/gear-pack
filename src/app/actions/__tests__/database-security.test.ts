import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";

const APPLICATION_TABLES = [
  "User",
  "Conversation",
  "ConversationParticipant",
  "Message",
  "Reaction",
  "Friendship",
  "Category",
  "GearItem",
  "Trip",
  "Participant",
  "TripGear",
  "Notification",
  "Waitlist",
  "Report",
  "MarketplaceListing",
];

describe("database defense in depth", () => {
  beforeEach(cleanDatabase);
  afterAll(cleanDatabase);

  it("enables RLS and removes PUBLIC privileges on every application table", async () => {
    const rows = await prisma.$queryRaw<
      { name: string; protected: boolean; publicGrants: bigint }[]
    >`
      SELECT c.relname AS name, c.relrowsecurity AS protected,
        (SELECT count(*) FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) WHERE grantee = 0) AS "publicGrants"
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
    `;
    for (const name of APPLICATION_TABLES) {
      expect(rows.find((row) => row.name === name)).toMatchObject({
        protected: true,
        publicGrants: BigInt(0),
      });
    }
  });

  it("rejects a negative gear weight even when service validation is bypassed", async () => {
    const user = await createTestUser();
    const category = await createTestCategory();
    await expect(
      prisma.gearItem.create({
        data: {
          userId: user.id,
          categoryId: category.id,
          name: "Invalid",
          weightGrams: -1,
        },
      }),
    ).rejects.toThrow();
  });

  it.each([
    { distance: -1 },
    { distance: Infinity },
    { distance: NaN },
    { elevationGain: -1 },
    { latitude: 91 },
    { longitude: -181 },
    { endDate: new Date("2026-01-01") },
  ])(
    "rejects invalid trip data at the database boundary: %j",
    async (invalid) => {
      const user = await createTestUser();
      await expect(
        prisma.trip.create({
          data: {
            name: "Invalid trip",
            organizerId: user.id,
            startDate: new Date("2026-01-02"),
            ...invalid,
          },
        }),
      ).rejects.toThrow();
    },
  );

  it("rejects nonpositive quantities and duplicate gear in a trip", async () => {
    const user = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: {
        userId: user.id,
        categoryId: category.id,
        name: "Tent",
        weightGrams: 0,
      },
    });
    const trip = await prisma.trip.create({
      data: {
        name: "Valid trip",
        organizerId: user.id,
        startDate: new Date("2026-01-01"),
      },
    });
    const data = { tripId: trip.id, gearId: gear.id };
    await expect(
      prisma.tripGear.create({ data: { ...data, quantity: 0 } }),
    ).rejects.toThrow();
    await expect(
      prisma.tripGear.create({ data: { ...data, quantity: -1 } }),
    ).rejects.toThrow();
    await prisma.tripGear.create({ data });
    await expect(prisma.tripGear.create({ data })).rejects.toThrow();
  });
});
