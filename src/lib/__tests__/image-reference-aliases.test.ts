import { afterEach, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { lockImageAccounts } from "@/lib/services/gear-uploads";
afterEach(() => vi.unstubAllEnvs());

it.each([
  "/storage/v1/object/public/%61vatars/photo.png",
  "/storage/v1/render/image/public/avatars/photo.png?width=80",
  "/storage/v1/object/public/%67ear/photo.png",
  "/storage/v1/render/image/public/trips/photo.png",
  "/storage/v1/object/public/avatars%2Fphoto.png",
])(
  "rejects protected photo alias %s before querying accounts or storage",
  async (path) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://gear-test.supabase.co");
    const query = vi.fn();
    const tx = {
      $queryRaw: query,
      $executeRaw: query,
    } as unknown as Prisma.TransactionClient;
    expect(
      await lockImageAccounts(
        tx,
        "actor",
        `https://gear-test.supabase.co${path}`,
      ),
    ).toBe(false);
    expect(query).not.toHaveBeenCalled();
  },
);
