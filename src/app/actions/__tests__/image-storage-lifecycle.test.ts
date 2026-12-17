import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser } from "@/test/db";

const sql = readFileSync(
  new URL("../../../../supabase/image-lifecycle.sql", import.meta.url),
  "utf8",
);
const role = "gearpack_storage_fixture";
async function connection() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  return client;
}

// Ordinary PostgreSQL has a metadata fixture, not the Supabase file service.
// SQL inserts here test finalization guards; production writes use Storage API.
describe("image storage lifecycle metadata guard", () => {
  beforeAll(async () => {
    const client = await connection();
    try {
      await client.query("CREATE SCHEMA IF NOT EXISTS storage");
      await client.query(
        "CREATE TABLE IF NOT EXISTS storage.objects (bucket_id text NOT NULL, name text NOT NULL, owner_id text, PRIMARY KEY(bucket_id,name))",
      );
      await client.query(`CREATE ROLE ${role} NOLOGIN`);
      await client.query(`GRANT USAGE ON SCHEMA storage TO ${role}`);
      await client.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO ${role}`,
      );
      await client.query(
        "ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY",
      );
      await client.query(
        `CREATE POLICY gearpack_fixture_owner ON storage.objects TO ${role} USING (owner_id = current_setting('gearpack.fixture_owner', true)) WITH CHECK (owner_id = current_setting('gearpack.fixture_owner', true))`,
      );
      await client.query(sql);
      await client.query(sql); // Repeat application preserves one guard.
    } finally {
      await client.end();
    }
  });
  beforeEach(async () => {
    await cleanDatabase();
    await prisma.$executeRawUnsafe("DELETE FROM storage.objects");
  });
  afterAll(async () => {
    const client = await connection();
    try {
      await client.query(
        "DROP TRIGGER IF EXISTS gearpack_image_lifecycle ON storage.objects",
      );
      await client.query(
        "DROP FUNCTION IF EXISTS public.gearpack_guard_image_lifecycle()",
      );
      await client.query(
        "DROP POLICY IF EXISTS gearpack_fixture_owner ON storage.objects",
      );
      await client.query(
        "ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY",
      );
      await client.query(`DROP OWNED BY ${role}`);
      await client.query(`DROP ROLE ${role}`);
      await client.query("DELETE FROM storage.objects");
      await cleanDatabase();
    } finally {
      await client.end();
    }
  });

  async function userWrite(owner: string, bucket = "gear") {
    const client = await connection();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${role}`);
      await client.query(
        "SELECT set_config('gearpack.fixture_owner', $1, true)",
        [owner],
      );
      await client.query(
        "INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES($1,$2,$3)",
        [bucket, `${owner}/${randomUUID()}.jpg`, owner],
      );
      await client.query("COMMIT");
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  }

  it("allows owner writes through RLS without granting access to deletion jobs or trigger functions", async () => {
    const owner = await createTestUser();
    await userWrite(owner.id);
    const client = await connection();
    try {
      const grants = await client.query(
        "SELECT has_table_privilege($1, 'public.\"AccountDeletionJob\"', 'SELECT') AS jobs, has_function_privilege($1, 'public.gearpack_guard_image_lifecycle()', 'EXECUTE') AS function",
        [role],
      );
      expect(grants.rows[0]).toEqual({ jobs: false, function: false });
      const triggers = await client.query(
        "SELECT count(*)::int AS count FROM pg_trigger WHERE tgrelid = 'storage.objects'::regclass AND tgname = 'gearpack_image_lifecycle'",
      );
      expect(triggers.rows[0].count).toBe(1);
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${role}`);
      await client.query(
        "SELECT set_config('gearpack.fixture_owner', $1, true)",
        [owner.id],
      );
      await expect(
        client.query(
          "INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES($1,$2,$3)",
          ["gear", "other/photo.jpg", randomUUID()],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  });

  it.each(["PENDING", "RUNNING", "FAILED", "COMPLETE"] as const)(
    "rejects image finalization for persisted %s deletion intent",
    async (status) => {
      const owner = await createTestUser();
      await prisma.accountDeletionJob.create({
        data: { userId: owner.id, status },
      });
      for (const bucket of ["gear", "avatars", "trips"]) {
        await expect(userWrite(owner.id, bucket)).rejects.toMatchObject({
          code: "42501",
        });
      }
      expect(await prisma.$queryRaw`SELECT * FROM storage.objects`).toEqual([]);
    },
  );

  it("rejects an ownership move into a deleting account", async () => {
    const owner = await createTestUser();
    const target = await createTestUser();
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('avatars','move',${owner.id})`;
    await prisma.accountDeletionJob.create({ data: { userId: target.id } });
    await expect(
      prisma.$executeRaw`UPDATE storage.objects SET owner_id = ${target.id} WHERE name = 'move'`,
    ).rejects.toThrow();
    expect(
      await prisma.$queryRaw`SELECT owner_id FROM storage.objects WHERE name = 'move'`,
    ).toEqual([{ owner_id: owner.id }]);
  });
  it("guards metadata updates and ownership moves but permits deletes and unrelated site assets", async () => {
    const owner = await createTestUser();
    const next = await createTestUser();
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('gear','existing',${owner.id})`;
    await prisma.accountDeletionJob.create({ data: { userId: owner.id } });
    await expect(
      prisma.$executeRaw`UPDATE storage.objects SET name = 'changed' WHERE name = 'existing'`,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`UPDATE storage.objects SET bucket_id = 'site-assets', owner_id = ${next.id} WHERE name = 'existing'`,
    ).rejects.toThrow();
    await prisma.$executeRaw`DELETE FROM storage.objects WHERE name = 'existing'`;
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('site-assets','admin',NULL)`;
    await expect(
      prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('gear','unowned',NULL)`,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('gear','invalid','bad-owner')`,
    ).rejects.toThrow();
  });

  it("rejects a stale repeatable-read write while deletion intent is uncommitted", async () => {
    const owner = await createTestUser();
    const control = await connection();
    const writer = await connection();
    try {
      await writer.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await writer.query('SELECT count(*) FROM "AccountDeletionJob"');
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [`account-delete:${owner.id}`],
      );
      await control.query(
        'INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)',
        [randomUUID(), owner.id],
      );
      await expect(
        writer.query(
          "INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES($1,$2,$3)",
          ["gear", "repeatable-read", owner.id],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await control.query("COMMIT");
      expect(await prisma.$queryRaw`SELECT * FROM storage.objects`).toEqual([]);
    } finally {
      await writer.query("ROLLBACK");
      await writer.end();
      await control.query("ROLLBACK");
      await control.end();
    }
  });
  it("waits for deletion intent committed while an image metadata write is queued", async () => {
    const owner = await createTestUser();
    const control = await connection();
    let write: Promise<void> | undefined;
    try {
      await control.query("BEGIN");
      await control.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [`account-delete:${owner.id}`],
      );
      await control.query(
        'INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)',
        [randomUUID(), owner.id],
      );
      const {
        rows: [{ pid }],
      } = await control.query("SELECT pg_backend_pid() AS pid");
      let settled = false;
      write = userWrite(owner.id).finally(() => {
        settled = true;
      });
      // Attach rejection handling before waiting to avoid an unhandled promise.
      const result = write.then(
        () => null,
        (error: unknown) => error,
      );
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!settled && !waiting && Date.now() < deadline) {
        await control.query("SELECT pg_stat_clear_snapshot()");
        const query = await control.query(
          "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting",
          [pid],
        );
        waiting = query.rows[0].waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await control.query("COMMIT");
      expect(await result).toMatchObject({ code: "42501" });
      expect(await prisma.$queryRaw`SELECT * FROM storage.objects`).toEqual([]);
    } finally {
      await control.query("ROLLBACK");
      await control.end();
      await write?.catch(() => {});
    }
  });
});
