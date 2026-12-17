import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  jobs: new Map<
    string,
    { id: string; userId: string; status: string; lastError: string | null }
  >(),
  deleteAuth: vi.fn(),
  deleteUser: vi.fn(),
  expired: vi.fn(),
  leases: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => {
  const jobs = {
    findMany: async () =>
      [...mocks.jobs.values()]
        .filter((job) => job.status === "PENDING")
        .slice(0, 1)
        .map((job) => ({ id: job.id })),
    findFirst: async ({ where }: { where: { id: string } }) =>
      mocks.jobs.get(where.id)?.status === "RUNNING" ? { id: where.id } : null,
    findUnique: async ({ where }: { where: { id: string } }) =>
      mocks.jobs.get(where.id),
    updateMany: async ({
      where,
      data,
    }: {
      where: { id: string };
      data: { status?: string; lastError?: string | null };
    }) => {
      Object.assign(mocks.jobs.get(where.id)!, data);
      return { count: 1 };
    },
    count: async () =>
      [...mocks.jobs.values()].filter((job) => job.status !== "COMPLETE")
        .length,
  };
  const tx = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [],
    accountDeletionJob: jobs,
    marketplaceListing: {
      deleteMany: async () => ({ count: 0 }),
      updateMany: async () => ({ count: 0 }),
    },
    user: { deleteMany: mocks.deleteUser },
  };
  return {
    prisma: {
      ...tx,
      rateLimitBucket: { deleteMany: mocks.expired },
      assistantTurnLease: { deleteMany: mocks.leases },
      $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
        if (sql.join("").includes('UPDATE "AccountDeletionJob"')) {
          const job = mocks.jobs.get(String(values[2]))!;
          job.status = "RUNNING";
          return [{ id: job.id, userId: job.userId, attempts: 1 }];
        }
        return [];
      },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>, options?: unknown) => { mocks.transaction(options); return callback(tx) },
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { deleteUser: mocks.deleteAuth } },
  }),
}));
vi.mock("@/lib/services/gear-uploads", () => ({
  lockProjectImage: vi.fn(),
  projectImageUrl: vi.fn(),
}));
import { processAccountDeletion, runMaintenance } from "@/lib/services/accountDeletion";

describe("maintenance job budget", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it("does not start final database cleanup after the provider consumes the deadline", async () => {
    vi.useFakeTimers();
    const started = Date.parse("2026-12-17T12:00:00Z");
    vi.setSystemTime(started);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.jobs.clear();
    mocks.jobs.set("expired", { id: "expired", userId: "expired", status: "PENDING", lastError: null });
    mocks.transaction.mockClear();
    mocks.deleteUser.mockClear();
    mocks.deleteAuth.mockImplementationOnce(async () => {
      vi.spyOn(Date, "now").mockReturnValueOnce(started + 99).mockReturnValue(started + 100);
      return { error: null };
    });
    expect(await processAccountDeletion("expired", true, started + 100)).toMatchObject({ success: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    expect(mocks.jobs.get("expired")).toMatchObject({ status: "FAILED", lastError: "database" });
  });
  it("bounds final transaction wait and timeout by the remaining deadline", async () => {
    vi.useFakeTimers();
    const started = Date.parse("2026-12-17T12:00:00Z");
    vi.setSystemTime(started);
    mocks.jobs.clear();
    mocks.jobs.set("bounded", { id: "bounded", userId: "bounded", status: "PENDING", lastError: null });
    mocks.transaction.mockClear();
    mocks.deleteAuth.mockImplementationOnce(async () => { vi.setSystemTime(started + 50); return { error: null }; });
    mocks.deleteUser.mockResolvedValue({ count: 1 });
    expect(await processAccountDeletion("bounded", true, started + 100)).toMatchObject({ success: true });
    expect(mocks.transaction).toHaveBeenCalledWith({ maxWait: 50, timeout: 50 });
  });
  it("expires a stalled auth call before processing the next eligible job", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.jobs.clear();
    for (const id of ["first", "second"])
      mocks.jobs.set(id, {
        id,
        userId: id,
        status: "PENDING",
        lastError: null,
      });
    mocks.expired.mockResolvedValue({ count: 1 });
    mocks.leases.mockResolvedValue({ count: 1 });
    mocks.deleteUser.mockResolvedValue({ count: 1 });
    let reachedAuth!: () => void;
    const authReached = new Promise<void>((resolve) => {
      reachedAuth = resolve;
    });
    mocks.deleteAuth.mockImplementation(async (id: string) => {
      if (id === "first") {
        reachedAuth();
        return new Promise(() => {});
      }
      return { error: null };
    });
    const work = runMaintenance(2000, 100);
    await authReached;
    expect(mocks.expired).toHaveBeenCalledOnce();
    expect(mocks.leases).toHaveBeenCalledOnce();
    expect(mocks.deleteAuth.mock.calls.map((call) => call[0])).toEqual([
      "first",
    ]);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(99);
    expect(mocks.deleteAuth.mock.calls.map((call) => call[0])).toEqual([
      "first",
    ]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await work).toMatchObject({
      attempted: 2,
      completed: 1,
      remaining: 1,
      expiredBuckets: 1,
      expiredAssistantLeases: 1,
    });
    expect(mocks.jobs.get("first")).toMatchObject({
      status: "FAILED",
      lastError: "auth",
    });
    expect(mocks.deleteAuth.mock.calls.map((call) => call[0])).toEqual([
      "first",
      "second",
    ]);
    expect(mocks.deleteUser).toHaveBeenCalledWith({ where: { id: "second" } });
  });
});
