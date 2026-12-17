import {
  beforeEach,
  afterEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Prisma } from "@prisma/client";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { prisma } from "@/lib/prisma";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  getUser: vi.fn(),
  deleteAuth: vi.fn(),
  removeFiles: vi.fn(),
  storageObjects: [] as { owner_id: string; bucket_id: string; name: string }[],
  configured: true,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: mocks.signIn,
      signUp: mocks.signUp,
      resetPasswordForEmail: mocks.reset,
      getUser: mocks.getUser,
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () =>
    mocks.configured
      ? {
          auth: { admin: { deleteUser: mocks.deleteAuth } },
          storage: {
            from: (bucket: string) => ({
              remove: (names: string[]) => mocks.removeFiles(bucket, names),
            }),
          },
        }
      : null,
}));
import { signIn, signUp, resetPassword } from "@/app/actions/auth";
import { deleteAccount, syncAuthUser } from "@/lib/services/users";
import {
  processAccountDeletion,
  runMaintenance,
} from "@/lib/services/accountDeletion";
import { createListing, reserveListing } from "@/lib/services/marketplace";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};
describe("auth workflows with provider responses isolated", () => {
  beforeEach(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://gear-test.supabase.co");
    await cleanDatabase();
    vi.clearAllMocks();
    mocks.configured = true;
    mocks.storageObjects = [];
    mocks.signIn.mockResolvedValue({ error: null });
    mocks.reset.mockResolvedValue({ error: null });
    mocks.deleteAuth.mockResolvedValue({ error: null });
    mocks.removeFiles.mockImplementation(
      async (bucket: string, names: string[]) => {
        mocks.storageObjects = mocks.storageObjects.filter(
          (object) =>
            object.bucket_id !== bucket || !names.includes(object.name),
        );
        return { error: null };
      },
    );
    const originalRaw = prisma.$queryRaw;
    // Only provider-owned Storage metadata is mocked; application lifecycle
    // operations and their constraints still run against real PostgreSQL.
    vi.spyOn(prisma, "$queryRaw").mockImplementation((function (
      this: typeof prisma,
      query: TemplateStringsArray | Prisma.Sql,
      ...values: unknown[]
    ) {
      if (
        Array.isArray(query) &&
        query.join("").includes("FROM storage.objects")
      ) {
        expect(query.join("")).toContain("WHERE owner_id = ");
        expect(query.join("")).toContain(
          "bucket_id IN ('gear', 'avatars', 'trips')",
        );
        return Promise.resolve(
          mocks.storageObjects
            .filter(
              (object) =>
                object.owner_id === values[0] &&
                ["gear", "avatars", "trips"].includes(object.bucket_id),
            )
            .slice(0, 100)
            .map(({ bucket_id, name }) => ({ bucket_id, name })),
        );
      }
      return originalRaw.call(this, query, ...values);
    }) as typeof prisma.$queryRaw);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(cleanDatabase);

  it("rejects incomplete sign-in and registration without calling providers", async () => {
    expect((await signIn(form({}))).success).toBe(false);
    expect(
      (
        await signUp(
          form({
            email: "invalid",
            username: "x",
            password: "short",
            fullName: "",
          }),
        )
      ).success,
    ).toBe(false);
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("resolves a username to its email and passes through a provider failure", async () => {
    const user = await createTestUser({ username: "explorer" });
    expect(
      (await signIn(form({ login: " explorer ", password: "password123" })))
        .success,
    ).toBe(true);
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: user.email,
      password: "password123",
    });
    mocks.signIn.mockResolvedValue({
      error: { message: "Invalid credentials" },
    });
    expect(
      (await signIn(form({ login: user.email, password: "wrong" }))).error,
    ).toBe("Invalid credentials");
  });
  it("creates a profile and reserves the username for email-confirmation signup", async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: { id: "new-signup" }, session: null },
      error: null,
    });
    const result = await signUp(
      form({
        email: "new@example.com",
        username: "newexplorer",
        fullName: "New Explorer",
        password: "password123",
      }),
    );
    expect(result.success).toBe(true);
    expect(result.checkEmail).toBe(true);
    expect(
      (await prisma.user.findUnique({ where: { id: "new-signup" } }))?.username,
    ).toBe("newexplorer");
  });
  it("rejects duplicate usernames and handles reset-link failures", async () => {
    await createTestUser({ username: "taken" });
    expect(
      (
        await signUp(
          form({
            email: "new@example.com",
            username: "taken",
            fullName: "New",
            password: "password123",
          }),
        )
      ).success,
    ).toBe(false);
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect((await resetPassword(form({ email: "bad" }))).success).toBe(false);
    mocks.reset.mockResolvedValue({
      error: { message: "Provider unavailable" },
    });
    expect(
      (await resetPassword(form({ email: "valid@example.com" }))).error,
    ).toBe("Provider unavailable");
  });
  it.each([
    "/dashboard/trips",
    "https://untrusted.example",
    "//untrusted.example",
  ])("keeps signup callbacks on the app for destination %s", async (next) => {
    mocks.signUp.mockResolvedValue({
      data: { user: { id: "callback-signup" }, session: null },
      error: null,
    });
    expect(
      (
        await signUp(
          form({
            email: "callback@example.com",
            username: "callbackuser",
            fullName: "Callback",
            password: "password123",
            next,
          }),
        )
      ).success,
    ).toBe(true);
    const callback = new URL(
      mocks.signUp.mock.calls[0][0].options.emailRedirectTo,
    );
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe(
      next === "/dashboard/trips" ? next : null,
    );
  });
  it("preserves application data when auth deletion is unavailable or fails", async () => {
    const user = await createTestUser();
    mocks.configured = false;
    expect((await deleteAccount(user.id)).success).toBe(false);
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
    mocks.configured = true;
    mocks.deleteAuth.mockResolvedValue({ error: { message: "Unavailable" } });
    expect((await deleteAccount(user.id)).success).toBe(false);
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
  });
  it("deletes application data after the provider confirms auth deletion", async () => {
    const user = await createTestUser();
    expect((await deleteAccount(user.id)).success).toBe(true);
    expect(mocks.deleteAuth).toHaveBeenCalledWith(user.id);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });
  it("removes only caller-owned image objects before deleting auth and application data", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    mocks.storageObjects = [
      { owner_id: user.id, bucket_id: "gear", name: "legacy-root-photo.png" },
      {
        owner_id: user.id,
        bucket_id: "avatars",
        name: `${user.id}/avatar.png`,
      },
      { owner_id: user.id, bucket_id: "trips", name: `${user.id}/trip.png` },
      { owner_id: other.id, bucket_id: "gear", name: `${other.id}/gear.png` },
      { owner_id: other.id, bucket_id: "site-assets", name: "landing.png" },
    ];
    mocks.deleteAuth.mockImplementation(async (id: string) => {
      expect(
        mocks.storageObjects.some((object) => object.owner_id === id),
      ).toBe(false);
      return { error: null };
    });
    expect((await deleteAccount(user.id)).success).toBe(true);
    expect(mocks.removeFiles).toHaveBeenCalledWith("gear", [
      "legacy-root-photo.png",
    ]);
    expect(mocks.removeFiles).toHaveBeenCalledWith("avatars", [
      `${user.id}/avatar.png`,
    ]);
    expect(mocks.removeFiles).toHaveBeenCalledWith("trips", [
      `${user.id}/trip.png`,
    ]);
    expect(mocks.storageObjects).toHaveLength(2);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(
      await prisma.user.findUnique({ where: { id: other.id } }),
    ).not.toBeNull();
  });
  it("preserves sign-in and application records when photo removal fails, and allows retry", async () => {
    const user = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { userId: user.id, categoryId: category.id, name: "Tent" },
    });
    mocks.storageObjects = [
      { owner_id: user.id, bucket_id: "gear", name: `${user.id}/tent.png` },
    ];
    mocks.removeFiles.mockResolvedValueOnce({
      error: { message: "Storage unavailable" },
    });
    const failed = await deleteAccount(user.id);
    expect(failed.success).toBe(false);
    expect(failed.error).toMatch(/photos.*retry/i);
    expect(mocks.deleteAuth).not.toHaveBeenCalled();
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
    expect(
      await prisma.gearItem.findUnique({ where: { id: gear.id } }),
    ).not.toBeNull();
    expect((await deleteAccount(user.id)).success).toBe(true);
    expect(
      await prisma.gearItem.findUnique({ where: { id: gear.id } }),
    ).toBeNull();
  });
  it("cleans more than one page of owned uploads without touching another owner's files", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    mocks.storageObjects = Array.from({ length: 105 }, (_, index) => ({
      owner_id: user.id,
      bucket_id: "gear",
      name: `${user.id}/${index}.png`,
    }));
    mocks.storageObjects.push({
      owner_id: other.id,
      bucket_id: "gear",
      name: `${other.id}/keep.png`,
    });
    expect((await deleteAccount(user.id)).success).toBe(true);
    expect(mocks.removeFiles).toHaveBeenCalledTimes(2);
    expect(mocks.removeFiles.mock.calls[0][1]).toHaveLength(100);
    expect(mocks.removeFiles.mock.calls[1][1]).toHaveLength(5);
    expect(mocks.storageObjects).toEqual([
      { owner_id: other.id, bucket_id: "gear", name: `${other.id}/keep.png` },
    ]);
  });
  it("recovers a persisted provider failure and prevents profile recreation", async () => {
    const user = await createTestUser();
    mocks.deleteAuth.mockResolvedValueOnce({
      error: { message: "private provider response" },
    });
    expect((await deleteAccount(user.id)).success).toBe(false);
    const job = await prisma.accountDeletionJob.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(job).toMatchObject({
      status: "FAILED",
      attempts: 1,
      lastError: "auth",
      lockedUntil: null,
    });
    expect(
      (await syncAuthUser({ userId: user.id, email: user.email })).success,
    ).toBe(false);
    await prisma.accountDeletionJob.update({
      where: { id: job.id },
      data: { nextAttemptAt: new Date(0) },
    });
    mocks.deleteAuth.mockResolvedValue({
      error: { code: "user_not_found", status: 404 },
    });
    expect(await runMaintenance()).toMatchObject({
      attempted: 1,
      completed: 1,
    });
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(
      (await syncAuthUser({ userId: user.id, email: user.email })).success,
    ).toBe(false);
    expect((await processAccountDeletion(job.id, true)).success).toBe(true);
  });
  it("does not double-process an active lease, but recovers an expired one", async () => {
    const user = await createTestUser();
    const job = await prisma.accountDeletionJob.create({
      data: {
        userId: user.id,
        status: "RUNNING",
        lockedUntil: new Date(Date.now() + 60_000),
      },
    });
    expect((await processAccountDeletion(job.id, true)).success).toBe(false);
    expect(mocks.deleteAuth).not.toHaveBeenCalled();
    await prisma.accountDeletionJob.update({
      where: { id: job.id },
      data: { lockedUntil: new Date(0) },
    });
    expect((await processAccountDeletion(job.id, true)).success).toBe(true);
  });
  it("retries safely when auth deletion succeeds but application cleanup fails", async () => {
    const user = await createTestUser();
    const job = await prisma.accountDeletionJob.create({
      data: { userId: user.id },
    });
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(
      new Error("private database error"),
    );
    expect((await processAccountDeletion(job.id, true)).success).toBe(false);
    expect(
      await prisma.accountDeletionJob.findUnique({ where: { id: job.id } }),
    ).toMatchObject({ status: "FAILED", lastError: "database" });
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
    mocks.deleteAuth.mockResolvedValue({ error: { code: "user_not_found" } });
    expect((await processAccountDeletion(job.id, true)).success).toBe(true);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });
  it("does not promise a persisted retry when enqueue failed", async () => {
    const user = await createTestUser();
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(
      new Error("private failure"),
    );
    const result = await deleteAccount(user.id);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/could not save.*try again/i);
    expect(result.error).not.toContain("saved for retry");
    expect(await prisma.accountDeletionJob.count()).toBe(0);
    expect(mocks.deleteAuth).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "fences stale worker writes after a replacement completes (provider failure: %s)",
    async (fails) => {
      const user = await createTestUser();
      const job = await prisma.accountDeletionJob.create({
        data: { userId: user.id },
      });
      let release!: (value: { error: null | { message: string } }) => void;
      mocks.deleteAuth.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const first = processAccountDeletion(job.id, true);
      await vi.waitFor(() => expect(release).toBeTypeOf("function"));
      await prisma.accountDeletionJob.update({
        where: { id: job.id },
        data: { lockedUntil: new Date(0) },
      });
      expect((await processAccountDeletion(job.id, true)).success).toBe(true);
      release({ error: fails ? { message: "private late failure" } : null });
      expect((await first).success).toBe(true);
      expect(
        await prisma.accountDeletionJob.findUnique({ where: { id: job.id } }),
      ).toMatchObject({
        status: "COMPLETE",
        attempts: 2,
        lastError: null,
        lockedUntil: null,
      });
      expect(
        await prisma.user.findUnique({ where: { id: user.id } }),
      ).toBeNull();
    },
  );
  it("drains more than five eligible jobs and cleans expired buckets first", async () => {
    for (let i = 0; i < 7; i++) {
      const user = await createTestUser();
      await prisma.accountDeletionJob.create({ data: { userId: user.id } });
    }
    await prisma.rateLimitBucket.create({
      data: { key: "expired", count: 1, windowEnd: new Date(0) },
    });
    expect(await runMaintenance()).toMatchObject({
      attempted: 7,
      completed: 7,
      remaining: 0,
      expiredBuckets: 1,
    });
  });
  it("preserves outstanding physical handoffs when deleting gear or accounts", async () => {
    const owner = await createTestUser();
    const carrier = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { userId: owner.id, categoryId: category.id, name: "Tent" },
    });
    const trip = await prisma.trip.create({
      data: {
        organizerId: carrier.id,
        name: "Camp",
        startDate: new Date(),
        endDate: new Date(),
      },
    });
    const row = await prisma.tripGear.create({
      data: {
        gearId: gear.id,
        tripId: trip.id,
        carriedById: carrier.id,
        handedOverAt: new Date(),
      },
    });
    for (const id of [owner.id, carrier.id])
      expect((await deleteAccount(id)).error).toMatch(/returned/i);
    const { deleteGearItem } = await import("@/lib/services/gear");
    expect((await deleteGearItem(gear.id, owner.id)).error).toMatch(
      /returned/i,
    );
    expect(await prisma.accountDeletionJob.count()).toBe(0);
    expect(mocks.deleteAuth).not.toHaveBeenCalled();
    await prisma.tripGear.update({
      where: { id: row.id },
      data: { returnedAt: new Date() },
    });
    expect((await deleteAccount(owner.id)).success).toBe(true);
  });
  it("keeps a unique suffix for long OAuth names and retries an existing generated username", async () => {
    const name = "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz";
    await createTestUser({ username: `${name.slice(0, 19)}000000` });
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.5)
      .mockReturnValue(0.75);
    const first = await syncAuthUser({
      userId: "long-oauth-one",
      email: "long-one@example.com",
      fullName: name,
    });
    const second = await syncAuthUser({
      userId: "long-oauth-two",
      email: "long-two@example.com",
      fullName: name,
    });
    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(first.data?.username).toBe(`${name.slice(0, 19)}500000`);
    expect(second.data?.username).toBe(`${name.slice(0, 19)}750000`);
    expect(first.data?.username).toHaveLength(25);
    expect(second.data?.username).not.toBe(first.data?.username);
  });
  it("bounds generated-name retries when every candidate already exists", async () => {
    await createTestUser({ username: "explorer000000" });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const result = await syncAuthUser({
      userId: "collision-oauth",
      email: "collision@example.com",
      fullName: "Explorer",
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/username.*try again/i);
    expect(random).toHaveBeenCalledTimes(10);
    expect(
      await prisma.user.findUnique({ where: { id: "collision-oauth" } }),
    ).toBeNull();
  });
  it("completes concurrent deletions when each account reserved the other's listing", async () => {
    const a = await createTestUser(), b = await createTestUser();
    const category = await createTestCategory();
    for (const [seller, buyer] of [[a, b], [b, a]]) {
      const gear = await prisma.gearItem.create({ data: { name: "Reciprocal tent", userId: seller.id, categoryId: category.id } });
      const listing = await createListing(seller.id, { gearId: gear.id, description: "Tent", priceCents: 1000, currency: "CAD", pickupArea: "Toronto" });
      expect((await reserveListing(buyer.id, listing.data!.id)).success).toBe(true);
    }
    const jobs = await Promise.all([a, b].map(user => prisma.accountDeletionJob.create({ data: { userId: user.id } })));
    let arrivals = 0, release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const original = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, "$transaction").mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { maxWait?: number; timeout?: number }) => original(async tx => {
      return callback(new Proxy(tx, {
        get(target, property) {
          if (property !== "$executeRaw") return Reflect.get(target, property);
          return async (sql: TemplateStringsArray, ...values: unknown[]) => {
            if (sql.join("").includes("account-delete:completion")) {
              arrivals++;
              if (arrivals === 2) release();
              await barrier;
            }
            return target.$executeRaw(sql, ...values);
          };
        },
      }));
    }, options)) as never);
    expect(await Promise.all(jobs.map(job => processAccountDeletion(job.id, true)))).toEqual([{ success: true }, { success: true }]);
    expect(arrivals).toBe(2);
    expect(await prisma.accountDeletionJob.findMany({ where: { id: { in: jobs.map(job => job.id) } }, select: { status: true, attempts: true, lastError: true } })).toEqual([
      { status: "COMPLETE", attempts: 1, lastError: null }, { status: "COMPLETE", attempts: 1, lastError: null },
    ]);
    expect(await prisma.marketplaceListing.count()).toBe(0);
    expect(await prisma.user.count({ where: { id: { in: [a.id, b.id] } } })).toBe(0);
  });
  it("serializes foreign photo preparation with final user and listing cleanup", async () => {
    const photoOwner = await createTestUser(), seller = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({ data: { userId: seller.id, categoryId: category.id, name: "Tent" } });
    const listing = await createListing(seller.id, { gearId: gear.id, description: "Tent", priceCents: 1000, currency: "CAD", pickupArea: "Toronto" });
    const url = `https://gear-test.supabase.co/storage/v1/object/public/avatars/${photoOwner.id}/avatar.png`;
    await prisma.user.update({ where: { id: seller.id }, data: { avatarUrl: url } });
    await prisma.marketplaceListing.update({ where: { id: listing.data!.id }, data: { imageUrl: url } });
    mocks.storageObjects = [{ owner_id: photoOwner.id, bucket_id: "avatars", name: `${photoOwner.id}/avatar.png` }];
    const photoJob = await prisma.accountDeletionJob.create({ data: { userId: photoOwner.id } });
    const sellerJob = await prisma.accountDeletionJob.create({ data: { userId: seller.id } });
    let photoLocked!: () => void, releasePhoto!: () => void, sellerArrived!: () => void;
    const locked = new Promise<void>(resolve => { photoLocked = resolve; });
    const released = new Promise<void>(resolve => { releasePhoto = resolve; });
    const arrived = new Promise<void>(resolve => { sellerArrived = resolve; });
    let interceptPhoto = true, photoRunning: ReturnType<typeof processAccountDeletion> | undefined, sellerRunning: typeof photoRunning;
    const original = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, "$transaction").mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { maxWait?: number; timeout?: number }) => original(async tx => callback(new Proxy(tx, {
      get(target, property) {
        if (property !== "$executeRaw") return Reflect.get(target, property);
        return async (sql: TemplateStringsArray, ...values: unknown[]) => {
          if (sql.join("").includes("account-delete:completion")) {
            if (interceptPhoto) {
              interceptPhoto = false;
              await target.$executeRaw(sql, ...values);
              photoLocked();
              await released;
              return 1;
            }
            sellerArrived();
          }
          return target.$executeRaw(sql, ...values);
        };
      },
    })), options)) as never);
    try {
      photoRunning = processAccountDeletion(photoJob.id, true);
      await locked;
      sellerRunning = processAccountDeletion(sellerJob.id, true);
      await arrived;
      // Seller completion has reached the shared lock without locking its job,
      // listing or user rows. Photo cleanup can safely update all references.
      releasePhoto();
      expect(await Promise.all([photoRunning, sellerRunning])).toEqual([{ success: true }, { success: true }]);
      expect(await prisma.user.count({ where: { id: { in: [photoOwner.id, seller.id] } } })).toBe(0);
      expect(await prisma.marketplaceListing.count()).toBe(0);
      expect(mocks.removeFiles).toHaveBeenCalledWith("avatars", [`${photoOwner.id}/avatar.png`]);
    } finally { releasePhoto(); await Promise.allSettled([photoRunning, sellerRunning]); }
  });
  it("releases buyer reservations and removes seller listings during account deletion", async () => {
    const seller = await createTestUser();
    const buyer = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { name: "Tent", userId: seller.id, categoryId: category.id },
    });
    const listing = await createListing(seller.id, {
      gearId: gear.id,
      description: "Tent for sale",
      priceCents: 1000,
      currency: "CAD",
      pickupArea: "Toronto",
    });
    expect(listing.success).toBe(true);
    expect((await reserveListing(buyer.id, listing.data!.id)).success).toBe(
      true,
    );
    mocks.deleteAuth.mockResolvedValueOnce({
      error: { message: "Unavailable" },
    });
    expect((await deleteAccount(buyer.id)).success).toBe(false);
    expect(
      (
        await prisma.marketplaceListing.findUnique({
          where: { id: listing.data!.id },
        })
      )?.status,
    ).toBe("RESERVED");
    expect((await deleteAccount(buyer.id)).success).toBe(true);
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: listing.data!.id },
      }),
    ).toMatchObject({
      status: "ACTIVE",
      reservedById: null,
      reservedUntil: null,
    });
    expect((await deleteAccount(seller.id)).success).toBe(true);
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: listing.data!.id },
      }),
    ).toBeNull();
  });
});
