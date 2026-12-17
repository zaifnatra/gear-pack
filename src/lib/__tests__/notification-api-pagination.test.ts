import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), page: vi.fn() }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: mocks.auth }))
vi.mock('@/lib/services/notifications', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/services/notifications')>(), getNotifications: mocks.page,
}))
import { GET } from '@/app/api/v1/notifications/route'
beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'actor' } })
  mocks.page.mockResolvedValue({ success: true, data: [], count: 0, nextCursor: null })
})
it('passes validated pagination with the authenticated actor', async () => {
  const response = await GET(new Request('http://localhost/api/v1/notifications?cursor=page&limit=30'))
  expect(response.status).toBe(200)
  expect(mocks.page).toHaveBeenCalledWith('actor', { cursor: 'page', limit: 30 })
  expect(await response.json()).toMatchObject({ data: [], count: 0, nextCursor: null })
})
it.each(['limit=0', 'limit=51', 'limit=nope', 'cursor='])('rejects invalid pagination %s', async query => {
  expect((await GET(new Request(`http://localhost/api/v1/notifications?${query}`))).status).toBe(400)
  expect(mocks.page).not.toHaveBeenCalled()
})
it('authenticates before reading notification history', async () => {
  mocks.auth.mockResolvedValue(null)
  expect((await GET(new Request('http://localhost/api/v1/notifications'))).status).toBe(401)
  expect(mocks.page).not.toHaveBeenCalled()
})
