import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import { lockProjectImage, projectImageUrl } from "@/lib/services/gear-uploads";

const RETRY_MESSAGE =
  "Account deletion could not finish. It is saved for retry; you can also retry here.";
const RUNNING_MESSAGE =
  "Account deletion is already running. Please check again shortly.";
const unavailable = (error: string) => ({
  success: false as const,
  error,
  code: "UNAVAILABLE" as const,
});
type ClaimedJob = { id: string; userId: string; attempts: number };

/** Persist intent before any external deletion. Never erase an outstanding physical loan. */
export async function requestAccountDeletion(userId: string) {
  if (!createAdminClient())
    return unavailable(
      "Account deletion is not configured. Your account has not been changed.",
    );
  let persisted = false;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
      const gear = await tx.gearItem.findMany({
        where: { userId },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const carried = await tx.tripGear.findMany({
        where: {
          OR: [{ carriedById: userId }, { trip: { organizerId: userId } }],
        },
        select: { gearId: true },
      });
      for (const id of [
        ...new Set([...gear.map((g) => g.id), ...carried.map((g) => g.gearId)]),
      ].sort()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${id}`}, 0))`;
      }
      if (
        await tx.tripGear.findFirst({
          where: {
            handedOverAt: { not: null },
            returnedAt: null,
            OR: [
              { gear: { userId } },
              { carriedById: userId },
              { trip: { organizerId: userId } },
            ],
          },
          select: { id: true },
        })
      ) {
        return {
          error:
            "Confirm outstanding borrowed gear has been returned before deleting your account. Contact support if a return cannot be resolved.",
        };
      }
      const job = await tx.accountDeletionJob.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
      return { job };
    });
    if ("error" in result)
      return {
        success: false as const,
        error: result.error,
        code: "CONFLICT" as const,
      };
    persisted = true;
    return processAccountDeletion(result.job.id, true);
  } catch {
    console.error(JSON.stringify({ event: "account_deletion_enqueue_failed" }));
    return unavailable(
      persisted
        ? RETRY_MESSAGE
        : "Could not save your deletion request. Your account has not been deleted. Please try again.",
    );
  }
}

async function currentResult(id: string) {
  const job = await prisma.accountDeletionJob.findUnique({
    where: { id },
    select: { status: true },
  });
  return job?.status === "COMPLETE"
    ? { success: true as const }
    : {
        success: false as const,
        error: RUNNING_MESSAGE,
        code: "CONFLICT" as const,
      };
}

