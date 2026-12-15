import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import * as chat from '@/lib/services/messages'
import { blockUser } from '@/lib/services/moderation'
const gate = vi.hoisted(() => vi.fn())
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: gate }))
let owner: Awaited<ReturnType<typeof createTestUser>>, friend: typeof owner, id: string
beforeEach(async () => {
  await cleanDatabase(); gate.mockReset(); gate.mockResolvedValue({ allowed: true })
  owner = await createTestUser(); friend = await createTestUser()
  await prisma.friendship.create({ data: { userId: owner.id, friendId: friend.id, status: 'ACCEPTED' } })
  id = (await chat.createConversation(owner.id, [friend.id])).data!.id
})
afterEach(() => vi.restoreAllMocks())
afterAll(cleanDatabase)
it('does not deliver a request whose direct peer blocks it after the preliminary access check', async () => {
  gate.mockImplementationOnce(async () => { expect((await blockUser(friend.id, owner.id)).success).toBe(true); return { allowed: true } })
  expect((await chat.sendMessage(id, owner.id, 'Queued private text')).success).toBe(false)
  expect(await prisma.message.count()).toBe(0)
})
it('does not deliver after the sender leaves a trip while waiting to send', async () => {
  const trip = await prisma.trip.create({ data: { organizerId: owner.id, name: 'Camp', startDate: new Date(), participants: { create: [{ userId: owner.id, status: 'ACCEPTED', role: 'ORGANIZER' }, { userId: friend.id, status: 'ACCEPTED' }] } } })
  const conversation = await chat.getOrCreateTripConversation(trip.id, owner.id)
  gate.mockImplementationOnce(async () => { await prisma.participant.delete({ where: { userId_tripId: { userId: friend.id, tripId: trip.id } } }); return { allowed: true } })
  expect((await chat.sendMessage(conversation.conversationId!, friend.id, 'After departure')).success).toBe(false)
  expect(await prisma.message.count()).toBe(0)
})
it('does not create a group after a friendship changes between precheck and transaction', async () => {
  const other = await createTestUser()
  await prisma.friendship.create({ data: { userId: owner.id, friendId: other.id, status: 'ACCEPTED' } })
  const original = prisma.$transaction.bind(prisma) as (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown>
  vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    await blockUser(friend.id, owner.id)
    return original(callback)
  }) as never)
  expect((await chat.createConversation(owner.id, [friend.id, other.id], 'Crew')).success).toBe(false)
  expect(await prisma.conversation.count()).toBe(1)
})
it('preserves the tombstone when a delete occurs after the editor loaded the message', async () => {
  const message = (await chat.sendMessage(id, owner.id, 'Original private text')).data!
  const read = prisma.message.findUnique.bind(prisma.message)
  vi.spyOn(prisma.message, 'findUnique').mockImplementationOnce((async args => {
    const snapshot = await read(args)
    expect((await chat.deleteMessage(message.id, owner.id)).success).toBe(true)
    return snapshot
  }) as typeof prisma.message.findUnique)
  expect((await chat.editMessage(message.id, owner.id, 'Resurrected private text')).success).toBe(false)
  expect(await prisma.message.findUnique({ where: { id: message.id } })).toMatchObject({ content: 'This message was deleted', deletedAt: expect.any(Date) })
})
it('rejects a reply deleted after its initial validation', async () => {
  const parent = (await chat.sendMessage(id, friend.id, 'Meet here')).data!
  gate.mockImplementationOnce(async () => { await chat.deleteMessage(parent.id, friend.id); return { allowed: true } })
  expect((await chat.sendMessage(id, owner.id, 'On my way', parent.id)).success).toBe(false)
  expect(await prisma.message.count()).toBe(1)
})
it('does not add messages or conversations to accounts pending deletion', async () => {
  gate.mockImplementationOnce(async () => { await prisma.accountDeletionJob.create({ data: { userId: friend.id } }); return { allowed: true } })
  expect((await chat.sendMessage(id, owner.id, 'After deletion intent')).success).toBe(false)
  expect((await chat.createConversation(owner.id, [friend.id])).success).toBe(false)
  expect(await chat.isConversationParticipant(id, friend.id)).toBe(false)
  expect(await prisma.message.count()).toBe(0)
})
