import { afterAll, beforeEach, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestCategory, createTestUser } from '@/test/db'
import { createListing, reserveListing } from '@/lib/services/marketplace'
let actor: Awaited<ReturnType<typeof createTestUser>>, buyer: typeof actor, gear: Awaited<ReturnType<typeof prisma.gearItem.create>>
const input = () => ({ gearId: gear.id, title: 'Trail tent', description: 'Good tent', priceCents: 100, currency: 'CAD' as const, pickupArea: 'Toronto' })
const key = () => createHash('sha256').update(`listing-write:${actor.id}`).digest('hex')
const bucket = () => prisma.rateLimitBucket.findUnique({ where: { key: key() } })
beforeEach(async () => { await cleanDatabase(); actor = await createTestUser(); buyer = await createTestUser(); const category = await createTestCategory(); gear = await prisma.gearItem.create({ data: { userId: actor.id, categoryId: category.id, name: 'Tent', condition: 'GOOD' } }) })
afterAll(cleanDatabase)
it('recovers fifteen identical concurrent publications with one listing and quota charge', async () => {
  const results = await Promise.all(Array.from({ length: 15 }, () => createListing(actor.id, input())))
  expect(results.every(result => result.success)).toBe(true)
  expect(new Set(results.map(result => result.success ? result.data.id : null)).size).toBe(1)
  expect(await prisma.marketplaceListing.count()).toBe(1); expect(await bucket()).toMatchObject({ count: 1 })
})
it('recovers an exact active snapshot after quota exhaustion without changing its timestamps', async () => {
  const first = await createListing(actor.id, input()); expect(first.success).toBe(true)
  await prisma.rateLimitBucket.update({ where: { key: key() }, data: { count: 30 } })
  expect(await createListing(actor.id, input())).toEqual(first)
  const other = await prisma.gearItem.create({ data: { userId: actor.id, categoryId: gear.categoryId, name: 'Other', condition: 'GOOD' } })
  expect(await createListing(actor.id, { ...input(), gearId: other.id })).toMatchObject({ success: false, code: 'RATE_LIMITED' })
})
it.each([{ title: 'Other tent' }, { description: 'Other description' }, { priceCents: 200 }, { pickupArea: 'Ottawa' }])('keeps changed publication input as a conflict: %j', async patch => {
  await createListing(actor.id, input())
  expect(await createListing(actor.id, { ...input(), ...patch })).toMatchObject({ success: false, code: 'CONFLICT' })
  expect(await bucket()).toMatchObject({ count: 1 })
})
it('does not recover a changed gear snapshot or reserved listing as a new publication', async () => {
  const first = await createListing(actor.id, input()); if (!first.success) throw new Error('Expected listing')
  await prisma.gearItem.update({ where: { id: gear.id }, data: { brand: 'Changed' } })
  expect(await createListing(actor.id, input())).toMatchObject({ success: false, code: 'CONFLICT' })
  await prisma.gearItem.update({ where: { id: gear.id }, data: { brand: null } })
  expect((await reserveListing(buyer.id, first.data.id)).success).toBe(true)
  expect(await createListing(actor.id, input())).toMatchObject({ success: false, code: 'CONFLICT' })
  expect(await bucket()).toMatchObject({ count: 1 })
})
it('revalidates ownership and deletion before recovering an existing listing without charging quota', async () => {
  await createListing(actor.id, input())
  expect((await createListing(buyer.id, input())).success).toBe(false)
  await prisma.accountDeletionJob.create({ data: { userId: actor.id } })
  expect((await createListing(actor.id, input())).success).toBe(false)
  expect(await bucket()).toMatchObject({ count: 1 })
})
it('reactivates withdrawn gear as a new publication with a fresh snapshot and quota charge', async () => {
  const first = await createListing(actor.id, input()); if (!first.success) throw new Error('Expected listing')
  await prisma.marketplaceListing.update({ where: { id: first.data.id }, data: { status: 'WITHDRAWN' } })
  expect(await createListing(actor.id, { ...input(), priceCents: 200 })).toMatchObject({ success: true, data: { id: first.data.id, priceCents: 200 } })
  expect(await bucket()).toMatchObject({ count: 2 })
})
