import { beforeEach, afterEach, afterAll, describe, it, expect, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser, createTestCategory } from '@/test/db'
import { discardGearUploads, gearUploadUrl } from '@/lib/services/gear-uploads'
import { createGearItem, updateGearItem } from '@/lib/services/gear'
import { updateTripImage } from '@/lib/services/trips'
import { updateProfile } from '@/lib/services/users'

// Real metadata reads and advisory locks; only the external Storage provider is stubbed.
describe('gear image cleanup and reference races', () => {
  let user: Awaited<ReturnType<typeof createTestUser>>
  let category: Awaited<ReturnType<typeof createTestCategory>>
  let path: string
  let url: string
  beforeEach(async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://gear-test.supabase.co')
    await cleanDatabase()
    await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS storage')
    await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS storage.objects (bucket_id text NOT NULL, name text NOT NULL, owner_id text, PRIMARY KEY(bucket_id, name))')
    user = await createTestUser()
    category = await createTestCategory()
    path = `${user.id}/00000000-0000-4000-8000-000000000001.png`
    url = gearUploadUrl(path)
    await prisma.$executeRaw`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('gear',${path},${user.id})`
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(cleanDatabase)
  const input = () => ({ name: 'Trail tent', categoryId: category.id, imageUrl: url })
  it('rejects other owners, traversal, non-UUID filenames and oversized batches before provider calls', async () => {
    const remove = vi.fn()
    for (const paths of [['other/00000000-0000-4000-8000-000000000001.png'], [`${user.id}/../evil.png`], [`${user.id}/old.png`], Array(21).fill(path)]) {
      expect((await discardGearUploads(user.id, paths, remove)).success).toBe(false)
    }
    expect(remove).not.toHaveBeenCalled()
  })
  it('saves first, then skips cleanup of a persisted gear reference', async () => {
    expect((await createGearItem(user.id, input())).success).toBe(true)
    const remove = vi.fn()
    expect((await discardGearUploads(user.id, [path], remove)).success).toBe(true)
    expect(remove).not.toHaveBeenCalled()
    expect(await prisma.discardedUpload.count()).toBe(0)
  })
  it('records durable intent before provider work so an eventual delete cannot race a save', async () => {
    const remove = vi.fn(async () => {
      expect(await prisma.discardedUpload.count()).toBe(1)
      expect((await createGearItem(user.id, input())).success).toBe(false)
      return { error: new Error('Provider timeout; delete could still finish') }
    })
    expect((await discardGearUploads(user.id, [path, path], remove)).success).toBe(false)
    expect(remove).toHaveBeenCalledExactlyOnceWith([path])
    expect((await createGearItem(user.id, input())).success).toBe(false)
    expect(await prisma.gearItem.count()).toBe(0)
    expect((await discardGearUploads(user.id, [path], async () => ({ error: null }))).success).toBe(true)
  })
  it('never writes intents or invokes removal for nonexistent or unowned metadata', async () => {
    await prisma.$executeRaw`UPDATE storage.objects SET owner_id = 'other' WHERE bucket_id = 'gear' AND name = ${path}`
    const remove = vi.fn()
    expect((await discardGearUploads(user.id, [path], remove)).success).toBe(true)
    expect(remove).not.toHaveBeenCalled()
    expect(await prisma.discardedUpload.count()).toBe(0)
    expect((await createGearItem(user.id, input())).success).toBe(false)
  })
  it('rejects foreign, malformed and missing own images on both create and update', async () => {
    const gear = await prisma.gearItem.create({ data: { userId: user.id, categoryId: category.id, name: 'Old tent' } })
    for (const imageUrl of [url + '?cache=1', gearUploadUrl(`other/${path.split('/')[1]}`), gearUploadUrl(`${user.id}/00000000-0000-4000-8000-000000000002.png`)]) {
      expect((await createGearItem(user.id, { ...input(), imageUrl })).success).toBe(false)
      expect((await updateGearItem(gear.id, user.id, { ...input(), imageUrl })).success).toBe(false)
    }
    expect((await createGearItem(user.id, { ...input(), imageUrl: 'https://example.com/photo.png' })).success).toBe(true)
  })
  it('preserves an unchanged legacy image while editing unrelated gear fields', async () => {
    const legacyUrl = gearUploadUrl(`${user.id}/old-photo.png`)
    const gear = await prisma.gearItem.create({ data: { userId: user.id, categoryId: category.id, name: 'Old tent', imageUrl: legacyUrl } })
    const result = await updateGearItem(gear.id, user.id, { ...input(), name: 'Renamed tent', imageUrl: legacyUrl })
    expect(result.success).toBe(true)
    expect(result.data?.imageUrl).toBe(legacyUrl)
  })
  it('protects saved trip, avatar and marketplace snapshot references independently', async () => {
    const remove = vi.fn()
    const trip = await prisma.trip.create({ data: { name: 'Crew trip', organizerId: user.id, startDate: new Date(), imageUrl: url } })
    await discardGearUploads(user.id, [path], remove)
    expect(remove).not.toHaveBeenCalled()
    await prisma.trip.update({ where: { id: trip.id }, data: { imageUrl: null } })
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: url } })
    await discardGearUploads(user.id, [path], remove)
    expect(remove).not.toHaveBeenCalled()
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } })
    await prisma.marketplaceListing.create({ data: { sellerId: user.id, title: 'Old tent', description: 'Snapshot', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto', condition: 'GOOD', categoryName: 'Shelter', imageUrl: url, status: 'WITHDRAWN' } })
    await discardGearUploads(user.id, [path], remove)
    expect(remove).not.toHaveBeenCalled()
    expect(await prisma.discardedUpload.count()).toBe(0)
  })
  it('preserves own gear bucket reuse for trips and profiles but rejects discarded paths', async () => {
    const trip = await prisma.trip.create({ data: { name: 'Crew trip', organizerId: user.id, startDate: new Date() } })
    expect((await updateTripImage(trip.id, url, user.id)).success).toBe(true)
    expect((await updateProfile(user.id, { avatarUrl: url })).success).toBe(true)
    await prisma.trip.update({ where: { id: trip.id }, data: { imageUrl: null } })
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } })
    await discardGearUploads(user.id, [path], async () => ({ error: null }))
    expect((await updateTripImage(trip.id, url, user.id)).success).toBe(false)
    expect((await updateProfile(user.id, { avatarUrl: url })).success).toBe(false)
  })
  it('serializes a simultaneous save and cleanup with no reference to discarded data', async () => {
    const remove = vi.fn(async () => ({ error: null }))
    const [save] = await Promise.all([createGearItem(user.id, input()), discardGearUploads(user.id, [path], remove)])
    const references = await prisma.gearItem.count({ where: { imageUrl: url } })
    const intents = await prisma.discardedUpload.count()
    expect(references + intents).toBe(1)
    expect(save.success).toBe(references === 1)
    expect(remove.mock.calls.length).toBe(intents)
  })
  it('allows public gear image reuse on another organizer trip and protects it from owner cleanup', async () => {
    const organizer = await createTestUser()
    const trip = await prisma.trip.create({ data: { name: 'Shared photo trip', organizerId: organizer.id, startDate: new Date() } })
    expect((await updateTripImage(trip.id, url, organizer.id)).success).toBe(true)
    expect((await updateProfile(organizer.id, { avatarUrl: url })).success).toBe(true)
    const remove = vi.fn()
    expect((await discardGearUploads(user.id, [path], remove)).success).toBe(true)
    expect(remove).not.toHaveBeenCalled()
    expect((await createGearItem(organizer.id, input())).success).toBe(false)
  })
})
