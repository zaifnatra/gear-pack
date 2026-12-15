import { beforeEach, afterAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser, createTestCategory } from '@/test/db'
import * as messages from '@/lib/services/messages'
import * as packing from '@/lib/services/tripGear'
import { createTrip, canViewTrip } from '@/lib/services/trips'
import { createGearItem } from '@/lib/services/gear'
import { searchGlobal } from '@/lib/services/search'
import { updateProfile } from '@/lib/services/users'
import { blockUser } from '@/lib/services/moderation'

describe('end-to-end database workflows', () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>
  let friend: typeof owner
  let stranger: typeof owner
  let category: Awaited<ReturnType<typeof createTestCategory>>
  beforeEach(async () => {
    await cleanDatabase()
    owner = await createTestUser({ fullName: 'Trail Owner' })
    friend = await createTestUser({ fullName: 'Trail Friend' })
    stranger = await createTestUser({ fullName: 'Trail Stranger' })
    category = await createTestCategory()
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: friend.id, status: 'ACCEPTED' },
    })
  })
  afterAll(cleanDatabase)
  const tripInput = {
    name: 'Trail weekend',
    startDate: '2027-01-01',
    endDate: '2027-01-02',
    type: 'OVERNIGHT' as const,
    difficulty: 'MODERATE' as const,
  }
  const conversation = async () => {
    const result = await messages.createConversation(owner.id, [friend.id])
    expect(result.success).toBe(true)
    return result.data!.id
  }

  it('validates dates, names, numeric values, and preserves zero measurements', async () => {
    for (const input of [
      { ...tripInput, name: '  ' },
      { ...tripInput, startDate: 'invalid' },
      { ...tripInput, endDate: '2026-01-01' },
      { ...tripInput, distance: -1 },
    ])
      expect((await createTrip(owner.id, input)).success).toBe(false)
    const result = await createTrip(owner.id, { ...tripInput, distance: 0, elevationGain: 0 })
    expect(result.data?.distance).toBe(0)
    expect(result.data?.elevationGain).toBe(0)
    for (const weight of [NaN, Infinity, -1, 1.5])
      expect(
        (
          await createGearItem(owner.id, {
            name: 'Tent',
            categoryId: category.id,
            weightGrams: weight,
          })
        ).success,
      ).toBe(false)
    expect((await createGearItem(owner.id, { name: '  ', categoryId: category.id })).success).toBe(
      false,
    )
    expect(
      (await createGearItem(owner.id, { name: ' Tent ', categoryId: category.id, weightGrams: 0 }))
        .data?.name,
    ).toBe('Tent')
  })

  it('enforces private, friends-only, public, and participant visibility in both search and detail', async () => {
    const privateTrip = await createTrip(owner.id, { ...tripInput, visibility: 'PRIVATE' })
    const friendsTrip = await createTrip(owner.id, { ...tripInput, visibility: 'FRIENDS_ONLY' })
    const publicTrip = await createTrip(owner.id, { ...tripInput, visibility: 'PUBLIC' })
    expect(await canViewTrip(privateTrip.data!.id, friend.id)).toBe(false)
    expect(await canViewTrip(friendsTrip.data!.id, stranger.id)).toBe(false)
    expect(await canViewTrip(friendsTrip.data!.id, friend.id)).toBe(true)
    expect(await canViewTrip(publicTrip.data!.id, stranger.id)).toBe(true)
    const strangerResults = await searchGlobal('Trail', stranger.id)
    expect(
      strangerResults.results
        ?.filter((result) => result.type === 'trip')
        .map((result) => result.id),
    ).toEqual([publicTrip.data!.id])
    await prisma.participant.create({
      data: { userId: friend.id, tripId: privateTrip.data!.id, status: 'INVITED' },
    })
    expect(await canViewTrip(privateTrip.data!.id, friend.id)).toBe(true)
    expect(
      (await searchGlobal('Trail', friend.id)).results?.filter((result) => result.type === 'trip'),
    ).toHaveLength(3)
  })

  it('includes only the caller’s gear and excludes blocked profiles and their public trips', async () => {
    await createGearItem(owner.id, { name: 'Trail tent', categoryId: category.id })
    await createGearItem(friend.id, { name: 'Trail stove', categoryId: category.id })
    await createTrip(friend.id, { ...tripInput, visibility: 'PUBLIC' })
    expect(
      (await searchGlobal('Trail', owner.id)).results
        ?.filter((item) => item.type === 'gear')
        .map((item) => item.title),
    ).toEqual(['Trail tent'])
    await blockUser(owner.id, friend.id)
    const results = await searchGlobal('Trail', owner.id)
    expect(results.results?.some((item) => item.id === friend.id)).toBe(false)
    expect(results.results?.filter((item) => item.type === 'trip')).toHaveLength(0)
  })

  it('adds only owned gear, deduplicates bulk selections, toggles packed, and removes gear', async () => {
    const trip = (await createTrip(owner.id, tripInput)).data!
    const mine = (await createGearItem(owner.id, { name: 'Tent', categoryId: category.id })).data!
    const theirs = (await createGearItem(friend.id, { name: 'Stove', categoryId: category.id }))
      .data!
    expect((await packing.addGearToTrip(trip.id, theirs.id, owner.id)).success).toBe(false)
    expect(
      (await packing.addMultipleGearToTrip(trip.id, [mine.id, theirs.id], owner.id)).success,
    ).toBe(false)
    expect(
      (await packing.addMultipleGearToTrip(trip.id, [mine.id, mine.id], owner.id, true)).count,
    ).toBe(1)
    expect((await packing.addMultipleGearToTrip(trip.id, [mine.id], owner.id, true)).count).toBe(0)
    const row = (await packing.getTripGear(trip.id, owner.id)).data![0]
    expect((await packing.togglePacked(row.id, true, owner.id)).success).toBe(true)
    expect((await prisma.tripGear.findUnique({ where: { id: row.id } }))?.isPacked).toBe(true)
    expect((await packing.removeGearFromTrip(row.id, owner.id)).success).toBe(true)
    expect(await prisma.gearItem.count()).toBe(2)
  })

  it('does not duplicate gear when requests arrive simultaneously', async () => {
    const trip = (await createTrip(owner.id, tripInput)).data!
    const item = (await createGearItem(owner.id, { name: 'Tent', categoryId: category.id })).data!
    const results = await Promise.all(
      Array.from({ length: 4 }, () => packing.addMultipleGearToTrip(trip.id, [item.id], owner.id)),
    )
    expect(results.every((result) => result.success)).toBe(true)
    expect(results.reduce((sum, result) => sum + (result.count || 0), 0)).toBe(1)
    expect(await prisma.tripGear.count({ where: { tripId: trip.id } })).toBe(1)
  })

  it('preserves the other user’s block when one side unblocks', async () => {
    const { unblockUser } = await import('@/lib/services/moderation')
    await blockUser(owner.id, friend.id)
    await blockUser(friend.id, owner.id)
    await unblockUser(owner.id, friend.id)
    expect(
      await prisma.friendship.count({
        where: { userId: friend.id, friendId: owner.id, status: 'BLOCKED' },
      }),
    ).toBe(1)
  })

  it('reuses direct conversations and rejects unrelated recipients', async () => {
    const first = await conversation()
    expect(
      (await messages.createConversation(owner.id, [friend.id, friend.id, owner.id])).data?.id,
    ).toBe(first)
    expect((await messages.createConversation(owner.id, [stranger.id])).success).toBe(false)
    expect((await messages.createConversation(owner.id, [])).success).toBe(false)
  })

  it('sends, replies, edits, reacts, marks read, archives, and soft-deletes messages', async () => {
    const id = await conversation()
    await prisma.conversationParticipant.update({
      where: { userId_conversationId: { userId: friend.id, conversationId: id } },
      data: { lastReadAt: new Date('2020-01-01') },
    })
    const sent = await messages.sendMessage(id, owner.id, ' Hello ')
    expect(sent.data?.content).toBe('Hello')
    expect((await messages.getUnreadMessageCount(friend.id)).count).toBe(1)
    const reply = await messages.sendMessage(id, friend.id, 'Reply', sent.data!.id)
    expect(reply.data?.replyTo?.id).toBe(sent.data!.id)
    expect((await messages.editMessage(sent.data!.id, owner.id, 'Updated')).success).toBe(true)
    expect((await messages.editMessage(sent.data!.id, friend.id, 'Wrong')).success).toBe(false)
    expect((await messages.reactToMessage(sent.data!.id, friend.id, '👍')).success).toBe(true)
    expect(await prisma.reaction.count()).toBe(1)
    await messages.reactToMessage(sent.data!.id, friend.id, '👍')
    expect(await prisma.reaction.count()).toBe(0)
    await messages.markAsRead(id, owner.id)
    expect((await messages.getUnreadMessageCount(owner.id)).count).toBe(0)
    await messages.archiveConversation(id, owner.id)
    expect((await messages.getConversations(owner.id)).data).toHaveLength(0)
    await messages.sendMessage(id, friend.id, 'New message')
    expect((await messages.getConversations(owner.id)).data).toHaveLength(1)
    await messages.deleteMessage(sent.data!.id, owner.id)
    expect((await messages.editMessage(sent.data!.id, owner.id, 'Resurrect')).success).toBe(false)
    expect(
      (await prisma.message.findUnique({ where: { id: sent.data!.id } }))?.deletedAt,
    ).not.toBeNull()
  })

  it('rejects non-members and cross-conversation replies without leaving orphan messages', async () => {
    const id = await conversation()
    const other = await prisma.conversation.create({
      data: {
        participants: { create: { userId: owner.id } },
        messages: { create: { senderId: owner.id, content: 'Other chat' } },
      },
      include: { messages: true },
    })
    expect((await messages.sendMessage(id, stranger.id, 'Intrusion')).success).toBe(false)
    expect((await messages.sendMessage(id, owner.id, '  ')).success).toBe(false)
    expect((await messages.sendMessage(id, owner.id, 'Reply', other.messages[0].id)).success).toBe(
      false,
    )
    expect((await messages.reactToMessage(other.messages[0].id, friend.id, '👍')).success).toBe(
      false,
    )
    expect(await prisma.message.count({ where: { conversationId: id } })).toBe(0)
  })

  it('paginates messages without duplicates and rejects cursors from another conversation', async () => {
    const id = await conversation()
    for (let i = 0; i < 5; i++) await messages.sendMessage(id, owner.id, `Message ${i}`)
    const first = await messages.getMessages(id, undefined, 2)
    const second = await messages.getMessages(id, first.nextCursor!, 2)
    expect(new Set([...first.data, ...second.data].map((item) => item.id)).size).toBe(4)
    const other = await prisma.conversation.create({
      data: { messages: { create: { senderId: owner.id, content: 'Other' } } },
      include: { messages: true },
    })
    expect((await messages.getMessages(id, other.messages[0].id)).success).toBe(false)
  })

  it('partial profile updates preserve fields that were not submitted', async () => {
    await prisma.user.update({
      where: { id: owner.id },
      data: { bio: 'My bio', avatarUrl: 'https://example.com/photo.jpg', location: 'Toronto' },
    })
    const result = await updateProfile(owner.id, { fullName: 'Updated name' })
    expect(result.data?.bio).toBe('My bio')
    expect(result.data?.avatarUrl).toBe('https://example.com/photo.jpg')
    expect(result.data?.location).toBe('Toronto')
    expect((await updateProfile(owner.id, { bio: '' })).data?.bio).toBeNull()
  })
})