async function beforeDeadline<T>(
  work: PromiseLike<T>,
  deadline: number,
): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("deadline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("deadline")), remaining);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Each atomic claim returns its attempt number, which fences every subsequent write. */
export async function processAccountDeletion(
  id: string,
  immediate = false,
  deadline = Date.now() + 25_000,
) {
  const now = new Date();
  const [job] = await prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "AccountDeletionJob" SET "status" = 'RUNNING', "lockedUntil" = ${new Date(now.getTime() + 60_000)}, "attempts" = "attempts" + 1, "updatedAt" = ${now}
    WHERE "id" = ${id} AND "status" <> 'COMPLETE' AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now})
      AND (${immediate} OR "nextAttemptAt" <= ${now})
    RETURNING "id", "userId", "attempts"
  `;
  if (!job) return currentResult(id);
  let phase = "photos";
  try {
    const admin = createAdminClient({
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });
    if (!admin) throw new Error("unconfigured");
    const stillOwned = async () =>
      !!(await beforeDeadline(
        prisma.accountDeletionJob.findFirst({
          where: {
            id,
            status: "RUNNING",
            attempts: job.attempts,
            lockedUntil: { gt: new Date() },
          },
          select: { id: true },
        }),
        deadline,
      ));
    for (let batch = 0; batch < 100; batch++) {
      if (!(await stillOwned())) return currentResult(id);
      const objects = await beforeDeadline(
        prisma.$queryRaw<{ bucket_id: string; name: string }[]>`
        SELECT bucket_id, name FROM storage.objects
        WHERE owner_id = ${job.userId} AND bucket_id IN ('gear', 'avatars', 'trips')
        ORDER BY bucket_id, name LIMIT 100
      `,
        deadline,
      );
      if (!objects.length) break;
      const photoRemaining = deadline - Date.now();
      if (photoRemaining <= 0) throw new Error("deadline");
      const prepared = await prisma.$transaction(async (tx) => {
          // Foreign photo references and final user/listing cascades share rows.
          // Serialize their database writes, never provider storage calls.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('account-delete:completion', 0))`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${job.userId}`}, 0))`;
          // Lock and fence this attempt before touching another account's references.
          const owned = await tx.accountDeletionJob.updateMany({
            where: {
              id,
              status: "RUNNING",
              attempts: job.attempts,
              lockedUntil: { gt: new Date() },
            },
            data: { lastError: null },
          });
          if (!owned.count) return false;
          for (const object of [...objects].sort((a, b) =>
            `${a.bucket_id}:${a.name}`.localeCompare(
              `${b.bucket_id}:${b.name}`,
            ),
          )) {
            await lockProjectImage(tx, object.bucket_id, object.name);
          }
          const urls = objects.map((object) =>
            projectImageUrl(object.bucket_id, object.name),
          );
          // Conditional writes preserve photos that another user has already replaced.
          await tx.user.updateMany({
            where: { id: { not: job.userId }, avatarUrl: { in: urls } },
            data: { avatarUrl: null },
          });
          await tx.gearItem.updateMany({
            where: { userId: { not: job.userId }, imageUrl: { in: urls } },
            data: { imageUrl: null },
          });
          await tx.trip.updateMany({
            where: { organizerId: { not: job.userId }, imageUrl: { in: urls } },
            data: { imageUrl: null },
          });
          await tx.marketplaceListing.updateMany({
            where: { sellerId: { not: job.userId }, imageUrl: { in: urls } },
            data: { imageUrl: null },
          });
          return true;
        }, { maxWait: Math.min(2_000, photoRemaining), timeout: Math.min(5_000, photoRemaining) });
      if (!prepared) return currentResult(id);
      for (const bucket of new Set(objects.map((o) => o.bucket_id))) {
        if (!(await stillOwned())) return currentResult(id);
        const { error } = await beforeDeadline(
          admin.storage
            .from(bucket)
            .remove(
              objects.filter((o) => o.bucket_id === bucket).map((o) => o.name),
            ),
          deadline,
        );
        if (error) throw new Error("storage");
      }
      if (batch === 99) throw new Error("batch_limit");
    }
    phase = "auth";
    if (!(await stillOwned())) return currentResult(id);
    const { error } = await beforeDeadline(
      admin.auth.admin.deleteUser(job.userId),
      deadline,
    );
    if (error && error.code !== "user_not_found" && error.status !== 404)
      throw new Error("auth");
    phase = "database";
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("deadline");
    const completed = await prisma.$transaction(async (tx) => {
      // Final user cascades can overlap across sellers, buyers and shared chats.
      // Serialize only this short database phase, after provider cleanup ends.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('account-delete:completion', 0))`;
      // Claim completion first to lock the row; any cleanup failure rolls it back.
      const owned = await tx.accountDeletionJob.updateMany({
        where: {
          id,
          status: "RUNNING",
          attempts: job.attempts,
          lockedUntil: { gt: new Date() },
        },
        data: { status: "COMPLETE", lockedUntil: null, lastError: null },
      });
      if (!owned.count) return false;
      // A pair of deleting sellers may also be each other's reserved buyers.
      // Lock the union in one order before deleting or releasing any listing.
      await tx.$executeRaw`
        SELECT "id" FROM "MarketplaceListing"
        WHERE "sellerId" = ${job.userId}
          OR ("reservedById" = ${job.userId} AND "status" = 'RESERVED')
        ORDER BY "id" FOR UPDATE
      `;
      await tx.marketplaceListing.deleteMany({
        where: { sellerId: job.userId },
      });
      await tx.marketplaceListing.updateMany({
        where: { reservedById: job.userId, status: "RESERVED" },
        data: { status: "ACTIVE", reservedById: null, reservedUntil: null },
      });
      await tx.user.deleteMany({ where: { id: job.userId } });
      return true;
    }, { maxWait: Math.min(2_000, remaining), timeout: Math.min(5_000, remaining) });
    return completed ? { success: true as const } : currentResult(id);
  } catch {
    const failed = await prisma.accountDeletionJob.updateMany({
      where: { id, status: "RUNNING", attempts: job.attempts },
      data: {
        status: "FAILED",
        lockedUntil: null,
        lastError: phase,
        nextAttemptAt: new Date(
          Date.now() +
            Math.min(24 * 60, 2 ** Math.min(job.attempts, 10)) * 60_000,
        ),
      },
    });
    if (!failed.count) return currentResult(id);
    console.error(
      JSON.stringify({ event: "account_deletion_retry_needed", phase }),
    );
    return unavailable(
      phase === "photos"
        ? "Could not finish removing your photos. Deletion is saved for retry; you can retry here."
        : RETRY_MESSAGE,
    );
  }
}

/** Drain fairly within the serverless budget; a slow job cannot monopolize the run. */
export async function runMaintenance(budgetMs = 45_000, jobBudgetMs = 15_000) {
  const deadline = Date.now() + budgetMs;
  const expired = await prisma.rateLimitBucket.deleteMany({
    where: { windowEnd: { lt: new Date() } },
  });
  const expiredAssistantLeases = await prisma.assistantTurnLease.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  let attempted = 0,
    completed = 0;
  while (Date.now() < deadline && attempted < 100) {
    const now = new Date();
    const jobs = await prisma.accountDeletionJob.findMany({
      where: {
        status: { not: "COMPLETE" },
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
      },
      orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
      take: Math.min(2, 100 - attempted),
      select: { id: true },
    });
    if (!jobs.length) break;
    attempted += jobs.length;
    const results = await Promise.allSettled(
      jobs.map((job) =>
        processAccountDeletion(
          job.id,
          false,
          Math.min(deadline, Date.now() + jobBudgetMs),
        ),
      ),
    );
    completed += results.filter(
      (result) => result.status === "fulfilled" && result.value.success,
    ).length;
  }
  const remaining = await prisma.accountDeletionJob.count({
    where: { status: { not: "COMPLETE" } },
  });
  return {
    attempted,
    completed,
    remaining,
    expiredBuckets: expired.count,
    expiredAssistantLeases: expiredAssistantLeases.count,
  };
}
