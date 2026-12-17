import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    email: string;
    username: string;
    avatarUrl: string | null;
  },
  deleting: false,
  invalidStorage: false,
  inTransaction: false,
  paths: [] as string[],
  tombstones: new Set<string>(),
  locks: [] as string[],
  update: vi.fn(),
  create: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
  storageFetch: null as null | ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>),
}));
vi.mock("@/lib/prisma", () => {
  const tx = {
    $executeRaw: async (_strings: TemplateStringsArray, key: string) => {
      mocks.locks.push(key);
    },
    $queryRaw: async (_strings: TemplateStringsArray, path: string) => [
      { present: mocks.paths.includes(path) },
    ],
    accountDeletionJob: {
      findUnique: async () => (mocks.deleting ? { id: "job" } : null),
    },
    user: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; username?: string };
      }) => (where.id ? mocks.user : null),
      findFirst: async ({ where }: { where: { avatarUrl: string } }) =>
        mocks.user?.avatarUrl === where.avatarUrl ? mocks.user : null,
      update: async ({ data }: { data: { avatarUrl: string } }) => {
        mocks.update(data);
        mocks.user = { ...mocks.user!, ...data };
        return mocks.user;
      },
      create: async ({ data }: { data: typeof mocks.user }) => {
        mocks.create(data);
        mocks.user = data;
        return data;
      },
    },
    gearItem: { findFirst: async () => null },
    trip: { findFirst: async () => null },
    marketplaceListing: { findFirst: async () => null },
    discardedUpload: {
      findUnique: async ({
        where,
      }: {
        where: { bucket_path: { path: string } };
      }) =>
        mocks.tombstones.has(where.bucket_path.path)
          ? { path: where.bucket_path.path }
          : null,
      upsert: async ({ create }: { create: { path: string } }) => {
        mocks.tombstones.add(create.path);
      },
    },
  };
  return {
    prisma: {
      ...tx,
      $queryRaw: async () =>
        [...mocks.tombstones]
          .filter((path) => mocks.paths.includes(path))
          .map((path) => ({ path })),
      $transaction: async (
        callback: (value: typeof tx) => Promise<unknown>,
      ) => {
        mocks.inTransaction = true;
        try {
          return await callback(tx);
        } finally {
          mocks.inTransaction = false;
        }
      },
    },
  };
});
vi.mock("@/lib/services/accountDeletion", () => ({
  requestAccountDeletion: vi.fn(),
}));
vi.mock("@/lib/services/gear-uploads", () => ({
  validateGearUpload: vi.fn(),
  lockImageAccounts: vi.fn(),
  projectImageUrl: (bucket: string, path: string) =>
    `https://storage.example/storage/v1/object/public/${bucket}/${path}`,
  lockProjectImage: async (_tx: unknown, bucket: string, path: string) => {
    mocks.locks.push(`upload:${bucket}:${path}`);
  },
}));
vi.mock("@/lib/avatar-download", () => ({
  isGoogleHostedAvatar: (url: string | null) =>
    !!url?.startsWith("https://googleusercontent.com/"),
  downloadGoogleAvatar: mocks.download,
}));
vi.mock("file-type", () => ({
  fileTypeFromBuffer: async () => ({ mime: "image/png", ext: "png" }),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, options: { global: { fetch: typeof mocks.storageFetch } }) => {
    mocks.storageFetch = options.global.fetch;
    if (mocks.invalidStorage) throw new Error("Invalid Storage configuration");
    return {
      storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) },
    };
  },
}));

