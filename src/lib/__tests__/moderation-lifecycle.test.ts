import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  jobs: new Map<string, string>(),
  lock: vi.fn(),
  user: vi.fn(),
  reportFind: vi.fn(),
  reportList: vi.fn(),
  reportCreate: vi.fn(),
  reportUpdate: vi.fn(),
  listing: vi.fn(),
  listingTarget: vi.fn(),
  listingUpdate: vi.fn(),
  notification: vi.fn(),
  message: vi.fn(),
  gear: vi.fn(),
  trip: vi.fn(),
  friendshipList: vi.fn(),
  friendshipDelete: vi.fn(),
  friendshipUpsert: vi.fn(),
  transaction: vi.fn(),
}))
vi.mock('@/lib/prisma', () => {
  const tx = {
    $executeRaw: mocks.lock,
    friendship: { findMany: mocks.friendshipList, deleteMany: mocks.friendshipDelete, upsert: mocks.friendshipUpsert },
    accountDeletionJob: {
      findUnique: async ({ where }: { where: { userId: string } }) => mocks.jobs.has(where.userId) ? { id: 'job', status: mocks.jobs.get(where.userId) } : null,
      groupBy: async () => [],
    },
    user: { findUnique: mocks.user },
    report: { findUnique: mocks.reportFind, findFirst: mocks.reportFind, findMany: mocks.reportList, create: mocks.reportCreate, update: mocks.reportUpdate },
    marketplaceListing: { findUnique: mocks.listing, findFirst: mocks.listingTarget, update: mocks.listingUpdate },
    notification: { createMany: mocks.notification },
    message: { findFirst: mocks.message },
    gearItem: { findFirst: mocks.gear },
    trip: { count: mocks.trip },
  }
  return { prisma: { ...tx, $transaction: async (callback: (client: typeof tx) => Promise<unknown>, options?: unknown) => { mocks.transaction(options); return callback(tx) } } }
})
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ allowed: true }) }))
import { blockUser, unblockUser, getBlockState, getBlockedUsers, createReport, getModerationReports, isModerator, updateReportStatus, withdrawReportedListing } from '@/lib/services/moderation'

const held = { id: 'listing', gearId: 'gear', sellerId: 'seller', reservedById: 'buyer', status: 'RESERVED', title: 'Tent' }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.jobs.clear()
  mocks.friendshipList.mockResolvedValue([])
  mocks.friendshipDelete.mockResolvedValue({ count: 1 })
  mocks.friendshipUpsert.mockResolvedValue({ id: "block" })
  vi.stubEnv('GEARPACK_MODERATOR_IDS', 'moderator')
  mocks.lock.mockResolvedValue(1)
  mocks.user.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }))
  mocks.reportFind.mockResolvedValue({ id: 'report', targetId: 'listing', targetType: 'MARKETPLACE_LISTING' })
  mocks.reportList.mockResolvedValue([])
  mocks.reportCreate.mockResolvedValue({ id: 'created' })
  mocks.reportUpdate.mockResolvedValue({ id: 'report' })
  mocks.listing.mockResolvedValue(held)
  mocks.listingUpdate.mockResolvedValue(held)
  mocks.listingTarget.mockResolvedValue({ id: 'listing' })
})
afterEach(() => vi.unstubAllEnvs())

describe('moderation account lifecycle', () => {
  it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'])('denies every moderator path with a %s deletion intent', async status => {
    mocks.jobs.set('moderator', status)
    expect(await isModerator('moderator')).toBe(false)
    expect(await getModerationReports('moderator')).toMatchObject({ success: false, authorized: false, code: 'FORBIDDEN' })
    expect(await updateReportStatus('moderator', 'report', 'REVIEWED')).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await withdrawReportedListing('moderator', 'report')).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(mocks.reportList).not.toHaveBeenCalled()
    expect(mocks.reportUpdate).not.toHaveBeenCalled()
    expect(mocks.listingUpdate).not.toHaveBeenCalled()
    expect(mocks.notification).not.toHaveBeenCalled()
  })
  it('rechecks moderator deletion intent after waiting for the account lock', async () => {
    expect(await isModerator('moderator')).toBe(true)
    mocks.lock.mockImplementationOnce(async () => { mocks.jobs.set('moderator', 'PENDING'); return 1 })
    expect(await updateReportStatus('moderator', 'report', 'REVIEWED')).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(mocks.reportUpdate).not.toHaveBeenCalled()
  })
  it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'])('denies report creation with %s reporter intent before accessing targets', async status => {
    mocks.jobs.set('reporter', status)
    expect(await createReport('reporter', { targetType: 'USER', targetId: 'target', reason: 'Abuse' })).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(mocks.user).not.toHaveBeenCalled()
    expect(mocks.reportCreate).not.toHaveBeenCalled()
  })
  it.each(['MESSAGE', 'TRIP', 'GEAR_ITEM', 'MARKETPLACE_LISTING'] as const)('checks fresh %s access after waiting for deduplication', async targetType => {
    let finish!: () => void
    mocks.lock.mockImplementation(async (_sql: TemplateStringsArray, key: string) => {
      if (key.startsWith('report:')) await new Promise<void>(resolve => { finish = resolve })
      return 1
    })
    const request = createReport('reporter', { targetType, targetId: 'target', reason: 'Abuse' })
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(mocks.message).not.toHaveBeenCalled()
    expect(mocks.trip).not.toHaveBeenCalled()
    expect(mocks.gear).not.toHaveBeenCalled()
    expect(mocks.listingTarget).not.toHaveBeenCalled()
    mocks.message.mockResolvedValue(null)
    mocks.trip.mockResolvedValue(0)
    mocks.gear.mockResolvedValue(null)
    mocks.listingTarget.mockResolvedValue(null)
    finish()
    expect(await request).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(mocks.reportCreate).not.toHaveBeenCalled()
  })
  it('locks sorted recipient accounts before gear and listing, removes listing, and skips deleting recipients', async () => {
    mocks.jobs.set('seller', 'FAILED')
    expect(await withdrawReportedListing('moderator', 'report')).toEqual({ success: true })
    expect(mocks.lock.mock.calls.map(call => call[1])).toEqual([
      'account-delete:buyer', 'account-delete:moderator', 'account-delete:seller', 'marketplace:gear:gear', 'marketplace:listing',
    ])
    expect(mocks.listingUpdate).toHaveBeenCalledWith({ where: { id: 'listing' }, data: { status: 'WITHDRAWN', reservedById: null, reservedUntil: null } })
    expect(mocks.notification).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 'buyer' })] })
    expect(mocks.reportUpdate).toHaveBeenCalledWith({ where: { id: 'report' }, data: { status: 'REVIEWED' } })
  })
  it('fails a changed buyer snapshot without acquiring a new account lock after listing locks', async () => {
    mocks.listing.mockResolvedValueOnce(held).mockResolvedValueOnce({ ...held, reservedById: 'next-buyer' })
    expect(await withdrawReportedListing('moderator', 'report')).toMatchObject({ success: false, error: 'The listing changed. Refresh and try again.' })
    expect(mocks.listingUpdate).not.toHaveBeenCalled()
    expect(mocks.notification).not.toHaveBeenCalled()
    expect(mocks.lock.mock.calls.map(call => call[1])).not.toContain('account-delete:next-buyer')
  })
})


