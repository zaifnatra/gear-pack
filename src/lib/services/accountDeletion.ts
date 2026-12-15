import { prisma } from '@/lib/prisma'
import { createAdminClient } from '@/lib/supabase/admin'

const RETRY_MESSAGE = 'Account deletion could not finish. It is saved for retry; you can also retry here.'

/** Persist intent before any external deletion. Never erase an outstanding physical loan. */
export async function requestAccountDeletion(userId: string) {
  if (!createAdminClient()) return { success: false, error: 'Account deletion is not configured. Your account has not been changed.' }
  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`
      const gear = await tx.gearItem.findMany({ where: { userId }, select: { id: true }, orderBy: { id: 'asc' } })
      // Use the same gear locks as pickup, assignment and marketplace writes.
      const carried = await tx.tripGear.findMany({ where: { OR: [{ carriedById: userId }, { trip: { organizerId: userId } }] }, select: { gearId: true } })
      for (const id of [...new Set([...gear.map(g => g.id), ...carried.map(g => g.gearId)])].sort()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`marketplace:gear:${id}`}, 0))`
      }
      if (await tx.tripGear.findFirst({ where: { handedOverAt: { not: null }, returnedAt: null, OR: [{ gear: { userId } }, { carriedById: userId }, { trip: { organizerId: userId } }] }, select: { id: true } })) {
        return { error: 'Confirm outstanding borrowed gear has been returned before deleting your account. Contact support if a return cannot be resolved.' }
      }
      const job = await tx.accountDeletionJob.upsert({ where: { userId }, create: { userId }, update: {} })
      return { job }
    })
    if ('error' in result) return { success: false, error: result.error }
    return processAccountDeletion(result.job.id, true)
  } catch {
    console.error(JSON.stringify({ event: 'account_deletion_enqueue_failed' }))
    return { success: false, error: RETRY_MESSAGE }
  }
}

/** A lease survives request failures. Expired leases can be recovered by maintenance. */
export async function processAccountDeletion(id: string, immediate = false) {
  const now = new Date()
  const claimed = await prisma.accountDeletionJob.updateMany({
    where: { id, status: { not: 'COMPLETE' }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }], ...(immediate ? {} : { nextAttemptAt: { lte: now } }) },
    data: { status: 'RUNNING', lockedUntil: new Date(now.getTime() + 10 * 60_000), attempts: { increment: 1 } },
  })
  if (!claimed.count) {
    const job = await prisma.accountDeletionJob.findUnique({ where: { id }, select: { status: true } })
    return job?.status === 'COMPLETE' ? { success: true } : { success: false, error: 'Account deletion is already running. Please check again shortly.' }
  }
  const job = await prisma.accountDeletionJob.findUniqueOrThrow({ where: { id } })
  let phase = 'photos'
  try {
    const admin = createAdminClient()
    if (!admin) throw new Error('unconfigured')
    for (let batch = 0; batch < 100; batch++) {
      const objects = await prisma.$queryRaw<{ bucket_id: string; name: string }[]>`
        SELECT bucket_id, name FROM storage.objects
        WHERE owner_id = ${job.userId} AND bucket_id IN ('gear', 'avatars', 'trips')
        ORDER BY bucket_id, name LIMIT 100
      `
      if (!objects.length) break
      for (const bucket of new Set(objects.map(o => o.bucket_id))) {
        const { error } = await admin.storage.from(bucket).remove(objects.filter(o => o.bucket_id === bucket).map(o => o.name))
        if (error) throw new Error('storage')
      }
      if (batch === 99) throw new Error('batch_limit')
    }
    phase = 'auth'
    const { error } = await admin.auth.admin.deleteUser(job.userId)
    if (error && error.code !== 'user_not_found' && error.status !== 404) throw new Error('auth')
    phase = 'database'
    await prisma.$transaction(async tx => {
      await tx.marketplaceListing.deleteMany({ where: { sellerId: job.userId } })
      await tx.marketplaceListing.updateMany({ where: { reservedById: job.userId, status: 'RESERVED' }, data: { status: 'ACTIVE', reservedById: null, reservedUntil: null } })
      await tx.user.deleteMany({ where: { id: job.userId } })
      await tx.accountDeletionJob.update({ where: { id }, data: { status: 'COMPLETE', lockedUntil: null, lastError: null } })
    })
    return { success: true }
  } catch {
    // Store only a phase label. Provider responses may contain personal data.
    await prisma.accountDeletionJob.update({ where: { id }, data: { status: 'FAILED', lockedUntil: null, lastError: phase, nextAttemptAt: new Date(Date.now() + Math.min(24 * 60, 2 ** Math.min(job.attempts, 10)) * 60_000) } })
    console.error(JSON.stringify({ event: 'account_deletion_retry_needed', phase }))
    return { success: false, error: phase === 'photos' ? 'Could not finish removing your photos. Deletion is saved for retry; you can retry here.' : RETRY_MESSAGE }
  }
}

export async function runMaintenance() {
  const now = new Date()
  const jobs = await prisma.accountDeletionJob.findMany({ where: { status: { not: 'COMPLETE' }, nextAttemptAt: { lte: now }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] }, orderBy: { nextAttemptAt: 'asc' }, take: 5, select: { id: true } })
  let completed = 0
  for (const job of jobs) if ((await processAccountDeletion(job.id)).success) completed++
  const expired = await prisma.rateLimitBucket.deleteMany({ where: { windowEnd: { lt: now } } })
  return { attempted: jobs.length, completed, expiredBuckets: expired.count }
}
