import { beforeEach, describe, expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  users: vi.fn(),
  trips: vi.fn(),
  gear: vi.fn(),
  count: vi.fn(),
  friendships: vi.fn(),
  deletion: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    accountDeletionJob: { findUnique: queries.deletion },
    user: { findMany: queries.users },
    trip: { findMany: queries.trips, count: queries.count },
    gearItem: { findMany: queries.gear },
    friendship: { findMany: queries.friendships },
  },
}));
import { searchGlobal } from "@/lib/services/search";
import { canViewTrip } from "@/lib/services/tripAccess";

beforeEach(() => {
  vi.clearAllMocks();
  queries.deletion.mockResolvedValue(null);
  queries.users.mockResolvedValue([]);
  queries.trips.mockResolvedValue([]);
  queries.gear.mockResolvedValue([]);
  queries.count.mockResolvedValue(1);
});

describe("search and trip access query budgets", () => {
  it("starts all three bounded searches without expanding friendships", async () => {
    let finishUsers!: (users: never[]) => void;
    queries.users.mockReturnValue(
      new Promise((resolve) => {
        finishUsers = resolve;
      }),
    );
    const pending = searchGlobal("Trail", "viewer");
    await Promise.resolve();
    expect(queries.users).toHaveBeenCalledTimes(1);
    expect(queries.trips).toHaveBeenCalledTimes(1);
    expect(queries.gear).toHaveBeenCalledTimes(1);
    expect(queries.friendships).not.toHaveBeenCalled();
    for (const query of [queries.users, queries.trips, queries.gear]) {
      expect(query.mock.calls[0][0]).toMatchObject({ take: 5 });
      expect(query.mock.calls[0][0].orderBy).toHaveLength(2);
    }
    finishUsers([]);
    expect(await pending).toEqual({ success: true, results: [] });
  });

  it("checks trip visibility in one query", async () => {
    expect(await canViewTrip("trip", "viewer")).toBe(true);
    expect(queries.count).toHaveBeenCalledTimes(1);
    expect(queries.friendships).not.toHaveBeenCalled();
    queries.count.mockResolvedValue(0);
    expect(await canViewTrip("private-trip", "viewer")).toBe(false);
  });

  it("does not query for short or blank searches", async () => {
    for (const input of [" ", " a "])
      expect(await searchGlobal(input, "viewer")).toEqual({
        success: true,
        results: [],
      });
    for (const query of Object.values(queries))
      expect(query).not.toHaveBeenCalled();
  });
});
