import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestCategory, createTestUser } from '@/test/db'
import { createReport, getModerationReports, updateReportStatus, isModerator, blockUser, unblockUser, getBlockState, getBlockedUsers, withdrawReportedListing } from '@/lib/services/moderation'
import { createTrip } from '@/lib/services/trips'
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn(async () => session.userId ? { user: { id: session.userId } } : null) }))
import { GET, POST } from '@/app/api/v1/reports/route'
import { PATCH } from '@/app/api/v1/reports/[id]/route'

describe('reporting and moderator authorization', () => {
  let reporter: Awaited<ReturnType<typeof createTestUser>>, owner: typeof reporter, moderator: typeof reporter
  const previous = process.env.GEARPACK_MODERATOR_IDS
  beforeEach(async () => {
    await cleanDatabase(); reporter = await createTestUser(); owner = await createTestUser(); moderator = await createTestUser()
    delete process.env.GEARPACK_MODERATOR_IDS; session.userId = null
  })
  afterAll(async () => { await cleanDatabase(); if (previous === undefined) delete process.env.GEARPACK_MODERATOR_IDS; else process.env.GEARPACK_MODERATOR_IDS = previous })
  const userReport = () => createReport(reporter.id, { targetType: 'USER', targetId: owner.id, reason: 'Abusive behavior' })
  const request = (method: string, body?: unknown) => new Request('http://localhost/api/v1/reports', { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) })
  it('denies the queue and review updates by default, including the report creator', async () => {
    const report = await userReport()
    expect(await isModerator(moderator.id)).toBe(false)
    expect((await getModerationReports(reporter.id)).success).toBe(false)
    expect((await updateReportStatus(reporter.id, report.data!.id, 'DISMISSED')).success).toBe(false)
    session.userId = reporter.id
    expect((await GET(request('GET'))).status).toBe(403)
    expect((await PATCH(request('PATCH', { status: 'DISMISSED' }), { params: Promise.resolve({ id: report.data!.id }) })).status).toBe(403)
  })
  it('allows only explicit moderator IDs to review a bounded queue without private profile fields', async () => {
    const report = await userReport(); process.env.GEARPACK_MODERATOR_IDS = ' '+moderator.id+' '
    await prisma.accountDeletionJob.createMany({ data: [{ userId: owner.id, status: 'FAILED' }, { userId: reporter.id, status: 'PENDING' }] })
    expect(await isModerator(owner.id)).toBe(false)
    const result = await getModerationReports(moderator.id)
    expect(result.success).toBe(true); expect(result.data).toHaveLength(1)
    expect(result.operationalCounts).toEqual({ failedAccountDeletions: 1, pendingAccountDeletions: 1 })
    expect(result.data?.[0]).toMatchObject({ id: report.data!.id, status: 'OPEN', preview: expect.any(String) })
    expect(JSON.stringify(result)).not.toMatch(/email|preferences|bio|location/)
    expect((await updateReportStatus(moderator.id, report.data!.id, 'REVIEWED')).success).toBe(true)
    expect((await getModerationReports(moderator.id)).data).toHaveLength(0)
    expect((await getModerationReports(moderator.id, 'REVIEWED')).data).toHaveLength(1)
  })
  it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies moderators and reporters after %s deletion intent', async status => {
    const report = await userReport()
    process.env.GEARPACK_MODERATOR_IDS = moderator.id
    await prisma.accountDeletionJob.create({ data: { userId: moderator.id, status } })
    expect(await isModerator(moderator.id)).toBe(false)
    expect(await getModerationReports(moderator.id)).toMatchObject({ success: false, authorized: false, code: 'FORBIDDEN' })
    expect(await updateReportStatus(moderator.id, report.data!.id, 'REVIEWED')).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await withdrawReportedListing(moderator.id, report.data!.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect((await prisma.report.findUniqueOrThrow({ where: { id: report.data!.id } })).status).toBe('OPEN')
    await prisma.accountDeletionJob.create({ data: { userId: reporter.id, status } })
    expect(await userReport()).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await prisma.report.count()).toBe(1)
  })
  it('validates relational message and gear access against fresh blocks inside reporting', async () => {
    const conversation = await prisma.conversation.create({ data: { participants: { create: [{ userId: reporter.id }, { userId: owner.id }] }, messages: { create: { senderId: owner.id, content: 'Abuse' } } }, include: { messages: true } })
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Tent' } })
    await prisma.friendship.create({ data: { userId: reporter.id, friendId: owner.id, status: 'ACCEPTED' } })
    await blockUser(owner.id, reporter.id)
    expect(await createReport(reporter.id, { targetType: 'MESSAGE', targetId: conversation.messages[0].id, reason: 'Abuse' })).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await createReport(reporter.id, { targetType: 'GEAR_ITEM', targetId: gear.id, reason: 'Abuse' })).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await prisma.report.count()).toBe(0)
  })
  it('withdraws a listing without notifying recipients whose deletion is pending', async () => {
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Tent' } })
    const listing = await prisma.marketplaceListing.create({ data: { gearId: gear.id, sellerId: owner.id, title: 'Tent', description: 'Tent', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto', condition: 'GOOD', categoryName: 'Shelter', status: 'RESERVED', reservedById: reporter.id, reservedUntil: new Date(Date.now()+86400000) } })
    const report = await createReport(reporter.id, { targetType: 'MARKETPLACE_LISTING', targetId: listing.id, reason: 'Fraud' })
    process.env.GEARPACK_MODERATOR_IDS = moderator.id
    await prisma.accountDeletionJob.createMany({ data: [{ userId: owner.id, status: 'FAILED' }, { userId: reporter.id, status: 'PENDING' }] })
    expect(await withdrawReportedListing(moderator.id, report.data!.id)).toEqual({ success: true })
    expect(await prisma.notification.count({ where: { sourceId: listing.id } })).toBe(0)
    expect(await prisma.marketplaceListing.findUnique({ where: { id: listing.id } })).toMatchObject({ status: 'WITHDRAWN', reservedById: null })
    expect(await prisma.report.findUnique({ where: { id: report.data!.id } })).toMatchObject({ status: 'REVIEWED' })
  })
  it('deduplicates concurrent open reports for the same accessible target', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, userReport))
    expect(results.every(result => result.success)).toBe(true)
    expect(new Set(results.map(result => result.data!.id)).size).toBe(1)
    expect(await prisma.report.count()).toBe(1)
  })
  it('rejects nonexistent targets, blank reasons, and arbitrary private gear', async () => {
    expect((await createReport(reporter.id, { targetType: 'USER', targetId: 'missing', reason: 'Spam' })).success).toBe(false)
    expect((await createReport(reporter.id, { targetType: 'USER', targetId: owner.id, reason: '   ' })).success).toBe(false)
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Private tent', notes: 'Private notes' } })
    expect((await createReport(reporter.id, { targetType: 'GEAR_ITEM', targetId: gear.id, reason: 'Bad listing' })).success).toBe(false)
    await prisma.friendship.create({ data: { userId: reporter.id, friendId: owner.id, status: 'ACCEPTED' } })
    expect((await createReport(reporter.id, { targetType: 'GEAR_ITEM', targetId: gear.id, reason: 'Inaccurate gear' })).success).toBe(true)
  })
  it('allows reporting only messages in conversations the reporter can access', async () => {
    const conversation = await prisma.conversation.create({ data: { participants: { create: [{ userId: reporter.id }, { userId: owner.id }] }, messages: { create: { senderId: owner.id, content: 'Reported message' } } }, include: { messages: true } })
    const id = conversation.messages[0].id
    expect((await createReport(moderator.id, { targetType: 'MESSAGE', targetId: id, reason: 'Private message' })).success).toBe(false)
    expect((await createReport(reporter.id, { targetType: 'MESSAGE', targetId: id, reason: 'Spam' })).success).toBe(true)
    await prisma.message.update({ where: { id }, data: { deletedAt: new Date() } })
    expect((await createReport(reporter.id, { targetType: 'MESSAGE', targetId: id, reason: 'Spam' })).success).toBe(false)
  })
  it('enforces trip visibility and hides withdrawn listings from unrelated reporters', async () => {
    const trip = (await createTrip(owner.id, { name: 'Private route', startDate: '2027-01-01', type: 'DAY_HIKE', difficulty: 'EASY', visibility: 'PRIVATE' })).data!
    expect((await createReport(reporter.id, { targetType: 'TRIP', targetId: trip.id, reason: 'Abuse' })).success).toBe(false)
    await prisma.trip.update({ where: { id: trip.id }, data: { visibility: 'PUBLIC' } })
    expect((await createReport(reporter.id, { targetType: 'TRIP', targetId: trip.id, reason: 'Abuse' })).success).toBe(true)
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Listed tent' } })
    const listing = await prisma.marketplaceListing.create({ data: { gearId: gear.id, sellerId: owner.id, title: 'Listing', description: 'Tent', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto', condition: 'GOOD', categoryName: 'Shelter', status: 'WITHDRAWN' } })
    expect((await createReport(reporter.id, { targetType: 'MARKETPLACE_LISTING', targetId: listing.id, reason: 'Abuse' })).success).toBe(false)
    await prisma.marketplaceListing.update({ where: { id: listing.id }, data: { status: 'ACTIVE' } })
    expect((await createReport(reporter.id, { targetType: 'MARKETPLACE_LISTING', targetId: listing.id, reason: 'Abuse' })).success).toBe(true)
  })
  it('keeps review records when the reported target later disappears', async () => {
    await userReport(); await prisma.user.delete({ where: { id: owner.id } }); process.env.GEARPACK_MODERATOR_IDS = moderator.id
    const result = await getModerationReports(moderator.id)
    expect(result.data?.[0]).toMatchObject({ preview: null, targetUrl: null, reason: 'Abusive behavior' })
  })
  it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies private blocking paths for %s callers without changing existing blocks', async status => {
    await blockUser(reporter.id, owner.id)
    await prisma.accountDeletionJob.create({ data: { userId: reporter.id, status } })
    expect(await getBlockedUsers(reporter.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await getBlockState(reporter.id, owner.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await blockUser(reporter.id, moderator.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await unblockUser(reporter.id, owner.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await prisma.friendship.findMany({ where: { userId: reporter.id } })).toMatchObject([{ friendId: owner.id, status: 'BLOCKED' }])
  })
  it('serializes opposing blocks and unblocks without deadlocking or removing the other owner’s edge', async () => {
    expect(await Promise.all([blockUser(reporter.id, owner.id), blockUser(owner.id, reporter.id)])).toEqual([{ success: true }, { success: true }])
    expect(await prisma.friendship.count({ where: { status: 'BLOCKED' } })).toBe(2)
    expect(await Promise.all([unblockUser(reporter.id, owner.id), unblockUser(owner.id, reporter.id)])).toEqual([{ success: true }, { success: true }])
    expect(await prisma.friendship.count({ where: { status: 'BLOCKED' } })).toBe(0)
  })
  it('permits protective blocking and cleanup unblocking of deleting or gone targets for active callers', async () => {
    await prisma.accountDeletionJob.create({ data: { userId: owner.id, status: 'FAILED' } })
    expect(await blockUser(reporter.id, owner.id)).toEqual({ success: true })
    expect(await unblockUser(reporter.id, owner.id)).toEqual({ success: true })
    await prisma.user.delete({ where: { id: owner.id } })
    expect(await unblockUser(reporter.id, owner.id)).toEqual({ success: true })
    expect(await getBlockState(reporter.id, owner.id)).toMatchObject({ success: true, data: { blockedByYou: false, blockedByOther: false } })
  })
  it('shows only the caller’s blocked users and preserves another user’s independent block when undoing', async () => {
    await blockUser(reporter.id, owner.id); await blockUser(owner.id, reporter.id)
    expect((await getBlockedUsers(reporter.id)).data?.map(user => user.id)).toEqual([owner.id])
    expect((await getBlockedUsers(moderator.id)).data).toEqual([])
    await unblockUser(reporter.id, owner.id)
    expect((await getBlockState(reporter.id, owner.id)).data).toEqual({ blockedByYou: false, blockedByOther: true })
  })
  it('validates and authenticates new report and review API paths', async () => {
    expect((await POST(request('POST', { targetType: 'USER', targetId: owner.id, reason: 'Spam' }))).status).toBe(401)
    session.userId = reporter.id
    expect((await POST(request('POST', { targetType: 'USER', targetId: owner.id, reason: ' ' }))).status).toBe(400)
    const report = await userReport(); process.env.GEARPACK_MODERATOR_IDS = moderator.id; session.userId = moderator.id
    expect((await GET(request('GET'))).status).toBe(200)
    expect((await PATCH(request('PATCH', { status: 'DISMISSED' }), { params: Promise.resolve({ id: report.data!.id }) })).status).toBe(200)
  })
  it('lets only a moderator withdraw a reported listing while preserving ownership and clearing the reservation atomically', async () => {
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Tent' } })
    const listing = await prisma.marketplaceListing.create({ data: { gearId: gear.id, sellerId: owner.id, title: 'Tent snapshot', description: 'Original listing description', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto', condition: 'GOOD', categoryName: 'Shelter', status: 'RESERVED', reservedById: reporter.id, reservedUntil: new Date(Date.now()+86400000) } })
    const report = await createReport(reporter.id, { targetType: 'MARKETPLACE_LISTING', targetId: listing.id, reason: 'Fraudulent description' })
    expect((await withdrawReportedListing(reporter.id, report.data!.id)).success).toBe(false)
    process.env.GEARPACK_MODERATOR_IDS = moderator.id
    expect((await getModerationReports(moderator.id)).data?.[0].canWithdrawListing).toBe(true)
    expect((await withdrawReportedListing(moderator.id, report.data!.id)).success).toBe(true)
    expect(await prisma.marketplaceListing.findUnique({ where: { id: listing.id } })).toMatchObject({ status: 'WITHDRAWN', reservedById: null, reservedUntil: null, title: 'Tent snapshot', description: 'Original listing description', gearId: gear.id, sellerId: owner.id })
    expect(await prisma.report.findUnique({ where: { id: report.data!.id } })).toMatchObject({ status: 'REVIEWED' })
    expect((await getModerationReports(moderator.id, 'REVIEWED')).data?.[0].canWithdrawListing).toBe(false)
    expect((await prisma.notification.findMany({ where: { sourceId: listing.id } })).map(note => note.userId).sort()).toEqual([reporter.id, owner.id].sort())
    expect((await withdrawReportedListing(moderator.id, report.data!.id)).success).toBe(true)
    expect(await prisma.notification.count({ where: { sourceId: listing.id } })).toBe(2)
    expect((await prisma.gearItem.findUniqueOrThrow({ where: { id: gear.id } })).userId).toBe(owner.id)
  })
  it('does not use unrelated reports to remove listings or change a completed sale', async () => {
    const report = await userReport(); process.env.GEARPACK_MODERATOR_IDS = moderator.id
    expect((await withdrawReportedListing(moderator.id, report.data!.id)).success).toBe(false)
    const listing = await prisma.marketplaceListing.create({ data: { sellerId: owner.id, title: 'Sold tent', description: 'Tent', priceCents: 100, currency: 'CAD', pickupArea: 'Toronto', condition: 'GOOD', categoryName: 'Shelter', status: 'SOLD' } })
    const listingReport = await createReport(reporter.id, { targetType: 'MARKETPLACE_LISTING', targetId: listing.id, reason: 'Bad listing' })
    expect((await withdrawReportedListing(moderator.id, listingReport.data!.id)).success).toBe(false)
    expect((await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('SOLD')
  })
})
