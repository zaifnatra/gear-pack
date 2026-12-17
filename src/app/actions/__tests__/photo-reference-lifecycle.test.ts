import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import {
  projectImageUrl,
  projectImageReference,
} from "@/lib/services/gear-uploads";
import { createGearItem, updateGearItem } from "@/lib/services/gear";
import { updateProfile } from "@/lib/services/users";
import { updateTripImage } from "@/lib/services/trips";
import { processAccountDeletion } from "@/lib/services/accountDeletion";

const provider = vi.hoisted(() => ({ remove: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => provider.remove(bucket, paths),
      }),
    },
    auth: { admin: { deleteUser: provider.auth } },
  }),
}));

describe("public photo references during source deletion", () => {
  let source: Awaited<ReturnType<typeof createTestUser>>, actor: typeof source;
  let tripId: string, path: string, url: string;
  beforeEach(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://gear-test.supabase.co");
    await cleanDatabase();
    await prisma.$executeRawUnsafe("CREATE SCHEMA IF NOT EXISTS storage");
    await prisma.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS storage.objects (bucket_id text NOT NULL, name text NOT NULL, owner_id text, PRIMARY KEY(bucket_id, name))",
    );
    await prisma.$executeRawUnsafe("DELETE FROM storage.objects");
    source = await createTestUser();
    actor = await createTestUser();
    tripId = (
      await prisma.trip.create({
        data: { organizerId: actor.id, name: "Crew", startDate: new Date() },
      })
    ).id;
    path = `${source.id}/${randomUUID()}.png`;
    url = projectImageUrl("gear", path);
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('gear',${path},${source.id})`;
    provider.auth.mockReset().mockResolvedValue({ error: null });
    provider.remove
      .mockReset()
      .mockImplementation(async (bucket: string, paths: string[]) => {
        await prisma.$executeRaw`DELETE FROM storage.objects WHERE bucket_id=${bucket} AND name=ANY(${paths}::text[])`;
        return { error: null };
      });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  afterAll(cleanDatabase);

  it("recognizes exact project references and keeps active public reuse", async () => {
    expect(projectImageReference(url)).toEqual({ bucket: "gear", path });
    for (const other of [
      url + "?v=1",
      url + "#hash",
      "https://elsewhere.example/storage/v1/object/public/gear/x",
      projectImageUrl("site-assets", "photo.jpg"),
    ])
      expect(projectImageReference(other)).toBeNull();
    expect(
      (
        await updateProfile(actor.id, {
          avatarUrl: projectImageUrl("avatars", path) + "?v=1",
        })
      ).success,
    ).toBe(false);
    expect(
      (
        await updateProfile(actor.id, {
          avatarUrl: projectImageUrl("avatars", `${source.id}/missing.png`),
        })
      ).success,
    ).toBe(false);
    expect((await updateProfile(actor.id, { avatarUrl: url })).success).toBe(
      true,
    );
    expect((await updateTripImage(tripId, url, actor.id)).success).toBe(true);
  });
  it("rejects encoded and rendered aliases while preserving external and site photos", async () => {
    const base = "https://gear-test.supabase.co";
    for (const alias of [
      `${base}/storage/v1/object/public/%61vatars/${path}`,
      `${base}/storage/v1/render/image/public/avatars/${path}?width=80`,
      `${base}/storage/v1/object/public/%67ear/${path}`,
      `${base}/storage/v1/render/image/public/trips/${path}`,
      `${base}/storage/v1/object/public/avatars%2F${path}`,
    ]) {
      expect(projectImageReference(alias)).toBeNull();
      expect(await updateProfile(actor.id, { avatarUrl: alias })).toMatchObject(
        { success: false, code: "FORBIDDEN" },
      );
      expect(await updateTripImage(tripId, alias, actor.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
    }
    for (const allowed of [
      `${base}/storage/v1/render/image/public/site-assets/landing.jpg?width=80`,
      "https://other.example/storage/v1/render/image/public/avatars/photo.png",
    ])
      expect(
        (await updateProfile(actor.id, { avatarUrl: allowed })).success,
      ).toBe(true);
  });
  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "rejects reuse after durable source deletion %s",
    async (status) => {
      await prisma.accountDeletionJob.create({
        data: { userId: source.id, status },
      });
      expect(await updateProfile(actor.id, { avatarUrl: url })).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await updateTripImage(tripId, url, actor.id)).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
    },
  );
  it("rejects a deleting actor and a removed source image owner", async () => {
    await prisma.accountDeletionJob.create({ data: { userId: actor.id } });
    expect((await updateProfile(actor.id, { avatarUrl: url })).success).toBe(
      false,
    );
    await prisma.accountDeletionJob.deleteMany();
    await prisma.user.delete({ where: { id: source.id } });
    expect((await updateTripImage(tripId, url, actor.id)).success).toBe(false);
  });
  it.each(["avatar", "trip", "gear"] as const)(
    "waits for source deletion and rechecks before saving %s",
    async (target) => {
      const control = new Client({
        connectionString: process.env.DATABASE_URL,
      });
      await control.connect();
      let pending: Promise<unknown> | undefined;
      const category = await createTestCategory();
      const avatar = projectImageUrl("avatars", path);
      await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('avatars',${path},${source.id})`;
      try {
        await control.query("BEGIN");
        await control.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [`account-delete:${source.id}`],
        );
        await control.query(
          'INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)',
          [randomUUID(), source.id],
        );
        const {
          rows: [{ pid }],
        } = await control.query("SELECT pg_backend_pid() AS pid");
        let settled = false;
        pending = (
          target === "avatar"
            ? updateProfile(actor.id, { avatarUrl: url })
            : target === "trip" ? updateTripImage(tripId, url, actor.id)
            : createGearItem(actor.id, { name: "Tent", categoryId: category.id, imageUrl: avatar })
        ).finally(() => {
          settled = true;
        });
        let waiting = false;
        const deadline = Date.now() + 2000;
        while (!settled && !waiting && Date.now() < deadline) {
          waiting = (
            await control.query(
              "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='gearpack' AND $1=ANY(pg_blocking_pids(pid))) AS waiting",
              [pid],
            )
          ).rows[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
        expect(
          (
            await control.query(
              "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired",
              [`upload:gear:${path}`],
            )
          ).rows[0].acquired,
        ).toBe(true);
        await control.query("COMMIT");
        expect(await pending).toMatchObject({
          success: false,
          code: "FORBIDDEN",
        });
      } finally {
        await control.query("ROLLBACK");
        if (pending) await pending;
        await control.end();
      }
    },
  );
  it("clears exact foreign references before removal, leaves replacements and retries safely", async () => {
    const keep = "https://example.com/replaced.png";
    await updateProfile(actor.id, { avatarUrl: url });
    await updateTripImage(tripId, url, actor.id);
    const other = await createTestUser();
    const replacementCategory = await createTestCategory("Replacement");
    const replacementGear = await prisma.gearItem.create({ data: { userId: other.id, categoryId: replacementCategory.id, name: "Replacement", imageUrl: keep } });
    await prisma.user.update({
      where: { id: other.id },
      data: { avatarUrl: keep },
    });
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { userId: actor.id, categoryId: category.id, name: "Tent" },
    });
    await prisma.gearItem.update({ where: { id: gear.id }, data: { imageUrl: url } });
    const listing = await prisma.marketplaceListing.create({
      data: {
        sellerId: actor.id,
        gearId: gear.id,
        title: "Photo snapshot",
        description: "Tent",
        priceCents: 100,
        currency: "CAD",
        pickupArea: "Toronto",
        condition: "GOOD",
        categoryName: "Shelter",
        imageUrl: url,
        status: "RESERVED",
        reservedById: other.id,
        reservedUntil: new Date(Date.now() + 60000),
      },
    });
    const job = await prisma.accountDeletionJob.create({
      data: { userId: source.id },
    });
    provider.remove.mockImplementationOnce(async () => {
      expect(
        (await prisma.user.findUnique({ where: { id: actor.id } }))?.avatarUrl,
      ).toBeNull();
      expect(
        (await prisma.trip.findUnique({ where: { id: tripId } }))?.imageUrl,
      ).toBeNull();
      expect(
        (
          await prisma.marketplaceListing.findUnique({
            where: { id: listing.id },
          })
        )?.imageUrl,
      ).toBeNull();
      expect((await prisma.gearItem.findUnique({ where: { id: gear.id } }))?.imageUrl).toBeNull();
      // The source lifecycle lock is released before network work.
      expect((await updateProfile(actor.id, { avatarUrl: keep })).success).toBe(
        true,
      );
      return { error: new Error("offline") };
    });
    expect((await processAccountDeletion(job.id, true)).success).toBe(false);
    expect((await processAccountDeletion(job.id, true)).success).toBe(true);
    expect(
      (await prisma.user.findUnique({ where: { id: actor.id } }))?.avatarUrl,
    ).toBe(keep);
    expect(
      (await prisma.user.findUnique({ where: { id: other.id } }))?.avatarUrl,
    ).toBe(keep);
    expect((await prisma.gearItem.findUnique({ where: { id: replacementGear.id } }))?.imageUrl).toBe(keep);
    expect(
      await prisma.marketplaceListing.findUnique({ where: { id: listing.id } }),
    ).toMatchObject({
      status: "RESERVED",
      reservedById: other.id,
      imageUrl: null,
    });
  });
  it("rejects gear image aliases and keeps canonical foreign bucket reuse lifecycle guarded", async () => {
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({ data: { userId: actor.id, categoryId: category.id, name: "Tent" } });
    for (const imageUrl of [url.replace("/gear/", "/%67ear/"), url.replace("/object/public/", "/render/image/public/"), url + "?v=1"]) {
      expect((await createGearItem(actor.id, { name: "New", categoryId: category.id, imageUrl })).success).toBe(false);
      expect((await updateGearItem(gear.id, actor.id, { name: "Tent", categoryId: category.id, imageUrl })).success).toBe(false);
    }
    expect((await createGearItem(actor.id, { name: "New", categoryId: category.id, imageUrl: url })).success).toBe(false);
    const avatar = projectImageUrl("avatars", path);
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('avatars',${path},${source.id})`;
    expect((await updateGearItem(gear.id, actor.id, { name: "Tent", categoryId: category.id, imageUrl: avatar })).success).toBe(true);
    await prisma.discardedUpload.create({ data: { bucket: "avatars", path } });
    expect((await createGearItem(actor.id, { name: "New", categoryId: category.id, imageUrl: avatar })).success).toBe(false);
    await prisma.discardedUpload.deleteMany();
    await prisma.accountDeletionJob.create({ data: { userId: source.id, status: "FAILED" } });
    expect((await createGearItem(actor.id, { name: "New", categoryId: category.id, imageUrl: avatar })).success).toBe(false);
  });
  it("fences a stale worker before clearing references", async () => {
    await updateTripImage(tripId, url, actor.id);
    const job = await prisma.accountDeletionJob.create({
      data: { userId: source.id },
    });
    const control = new Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    let pending: ReturnType<typeof processAccountDeletion> | undefined;
    try {
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [`account-delete:${source.id}`],
      );
      pending = processAccountDeletion(job.id, true);
      await vi.waitFor(async () =>
        expect(
          (
            await prisma.accountDeletionJob.findUnique({
              where: { id: job.id },
            })
          )?.attempts,
        ).toBe(1),
      );
      await control.query(
        "UPDATE \"AccountDeletionJob\" SET attempts=2,status='RUNNING' WHERE id=$1",
        [job.id],
      );
      await control.query("COMMIT");
      expect((await pending).success).toBe(false);
      expect(
        (await prisma.trip.findUnique({ where: { id: tripId } }))?.imageUrl,
      ).toBe(url);
      expect(provider.remove).not.toHaveBeenCalled();
    } finally {
      await control.query("ROLLBACK");
      if (pending) await pending;
      await control.end();
    }
  });
  it("clears avatar and trip bucket legacy references without touching site photography", async () => {
    const avatarPath = "legacy-root.png",
      tripPath = `${source.id}/old-trip.png`;
    const avatarUrl = projectImageUrl("avatars", avatarPath),
      tripUrl = projectImageUrl("trips", tripPath);
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('avatars',${avatarPath},${source.id}),('trips',${tripPath},${source.id}),('site-assets','landing.png',${source.id})`;
    await prisma.user.update({
      where: { id: actor.id },
      data: { avatarUrl: avatarUrl },
    });
    await prisma.trip.update({
      where: { id: tripId },
      data: { imageUrl: tripUrl },
    });
    const job = await prisma.accountDeletionJob.create({
      data: { userId: source.id },
    });
    expect(
      (await updateProfile(actor.id, { avatarUrl: avatarUrl })).success,
    ).toBe(false);
    expect((await processAccountDeletion(job.id, true)).success).toBe(true);
    expect(
      (await prisma.user.findUnique({ where: { id: actor.id } }))?.avatarUrl,
    ).toBeNull();
    expect(
      (await prisma.trip.findUnique({ where: { id: tripId } }))?.imageUrl,
    ).toBeNull();
    expect(
      await prisma.$queryRaw<
        { name: string }[]
      >`SELECT name FROM storage.objects WHERE bucket_id='site-assets'`,
    ).toEqual([{ name: "landing.png" }]);
    expect(provider.remove.mock.calls.map((call) => call[0])).not.toContain(
      "site-assets",
    );
  });
});
