import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase } from '@/test/db'
import { checkRateLimit } from '@/lib/rate-limit'

describe('shared rate limits', () => {
  beforeEach(cleanDatabase)
  afterEach(() => vi.restoreAllMocks())
  afterAll(cleanDatabase)
  it('admits exactly the quota under concurrent requests and stores only a hash', async () => {
    const key = 'login:private-address'
    const results = await Promise.all(Array.from({ length: 12 }, () => checkRateLimit(key, 3, 60_000)))
    expect(results.filter(r => r.allowed)).toHaveLength(3)
    expect(await prisma.rateLimitBucket.findMany()).toMatchObject([{ key: createHash('sha256').update(key).digest('hex'), count: 4 }])
  })
  it('resets expired windows and isolates action keys', async () => {
    expect((await checkRateLimit('one', 1, 60_000)).allowed).toBe(true)
    expect((await checkRateLimit('one', 1, 60_000)).allowed).toBe(false)
    expect((await checkRateLimit('two', 1, 60_000)).allowed).toBe(true)
    await prisma.rateLimitBucket.updateMany({ data: { windowEnd: new Date(0) } })
    expect((await checkRateLimit('one', 1, 60_000)).allowed).toBe(true)
  })
  it('fails closed without logging database error data', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('credential-secret'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await checkRateLimit('private', 1, 1000)).allowed).toBe(false)
    expect(log).toHaveBeenCalledWith('{"event":"rate_limit_unavailable"}')
  })
})
