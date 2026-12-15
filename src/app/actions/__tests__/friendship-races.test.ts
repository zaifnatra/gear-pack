import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { sendFriendRequest, respondToFriendRequest, cancelFriendRequest, getPendingRequests } from '@/lib/services/social'
import { blockUser, unblockUser } from '@/lib/services/moderation'
import { getNotifications } from '@/lib/services/notifications'

describe('friendship and blocking races', () => {
  beforeEach(cleanDatabase)
  afterAll(cleanDatabase)
  it('serializes opposite-direction simultaneous requests into one actionable request', async () => {
    const first = await createTestUser(); const second = await createTestUser()
    const results = await Promise.all([sendFriendRequest(first.id, second.id), sendFriendRequest(second.id, first.id)])
    expect(results.filter(result => result.success)).toHaveLength(1)
    expect(await prisma.friendship.count()).toBe(1)
    expect(await prisma.notification.count({ where: { type: 'FRIEND_REQUEST', isRead: false } })).toBe(1)
  })
  it('a simultaneous reverse block leaves no pending request or unread request notification', async () => {
    for (let index = 0; index < 6; index++) {
      const sender = await createTestUser(); const recipient = await createTestUser()
      await Promise.all([sendFriendRequest(sender.id, recipient.id), blockUser(recipient.id, sender.id)])
      const edges = await prisma.friendship.findMany({ where: { OR: [{ userId: sender.id, friendId: recipient.id }, { userId: recipient.id, friendId: sender.id }] } })
      expect(edges).toHaveLength(1); expect(edges[0]).toMatchObject({ userId: recipient.id, status: 'BLOCKED' })
      expect((await getPendingRequests(recipient.id)).data).toEqual([])
      expect((await getNotifications(recipient.id)).data?.filter(note => !note.isRead && note.type === 'FRIEND_REQUEST')).toEqual([])
    }
  })
  it('blocking clears only the removed request’s notification and keeps unrelated requests unread', async () => {
    const sender = await createTestUser(); const recipient = await createTestUser(); const other = await createTestUser()
    await sendFriendRequest(sender.id, recipient.id); await sendFriendRequest(other.id, recipient.id)
    const removed = await prisma.friendship.findFirstOrThrow({ where: { userId: sender.id, friendId: recipient.id } })
    await blockUser(recipient.id, sender.id)
    expect(await prisma.notification.findFirst({ where: { sourceId: removed.id } })).toMatchObject({ isRead: true })
    expect((await getPendingRequests(recipient.id)).data?.map(request => request.userId)).toEqual([other.id])
    expect(await prisma.notification.count({ where: { userId: recipient.id, isRead: false } })).toBe(1)
  })
  it('a simultaneous accept and block cannot leave an accepted friendship beside the block', async () => {
    const sender = await createTestUser(); const recipient = await createTestUser()
    await sendFriendRequest(sender.id, recipient.id)
    const request = await prisma.friendship.findFirstOrThrow({ where: { userId: sender.id, friendId: recipient.id } })
    await Promise.all([respondToFriendRequest(request.id, 'ACCEPTED'), blockUser(recipient.id, sender.id)])
    expect(await prisma.friendship.findMany()).toMatchObject([{ userId: recipient.id, status: 'BLOCKED' }])
    expect(await prisma.notification.count({ where: { type: 'FRIEND_REQUEST', isRead: false } })).toBe(0)
  })
  it('cancel and accept cannot both succeed and erase a newly accepted friendship', async () => {
    const sender = await createTestUser(); const recipient = await createTestUser()
    await sendFriendRequest(sender.id, recipient.id)
    const request = await prisma.friendship.findFirstOrThrow({ where: { userId: sender.id, friendId: recipient.id } })
    const [accepted, cancelled] = await Promise.all([respondToFriendRequest(request.id, 'ACCEPTED'), cancelFriendRequest(request.id, sender.id)])
    expect(Number(accepted.success) + Number(cancelled.success)).toBe(1)
    const current = await prisma.friendship.findUnique({ where: { id: request.id } })
    if (accepted.success) expect(current?.status).toBe('ACCEPTED'); else expect(current).toBeNull()
  })
  it('unblocking one side preserves the other side’s block while a new request is attempted', async () => {
    const first = await createTestUser(); const second = await createTestUser()
    await blockUser(first.id, second.id); await blockUser(second.id, first.id)
    await Promise.all([unblockUser(first.id, second.id), sendFriendRequest(first.id, second.id)])
    expect(await prisma.friendship.findMany()).toMatchObject([{ userId: second.id, friendId: first.id, status: 'BLOCKED' }])
  })
})
