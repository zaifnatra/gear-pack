import { afterAll, beforeEach, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { createReport } from '@/lib/services/moderation'
let reporter: Awaited<ReturnType<typeof createTestUser>>, owner: typeof reporter
const key = () => createHash('sha256').update(`report:${reporter.id}`).digest('hex')
const report = () => createReport(reporter.id, { targetType: 'USER', targetId: owner.id, reason: 'Spam' })
beforeEach(async () => { await cleanDatabase(); reporter = await createTestUser(); owner = await createTestUser() })
afterAll(cleanDatabase)
it('returns the same open report across more than ten retries without charging quota', async () => {
  const first = await report()
  expect(first.success).toBe(true)
  for (let attempt = 0; attempt < 15; attempt++) expect(await report()).toEqual(first)
  expect(await prisma.report.count()).toBe(1)
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: key() } })).toMatchObject({ count: 1 })
})
it('charges ten new reports and still permits an open retry after quota exhaustion', async () => {
  const first = await report()
  for (let attempt = 0; attempt < 9; attempt++) {
    const target = await createTestUser()
    expect((await createReport(reporter.id, { targetType: 'USER', targetId: target.id, reason: 'Spam' })).success).toBe(true)
  }
  const extra = await createTestUser()
  expect(await createReport(reporter.id, { targetType: 'USER', targetId: extra.id, reason: 'Spam' })).toMatchObject({ success: false, code: 'RATE_LIMITED' })
  expect(await report()).toEqual(first)
  expect(await prisma.report.count()).toBe(10)
})
it('revalidates blocked message access before returning an existing report without charging quota', async () => {
  const conversation = await prisma.conversation.create({ data: { participants: { create: [{ userId: reporter.id }, { userId: owner.id }] }, messages: { create: { senderId: owner.id, content: 'Spam' } } }, include: { messages: true } })
  const input = { targetType: 'MESSAGE' as const, targetId: conversation.messages[0].id, reason: 'Spam' }
  expect((await createReport(reporter.id, input)).success).toBe(true)
  await prisma.friendship.create({ data: { userId: owner.id, friendId: reporter.id, status: 'BLOCKED' } })
  expect(await createReport(reporter.id, input)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: key() } })).toMatchObject({ count: 1 })
})
it('denies a deleting reporter and inaccessible targets before consuming quota', async () => {
  expect(await createReport(reporter.id, { targetType: 'USER', targetId: 'missing', reason: 'Spam' })).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: key() } })).toBeNull()
  await report()
  await prisma.accountDeletionJob.create({ data: { userId: reporter.id } })
  expect(await report()).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: key() } })).toMatchObject({ count: 1 })
})
