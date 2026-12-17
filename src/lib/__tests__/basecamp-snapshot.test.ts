import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  caller: vi.fn(),
  deletion: vi.fn(),
  ids: vi.fn(),
  count: vi.fn(),
  trips: vi.fn(),
  friends: vi.fn(),
  participants: vi.fn(),
  gear: vi.fn(),
  blocks: vi.fn(),
  inactive: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { getBasecamp } from "@/lib/services/basecamp";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.caller.mockResolvedValue({ id: "viewer" });
  mocks.deletion.mockResolvedValue(null);
  mocks.ids.mockResolvedValue([]);
  mocks.count.mockResolvedValue(2);
  for (const mock of [mocks.trips, mocks.friends, mocks.participants, mocks.gear, mocks.blocks, mocks.inactive])
    mock.mockResolvedValue([]);
  mocks.transaction.mockImplementation(async (read) => read({
    $queryRaw: mocks.ids,
    user: { findUnique: mocks.caller, findMany: mocks.friends },
    accountDeletionJob: { findUnique: mocks.deletion, findMany: mocks.inactive },
    gearItem: { count: mocks.count },
    trip: { findMany: mocks.trips },
    participant: { findMany: mocks.participants },
    tripGear: { findMany: mocks.gear },
    friendship: { findMany: mocks.blocks },
  }));
});

it("requires a caller before opening a transaction", async () => {
  await expect(getBasecamp("")).rejects.toThrow("Sign in");
  expect(mocks.transaction).not.toHaveBeenCalled();
});
it.each(["missing", "deleting"])("denies a %s caller before personal data queries", async (reason) => {
  if (reason === "missing") mocks.caller.mockResolvedValue(null);
  else mocks.deletion.mockResolvedValue({ id: "job" });
  await expect(getBasecamp("viewer")).rejects.toThrow("This account is unavailable.");
  expect(mocks.ids).not.toHaveBeenCalled();
  expect(mocks.count).not.toHaveBeenCalled();
});
it("reads authorization and bounded projections through the same snapshot", async () => {
  mocks.ids.mockResolvedValueOnce([{ id: "trip" }]).mockResolvedValueOnce([{ id: "friend" }]);
  mocks.trips.mockResolvedValue([{ id: "trip" }]);
  mocks.friends.mockResolvedValue([{ id: "friend" }]);
  const result = await getBasecamp("viewer", new Date("2027-01-10"));
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead" });
  expect(mocks.trips.mock.calls[0][0].where).toEqual({ id: { in: ["trip"] } });
  expect(mocks.friends.mock.calls[0][0].where).toEqual({ id: { in: ["friend"] } });
  expect(mocks.inactive.mock.calls[0][0].where).toEqual({ userId: { in: ["viewer", "friend"] } });
  expect(result).toMatchObject({ gearCount: 2, upcomingTrips: [{ id: "trip" }], friends: [{ id: "friend" }], actions: [], hasMoreActions: false });
});
