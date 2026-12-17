import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ actor: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/action-auth', () => ({ getActionUserId: mocks.actor, unauthorizedAction: { success: false, data: undefined, error: 'Sign in to continue.' } }))
vi.mock('@/lib/services/gear', () => ({ createGearItem: mocks.create, updateGearItem: mocks.update, deleteGearItem: mocks.remove }))
vi.mock('@/lib/services/friendCloset', () => ({ getFriendClosetPage: vi.fn() }))
vi.mock('@/lib/services/gear-uploads', () => ({ discardGearUploads: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn() }))
import { createGearItem, updateGearItem, deleteGearItem } from '@/app/actions/gear'
const data = { name: 'Tent', categoryId: 'shelter', condition: 'GOOD' as const }
const actions = [() => createGearItem('owner', data), () => updateGearItem('gear', 'owner', data), () => deleteGearItem('gear', 'owner')]
beforeEach(() => vi.resetAllMocks())
it.each(actions)('codes explicit authentication denial without a gear mutation', async action => {
  mocks.actor.mockResolvedValue(null)
  expect(await action()).toMatchObject({ success: false, code: 'UNAUTHENTICATED' })
  expect(mocks.actor).toHaveBeenCalledWith('owner')
  for (const mutate of [mocks.create, mocks.update, mocks.remove]) expect(mutate).not.toHaveBeenCalled()
})
it.each(actions)('preserves a thrown authentication outage for draft recovery', async action => {
  const outage = new Error('Authentication temporarily unavailable')
  mocks.actor.mockRejectedValue(outage)
  await expect(action()).rejects.toBe(outage)
  for (const mutate of [mocks.create, mocks.update, mocks.remove]) expect(mutate).not.toHaveBeenCalled()
})
