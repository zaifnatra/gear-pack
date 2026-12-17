import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), trip: vi.fn() }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: mocks.auth }))
vi.mock('@/lib/services/trips', () => ({ getTrip: mocks.trip, deleteTrip: vi.fn() }))
import { GET } from '@/app/api/v1/trips/[id]/route'
const request = () => new Request('http://localhost/api/v1/trips/trip')
const params = () => ({ params: Promise.resolve({ id: 'trip' }) })
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'actor' } }) })
it.each([['UNAVAILABLE', 503], ['FORBIDDEN', 403], ['NOT_FOUND', 404], ['UNAUTHENTICATED', 401]] as const)('preserves service %s failure status %s', async (code, status) => {
  mocks.trip.mockResolvedValue({ success: false, trip: null, error: 'Service failure', code })
  const response = await GET(request(), params())
  expect(response.status).toBe(status)
  expect(await response.json()).toMatchObject({ success: false, error: 'Service failure', code })
})
it('keeps inaccessible or missing trips as 404', async () => {
  mocks.trip.mockResolvedValue({ success: true, trip: null })
  expect((await GET(request(), params())).status).toBe(404)
})
it('returns the service projection to the authenticated actor', async () => {
  mocks.trip.mockResolvedValue({ success: true, trip: { id: 'trip', name: 'Hike' } })
  const response = await GET(request(), params())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ success: true, trip: { id: 'trip', name: 'Hike' } })
  expect(mocks.trip).toHaveBeenCalledWith('trip', 'actor')
})
it('returns provider errors before accessing trip data', async () => {
  const response = new Response(null, { status: 503 }); mocks.auth.mockResolvedValue({ response })
  expect(await GET(request(), params())).toBe(response); expect(mocks.trip).not.toHaveBeenCalled()
})