import { syncAuthUser } from "@/lib/services/users";
const params = {
  userId: "owner",
  email: "owner@example.com",
  avatarUrl: "https://googleusercontent.com/photo",
  accessToken: "token",
};
describe("provider avatar finalization", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://storage.example");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.clearAllMocks();
    mocks.deleting = false;
    mocks.invalidStorage = false;
    mocks.storageFetch = null;
    mocks.inTransaction = false;
    mocks.paths = [];
    mocks.tombstones.clear();
    mocks.locks = [];
    mocks.user = {
      id: "owner",
      email: params.email,
      username: "owner",
      avatarUrl: null,
    };
    mocks.download.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false);
      return new Uint8Array([1]);
    });
    mocks.upload.mockImplementation(
      async (path: string, _bytes: unknown, options: { upsert: boolean }) => {
        expect(mocks.inTransaction).toBe(false);
        expect(options.upsert).toBe(false);
        mocks.paths.push(path);
        return { error: null };
      },
    );
    mocks.remove.mockImplementation(async (paths: string[]) => {
      expect(mocks.inTransaction).toBe(false);
      mocks.paths = mocks.paths.filter((path) => !paths.includes(path));
      return { error: null };
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  it("shares one storage deadline across cleanup and upload while preserving caller cancellation", async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const provider = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(mocks.inTransaction).toBe(false);
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", provider);
    await syncAuthUser(params);
    const caller = new AbortController();
    await mocks.storageFetch!("https://storage.example/cleanup", { signal: caller.signal });
    await mocks.storageFetch!("https://storage.example/upload");
    expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000);
    caller.abort();
    expect((provider.mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true);
    expect((provider.mock.calls[1][1]?.signal as AbortSignal).aborted).toBe(false);
    deadline.abort();
    expect((provider.mock.calls[1][1]?.signal as AbortSignal).aborted).toBe(true);
    expect(() => mocks.storageFetch!("https://storage.example/late")).toThrow();
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it("provisions a first profile when the optional storage budget expires", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    mocks.user = null;
    mocks.upload.mockImplementationOnce(async () => {
      expect(mocks.inTransaction).toBe(false);
      deadline.abort();
      await mocks.storageFetch!("https://storage.example/upload");
      return { error: null };
    });
    const result = await syncAuthUser(params);
    expect(result).toMatchObject({ success: true, created: true, data: { avatarUrl: null } });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("syncs a first profile without optional Storage configuration or avatar metadata", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    mocks.user = null;
    const result = await syncAuthUser({
      userId: "owner",
      email: params.email,
      accessToken: "token",
    });
    expect(result.success).toBe(true);
    expect(result.created).toBe(true);
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("treats provider photos as optional when Storage configuration is absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect((await syncAuthUser(params)).success).toBe(true);
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("continues profile sync when optional Storage setup throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.invalidStorage = true;
    expect((await syncAuthUser(params)).success).toBe(true);
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
  it("uses immutable filenames and locks finalization before assigning the cached photo", async () => {
    const first = await syncAuthUser(params);
    const firstPath = mocks.upload.mock.calls[0][0] as string;
    expect(firstPath).toMatch(/^owner\/[0-9a-f-]{36}\.png$/);
    expect(first.data?.avatarUrl).toContain(firstPath);
    expect(mocks.locks).toEqual([
      "account-delete:owner",
      `upload:avatars:${firstPath}`,
    ]);
    mocks.user!.avatarUrl = null;
    await syncAuthUser(params);
    expect(mocks.upload.mock.calls[1][0]).not.toBe(firstPath);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("preserves a manual photo changed during download and discards only the unused cache", async () => {
    mocks.download.mockImplementationOnce(async () => {
      mocks.user!.avatarUrl = "https://manual.example/photo";
      return new Uint8Array([1]);
    });
    const result = await syncAuthUser(params);
    expect(result.data?.avatarUrl).toBe("https://manual.example/photo");
    expect(mocks.update).not.toHaveBeenCalled();
    const path = mocks.upload.mock.calls[0][0] as string;
    expect(mocks.tombstones.has(path)).toBe(true);
    expect(mocks.remove).toHaveBeenCalledWith([path]);
  });
  it("does not finalize or recreate a profile after deletion begins during upload", async () => {
    mocks.upload.mockImplementationOnce(async (path: string) => {
      mocks.paths.push(path);
      mocks.deleting = true;
      mocks.user = null;
      return { error: null };
    });
    expect((await syncAuthUser(params)).success).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledWith([mocks.upload.mock.calls[0][0]]);
  });
  it("cleans a losing first sync without replacing the profile another sync created", async () => {
    mocks.user = null;
    mocks.download.mockImplementationOnce(async () => {
      mocks.user = {
        id: "owner",
        email: params.email,
        username: "first",
        avatarUrl: "https://manual.example/winner",
      };
      return new Uint8Array([1]);
    });
    expect((await syncAuthUser(params)).data?.avatarUrl).toBe(
      "https://manual.example/winner",
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
  it("retries failed exact cleanup from the persistent tombstone ledger", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.download.mockImplementationOnce(async () => {
      mocks.user!.avatarUrl = "https://manual.example/photo";
      return new Uint8Array([1]);
    });
    mocks.remove.mockResolvedValueOnce({ error: new Error("offline") });
    await syncAuthUser(params);
    const path = mocks.upload.mock.calls[0][0] as string;
    expect(mocks.tombstones.has(path)).toBe(true);
    await syncAuthUser(params);
    expect(mocks.remove).toHaveBeenLastCalledWith([path]);
    expect(mocks.paths).not.toContain(path);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
  it("does not cache a provider photo over an existing manual avatar", async () => {
    mocks.user!.avatarUrl = "https://manual.example/photo";
    expect((await syncAuthUser(params)).data?.avatarUrl).toBe(
      "https://manual.example/photo",
    );
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
