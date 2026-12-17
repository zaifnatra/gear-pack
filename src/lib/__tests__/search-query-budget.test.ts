import { beforeEach, describe, expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  raw: vi.fn(),
  actor: vi.fn(),
  transaction: vi.fn(),
  gear: vi.fn(),
  count: vi.fn(),
  friendships: vi.fn(),
  deletion: vi.fn(),
}));
vi.mock("@/lib/prisma", () => {
  const client = {
    accountDeletionJob: { findUnique: queries.deletion },
    user: { findUnique: queries.actor },
    trip: { count: queries.count },
    gearItem: { findMany: queries.gear },
    friendship: { findMany: queries.friendships },
    $queryRaw: queries.raw,
  };
  queries.transaction.mockImplementation((callback) => callback(client));
  return { prisma: { ...client, $transaction: queries.transaction } };
});
import { searchGlobal } from "@/lib/services/search";
import { canViewTrip } from "@/lib/services/tripAccess";

beforeEach(() => {
  vi.clearAllMocks();
  queries.deletion.mockResolvedValue(null);
  queries.actor.mockResolvedValue({ id: "viewer" });
  queries.raw.mockResolvedValue([]);
  queries.gear.mockResolvedValue([]);
  queries.count.mockResolvedValue(1);
});

describe("search and trip access query budgets", () => {
  it("starts all three bounded searches without expanding friendships", async () => {
    let finishUsers!: (users: never[]) => void;
    queries.raw.mockImplementationOnce(() => new Promise((resolve) => { finishUsers = resolve; }));
    const pending = searchGlobal("Trail", "viewer");
    await vi.waitFor(() => expect(queries.raw).toHaveBeenCalledTimes(2));
    expect(queries.gear).toHaveBeenCalledTimes(1);
    expect(queries.friendships).not.toHaveBeenCalled();
    expect(queries.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead" });
    for (const [sql] of queries.raw.mock.calls) {
      expect(sql.text).toMatch(/LIMIT 5/);
      expect(sql.text).toMatch(/NOT EXISTS[\s\S]*AccountDeletionJob/);
      expect(sql.text).toMatch(/ORDER BY/);
    }
    expect(queries.gear.mock.calls[0][0]).toMatchObject({ take: 5 });
    finishUsers([]);
    expect(await pending).toEqual({ success: true, results: [] });
  });

  it("does not start searches for a missing or deleting actor", async () => {
    queries.actor.mockResolvedValue(null);
    expect(await searchGlobal("Trail", "viewer")).toMatchObject({ success: false, code: "FORBIDDEN" });
    queries.actor.mockResolvedValue({ id: "viewer" });
    queries.deletion.mockResolvedValue({ id: "job" });
    expect(await searchGlobal("Trail", "viewer")).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(queries.raw).not.toHaveBeenCalled();
    expect(queries.gear).not.toHaveBeenCalled();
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
