import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { Client } from 'pg'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { getConversationPage, getConversations, getConversation, getUnreadMessageCount, getAuthorizedMessages, getMessage } from '@/lib/services/messages'
import { syncMessages } from '@/lib/services/message-sync'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
async function inbox() {
  const viewer = await createTestUser(), other = await createTestUser()
  const conversation = await prisma.conversation.create({ data: {
    participants: { create: [viewer.id, other.id].map(userId => ({ userId })) },
    messages: { create: { senderId: other.id, content: 'Private conversation' } },
  } })
  const message = await prisma.message.findFirstOrThrow({ where: { conversationId: conversation.id } })
  return { viewer, other, conversation, message }
}
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies every inbox reader for %s caller intent', async status => {
  const { viewer, conversation, message } = await inbox()
  await prisma.accountDeletionJob.create({ data: { userId: viewer.id, status } })
  for (const result of await Promise.all([getConversationPage(viewer.id), getConversations(viewer.id), getConversation(viewer.id, conversation.id), getUnreadMessageCount(viewer.id), getAuthorizedMessages(conversation.id, viewer.id), syncMessages(conversation.id, viewer.id), getMessage(message.id, viewer.id)])) {
    expect(result).toMatchObject({ success: false, code: 'FORBIDDEN' })
  }
})
it('excludes deleting DMs before the page limit and retains valid continuation', async () => {
  const { viewer, other, conversation } = await inbox()
  await prisma.accountDeletionJob.create({ data: { userId: other.id, status: 'FAILED' } })
  const validOther = await createTestUser()
  const valid = []
  for (let i = 0; i < 31; i++) valid.push(await prisma.conversation.create({ data: { updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)), participants: { create: [viewer.id, validOther.id].map(userId => ({ userId })) } } }))
  await prisma.conversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date('2027-01-01') } })
  const page = await getConversations(viewer.id)
  expect(page.data).toHaveLength(30); expect(page.data?.some(row => row.id === conversation.id)).toBe(false)
  expect(page.nextCursor).toBeTruthy()
  const second = await getConversations(viewer.id, page.nextCursor!)
  expect(second.data?.map(row => row.id)).toEqual([valid[0].id]); expect(second.nextCursor).toBeNull()
  const web = await getConversationPage(viewer.id)
  expect(web.data).toHaveLength(30); expect(web.data?.some(row => row.id === conversation.id)).toBe(false)
  expect((await getConversation(viewer.id, conversation.id)).success).toBe(false)
  expect(await getAuthorizedMessages(conversation.id, viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await syncMessages(conversation.id, viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect(await getUnreadMessageCount(viewer.id)).toMatchObject({ success: true, count: 0 })
})
it('omits deleting group roster identities and preserves group history', async () => {
  const { viewer, other, conversation } = await inbox()
  await prisma.conversation.update({ where: { id: conversation.id }, data: { isGroup: true, name: 'Crew' } })
  await prisma.accountDeletionJob.create({ data: { userId: other.id, status: 'FAILED' } })
  const page = await getConversations(viewer.id)
  expect(page.data?.[0].participants.map(person => person.userId)).toEqual([viewer.id])
  expect((await getAuthorizedMessages(conversation.id, viewer.id)).data?.[0].content).toBe('Private conversation')
  expect((await syncMessages(conversation.id, viewer.id)).success).toBe(true)
})

it('keeps eligibility and roster in one snapshot when deletion commits during a page', async () => {
  const { viewer, other } = await inbox()
  const original = Client.prototype.query
  let reached!: () => void, resume!: () => void
  const paused = new Promise<void>(resolve => { reached = resolve })
  const released = new Promise<void>(resolve => { resume = resolve })
  let intercepted = false
  const query = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...args: unknown[]) {
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text
    const result = Reflect.apply(original, this, args)
    if (!intercepted && text?.includes('SELECT c.id FROM "Conversation"')) {
      intercepted = true
      return Promise.resolve(result).then(async value => { reached(); await released; return value })
    }
    return result
  } as typeof original)
  let reading: ReturnType<typeof getConversations> | undefined
  try {
    reading = getConversations(viewer.id)
    await paused
    await prisma.accountDeletionJob.create({ data: { userId: other.id, status: 'FAILED' } })
    resume()
    expect((await reading).data?.[0].participants.map(person => person.userId).sort()).toEqual([viewer.id, other.id].sort())
    expect((await getConversations(viewer.id)).data).toEqual([])
  } finally { resume(); await reading; query.mockRestore() }
})

it('denies single-message DM reads for deleting peers and preserves active reads', async () => {
  const { viewer, other, message } = await inbox()
  expect(await getMessage(message.id, viewer.id)).toMatchObject({ success: true, data: { content: 'Private conversation' } })
  await prisma.accountDeletionJob.create({ data: { userId: other.id, status: 'FAILED' } })
  expect(await getMessage(message.id, viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
})
it('reads a single message from the access snapshot when a block commits', async () => {
  const { viewer, other, message } = await inbox()
  const original = Client.prototype.query
  let reached!: () => void, resume!: () => void
  const paused = new Promise<void>(resolve => { reached = resolve })
  const released = new Promise<void>(resolve => { resume = resolve })
  let intercepted = false
  const query = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...args: unknown[]) {
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text
    const result = Reflect.apply(original, this, args)
    if (!intercepted && text?.includes('SELECT c.id FROM "Conversation"')) {
      intercepted = true
      return Promise.resolve(result).then(async value => { reached(); await released; return value })
    }
    return result
  } as typeof original)
  let reading: ReturnType<typeof getMessage> | undefined
  try {
    reading = getMessage(message.id, viewer.id)
    await paused
    await prisma.friendship.create({ data: { userId: other.id, friendId: viewer.id, status: 'BLOCKED' } })
    await prisma.message.update({ where: { id: message.id }, data: { content: 'Changed after block' } })
    resume()
    expect((await reading).data?.content).toBe('Private conversation')
    expect(await getMessage(message.id, viewer.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  } finally { resume(); await reading; query.mockRestore() }
})