describe('blocking account lifecycle', () => {
  it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'])('denies block reads and writes for %s caller intent', async status => {
    mocks.jobs.set('caller', status)
    for (const result of [await getBlockState('caller', 'target'), await getBlockedUsers('caller'), await blockUser('caller', 'target'), await blockUser('caller', 'caller'), await unblockUser('caller', 'target')])
      expect(result).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(mocks.friendshipList).not.toHaveBeenCalled()
    expect(mocks.friendshipDelete).not.toHaveBeenCalled()
    expect(mocks.friendshipUpsert).not.toHaveBeenCalled()
  })
  it('denies missing callers without reading relationships', async () => {
    mocks.user.mockResolvedValue(null)
    expect(await getBlockState('gone', 'target')).toMatchObject({ code: 'FORBIDDEN' })
    expect(await getBlockedUsers('gone')).toMatchObject({ code: 'FORBIDDEN' })
    expect(await blockUser('gone', 'target')).toMatchObject({ code: 'FORBIDDEN' })
    expect(await unblockUser('gone', 'target')).toMatchObject({ code: 'FORBIDDEN' })
    expect(mocks.friendshipList).not.toHaveBeenCalled()
    expect(mocks.friendshipDelete).not.toHaveBeenCalled()
  })
  it('locks sorted accounts before the friendship pair and permits protective blocking of deleting targets', async () => {
    mocks.jobs.set('a-target', 'RUNNING')
    expect(await blockUser('z-caller', 'a-target')).toEqual({ success: true })
    expect(mocks.lock.mock.calls.map(call => call[1])).toEqual(['account-delete:a-target', 'account-delete:z-caller', 'friendship:["a-target","z-caller"]'])
    expect(mocks.friendshipUpsert).toHaveBeenCalled()
  })
  it.each(['missing', 'deleting'])('lets an active caller unblock a %s target', async target => {
    if (target === 'deleting') mocks.jobs.set(target, 'FAILED')
    mocks.user.mockImplementation(async ({ where }: { where: { id: string } }) => where.id === 'missing' ? null : { id: where.id })
    expect(await unblockUser('caller', target)).toEqual({ success: true })
    expect(mocks.friendshipDelete).toHaveBeenCalledWith({ where: { userId: 'caller', friendId: target, status: 'BLOCKED' } })
    expect(mocks.user).toHaveBeenCalledTimes(1)
  })
  it.each([blockUser, unblockUser])('rechecks caller intent after waiting for account locks', async mutate => {
    mocks.lock.mockImplementationOnce(async () => { mocks.jobs.set('caller', 'PENDING'); return 1 })
    expect(await mutate('caller', 'target')).toMatchObject({ code: 'FORBIDDEN' })
    expect(mocks.friendshipDelete).not.toHaveBeenCalled()
    expect(mocks.friendshipUpsert).not.toHaveBeenCalled()
    expect(mocks.lock.mock.calls.map(call => call[1])).not.toContain('friendship:["caller","target"]')
  })
  it('reads caller validity and block records in one repeatable snapshot', async () => {
    mocks.friendshipList.mockResolvedValue([{ userId: 'caller', friend: { id: 'target' } }])
    expect(await getBlockState('caller', 'target')).toMatchObject({ success: true, data: { blockedByYou: true, blockedByOther: false } })
    expect(await getBlockedUsers('caller')).toMatchObject({ success: true, data: [{ id: 'target' }] })
    expect(mocks.transaction.mock.calls).toEqual([[{ isolationLevel: 'RepeatableRead' }], [{ isolationLevel: 'RepeatableRead' }]])
  })
})
