import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn(), persist: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: mocks.read, update: mocks.update } } }))
vi.mock('@/lib/services/assistantTurns', () => ({ persistAssistantTurn: mocks.persist }))
vi.mock('@/lib/services/trips', () => ({ createTrip: vi.fn() }))
vi.mock('@/lib/services/tripGear', () => ({ addGearPlanToTrip: vi.fn() }))
import { getUserProfile, updateUserPreferences } from '@/lib/ai/tools'
beforeEach(() => { vi.clearAllMocks(); mocks.read.mockResolvedValue({ fullName: 'Owner', preferences: {}, location: null }); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => vi.restoreAllMocks())
it('does not bypass the lease fence when a stale preference tool tries to write', async () => {
  mocks.persist.mockRejectedValue(new Error('Lease expired'))
  expect(await updateUserPreferences('owner', { updates: [] }, 'stale-token')).toMatchObject({ success: false })
  expect(mocks.persist).toHaveBeenCalledWith('owner', 'stale-token', expect.objectContaining({ preferences: expect.any(Object) }))
  expect(mocks.update).not.toHaveBeenCalled()
})
it('fences profile normalization writes inside a model turn', async () => {
  mocks.persist.mockRejectedValue(new Error('Lease expired'))
  await getUserProfile('owner', 'stale-token')
  expect(mocks.persist).toHaveBeenCalledWith('owner', 'stale-token', expect.objectContaining({ preferences: expect.any(Object) }))
  expect(mocks.update).not.toHaveBeenCalled()
})
