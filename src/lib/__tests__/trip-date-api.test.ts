import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: mocks.auth }))
vi.mock('@/lib/services/trips', () => ({ createTrip: mocks.create, getTripPage: vi.fn() }))
import { POST } from '@/app/api/v1/trips/route'
import { TripSchema } from '@/lib/api/schemas'
const trip = { name: 'Trail day', startDate: '2028-02-29', type: 'DAY_HIKE', difficulty: 'EASY' }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'actor' } })
  mocks.create.mockResolvedValue({ success: true, data: { id: 'trip' } })
})
const request = (data: object) => new Request('http://localhost/api/v1/trips', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
it.each([0.5, -1, 2147483648])('rejects elevation %s with 400 before attempting persistence', async elevationGain => {
  expect(TripSchema.safeParse({ ...trip, elevationGain }).success).toBe(false)
  expect((await POST(request({ ...trip, elevationGain }))).status).toBe(400)
  expect(mocks.create).not.toHaveBeenCalled()
})
it.each([0, 2147483647])('accepts integer elevation %s at the database boundaries', async elevationGain => {
  expect((await POST(request({ ...trip, elevationGain }))).status).toBe(200)
  expect(mocks.create).toHaveBeenCalledWith('actor', { ...trip, elevationGain })
})
it('passes UTC normalization to persistence and keeps explicit timestamp offsets', async () => {
  expect((await POST(request({ ...trip, startDate: '2028-02-29T12:30:00.123', endDate: '2028-02-29T12:31:00.456-05:00' }))).status).toBe(200)
  expect(mocks.create).toHaveBeenCalledWith('actor', { ...trip, startDate: '2028-02-29T12:30:00.123Z', endDate: '2028-02-29T12:31:00.456-05:00' })
})
