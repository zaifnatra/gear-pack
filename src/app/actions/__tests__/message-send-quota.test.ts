import { afterAll, beforeEach, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { sendMessage } from '@/lib/services/messages'
let actor: Awaited<ReturnType<typeof createTestUser>>, peer: typeof actor, conversationId: string
const key = () => createHash('sha256').update(`msg:${actor.id}`).digest('hex')
const bucket = () => prisma.rateLimitBucket.findUnique({ where: { key: key() } })
const send = () => sendMessage(conversationId, actor.id, 'Draft', undefined, 'same-delivery')
beforeEach(async () => {
  await cleanDatabase(); actor = await createTestUser(); peer = await createTestUser()
  conversationId = (await prisma.conversation.create({ data: { participants: { create: [{ userId: actor.id }, { userId: peer.id }] } } })).id
})
afterAll(cleanDatabase)
it('charges fifteen concurrent retries once and returns one persisted message', async () => {
  const results = await Promise.all(Array.from({ length: 15 }, send))
  expect(results.every(result => result.success)).toBe(true)
  expect(new Set(results.map(result => 'data' in result ? result.data?.id : null)).size).toBe(1)
  expect(await prisma.message.count()).toBe(1)
  expect(await bucket()).toMatchObject({ count: 1 })
})
it('allows all same-delivery retries at the last quota slot then denies a new send', async () => {
  await prisma.rateLimitBucket.create({ data: { key: key(), count: 59, windowEnd: new Date(Date.now() + 60000) } })
  expect((await Promise.all(Array.from({ length: 15 }, send))).every(result => result.success)).toBe(true)
  expect(await bucket()).toMatchObject({ count: 60 })
  expect(await sendMessage(conversationId, actor.id, 'New draft', undefined, 'new-delivery')).toMatchObject({ success: false, code: 'RATE_LIMITED' })
  expect(await send()).toMatchObject({ success: true })
  expect(await prisma.message.count()).toBe(1)
})
it('rejects invalid replies and changed delivery payload without charging quota', async () => {
  expect(await sendMessage(conversationId, actor.id, 'Draft', 'missing-reply', 'reply-delivery')).toMatchObject({ success: false, code: 'BAD_REQUEST' })
  expect(await bucket()).toBeNull()
  await send()
  expect(await sendMessage(conversationId, actor.id, 'Changed', undefined, 'same-delivery')).toMatchObject({ success: false, code: 'CONFLICT' })
  expect(await bucket()).toMatchObject({ count: 1 })
})
it.each(['blocked', 'deleting'] as const)('rechecks %s access before returning a persisted retry', async mode => {
  await send()
  if (mode === 'blocked') await prisma.friendship.create({ data: { userId: peer.id, friendId: actor.id, status: 'BLOCKED' } })
  else await prisma.accountDeletionJob.create({ data: { userId: actor.id } })
  expect(await send()).toMatchObject({ success: false })
  expect(await bucket()).toMatchObject({ count: 1 })
  expect(await prisma.message.count()).toBe(1)
})
