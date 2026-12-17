import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

/** Atomic fixed-window limits shared by every application instance. */
export async function checkRateLimit(key: string, maxCount: number, windowMs: number, db: Pick<Prisma.TransactionClient, '$queryRaw'> = prisma): Promise<{ allowed: boolean }> {
  if (!Number.isInteger(maxCount) || maxCount < 1 || !Number.isFinite(windowMs) || windowMs <= 0) throw new Error('Invalid rate limit configuration')
  const storageKey = createHash('sha256').update(key).digest('hex')
  const now = new Date()
  const windowEnd = new Date(now.getTime() + windowMs)
  try {
    const rows = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitBucket" ("key", "count", "windowEnd") VALUES (${storageKey}, 1, ${windowEnd})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitBucket"."windowEnd" <= ${now} THEN 1 ELSE LEAST("RateLimitBucket"."count" + 1, ${maxCount + 1}) END,
        "windowEnd" = CASE WHEN "RateLimitBucket"."windowEnd" <= ${now} THEN ${windowEnd} ELSE "RateLimitBucket"."windowEnd" END
      RETURNING "count"
    `
    return { allowed: rows[0]?.count <= maxCount }
  } catch {
    console.error(JSON.stringify({ event: 'rate_limit_unavailable' }))
    return { allowed: false }
  }
}
