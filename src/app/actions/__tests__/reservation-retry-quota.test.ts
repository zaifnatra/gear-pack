import { afterAll, beforeEach, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestCategory, createTestUser } from '@/test/db'
import { createListing, reserveListing } from '@/lib/services/marketplace'
let seller: Awaited<ReturnType<typeof createTestUser>>, buyer: typeof seller, category: Awaited<ReturnType<typeof createTestCategory>>
const quotaKey = () => createHash('sha256').update(`listing-reserve:${buyer.id}`).digest('hex')
async function listing() {
  const gear = await prisma.gearItem.create({ data: { userId: seller.id, categoryId: category.id, name: 'Trail tent' } })
  const result = await createListing(seller.id, { gearId: gear.id, description: 'Good tent for pickup.', priceCents: 10000, currency: 'CAD', pickupArea: 'Toronto' })
  if (!result.success || !result.data) throw new Error('Fixture listing failed')
  return result.data.id
}
beforeEach(async () => { await cleanDatabase(); seller = await createTestUser(); buyer = await createTestUser(); category = await createTestCategory() })
afterAll(cleanDatabase)
it('returns the same reservation through concurrent and repeated retries without extending or charging again', async () => {
  const id = await listing()
  const results = await Promise.all(Array.from({ length: 8 }, () => reserveListing(buyer.id, id)))
  expect(results.every(result => result.success)).toBe(true)
  const first = results[0].data!
  for (let retry = 0; retry < 35; retry++) expect(await reserveListing(buyer.id, id)).toMatchObject({ success: true, data: { conversationId: first.conversationId, listing: { reservedUntil: first.listing.reservedUntil } } })
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: quotaKey() } })).toMatchObject({ count: 1 })
  expect(await prisma.notification.count({ where: { userId: seller.id } })).toBe(1)
  expect(await prisma.conversation.count()).toBe(1)
})
it('enforces the new reservation limit while allowing the existing hold to recover', async () => {
  const id = await listing(), other = await listing()
  const first = await reserveListing(buyer.id, id)
  expect(first.success).toBe(true)
  await prisma.rateLimitBucket.update({ where: { key: quotaKey() }, data: { count: 30 } })
  expect(await reserveListing(buyer.id, other)).toMatchObject({ success: false, code: 'RATE_LIMITED' })
  expect(await reserveListing(buyer.id, id)).toMatchObject({ success: true, data: { conversationId: first.data!.conversationId } })
  expect(await prisma.marketplaceListing.findUnique({ where: { id: other } })).toMatchObject({ status: 'ACTIVE' })
})
it('rejects invalid and inaccessible requests without consuming reservation quota', async () => {
  const id = await listing()
  expect((await reserveListing(buyer.id, 'invalid')).success).toBe(false)
  await prisma.friendship.create({ data: { userId: buyer.id, friendId: seller.id, status: 'BLOCKED' } })
  expect((await reserveListing(buyer.id, id)).success).toBe(false)
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: quotaKey() } })).toBeNull()
})
it('charges a new hold after expiry while preserving its conversation', async () => {
  const id = await listing(), first = await reserveListing(buyer.id, id)
  await prisma.marketplaceListing.update({ where: { id }, data: { createdAt: new Date(Date.now() - 2000), reservedUntil: new Date(Date.now() - 1000) } })
  expect(await reserveListing(buyer.id, id)).toMatchObject({ success: true, data: { conversationId: first.data!.conversationId } })
  expect(await prisma.rateLimitBucket.findUnique({ where: { key: quotaKey() } })).toMatchObject({ count: 2 })
})
