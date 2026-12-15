import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { cleanDatabase } from '@/test/db'
import { syncAuthUser } from '@/lib/services/users'

describe('first-time authentication profile races', () => {
  beforeEach(cleanDatabase)
  afterEach(() => vi.restoreAllMocks())
  afterAll(cleanDatabase)
  it('concurrent first syncs for the same authenticated user all succeed with one profile', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => syncAuthUser({ userId: 'concurrent-oauth', email: 'concurrent@example.com', fullName: 'Concurrent Explorer' })))
    expect(results.every(result => result.success)).toBe(true)
    expect(new Set(results.map(result => result.data?.id))).toEqual(new Set(['concurrent-oauth']))
    expect(await prisma.user.count()).toBe(1)
    expect(results.filter(result => result.created)).toHaveLength(1)
  })
  it('concurrent same-user sync with an explicit username is idempotent', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => syncAuthUser({ userId: 'explicit-oauth', email: 'explicit@example.com', username: 'crew_explorer', fullName: 'Crew Explorer' })))
    expect(results.every(result => result.success)).toBe(true)
    expect(results.map(result => result.data?.username)).toEqual(Array(4).fill('crew_explorer'))
    expect(await prisma.user.count()).toBe(1)
  })
  it('retries a real unique violation when a different account takes a generated name after the check', async () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.5)
    const originalTransaction = prisma.$transaction.bind(prisma) as (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown>
    let injected = false
    vi.spyOn(prisma, '$transaction').mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => originalTransaction(async tx => {
      const user = new Proxy(tx.user, { get(target, property) {
        if (property !== 'create') return Reflect.get(target, property)
        return async (args: Prisma.UserCreateArgs) => {
          if (!injected) {
            injected = true
            await prisma.user.create({ data: { id: 'competing-user', username: String(args.data.username), email: 'competitor@example.com' } })
          }
          return target.create(args)
        }
      } })
      return callback(new Proxy(tx, { get(target, property) { return property === 'user' ? user : Reflect.get(target, property) } }))
    })) as never)
    const result = await syncAuthUser({ userId: 'retry-oauth', email: 'retry@example.com', fullName: 'Explorer' })
    expect(injected).toBe(true)
    expect(result.success).toBe(true)
    expect(result.data?.username).toBe('explorer500000')
    expect(await prisma.user.count()).toBe(2)
  })
  it('cannot recreate a profile once account deletion intent is saved', async () => {
    await prisma.accountDeletionJob.create({ data: { userId: 'deleted-oauth', status: 'FAILED' } })
    expect((await syncAuthUser({ userId: 'deleted-oauth', email: 'deleted@example.com' })).success).toBe(false)
    expect(await prisma.user.count()).toBe(0)
  })
})
