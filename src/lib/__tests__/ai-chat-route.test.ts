import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ send: vi.fn(), limit: vi.fn(), auth: vi.fn(), UnavailableError: class extends Error {}, RateError: class extends Error {}, BusyError: class extends Error {} }))
vi.mock('@/lib/services/aiChat', () => ({ sendAIMessage: mocks.send, AIAccountUnavailableError: mocks.UnavailableError, AIRateLimitError: mocks.RateError, AITurnBusyError: mocks.BusyError }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mocks.limit }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: mocks.auth }))
import { POST } from '@/app/api/v1/ai/chat/route'
const request = () => new Request('http://localhost/api/v1/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Which tent?' }) })
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'owner' } }); mocks.limit.mockResolvedValue({ allowed: true }) })
afterEach(() => vi.restoreAllMocks())
it('maps the shared web/API quota to 429 rather than a provider failure', async () => {
  mocks.send.mockRejectedValue(new mocks.RateError('Assistant request limit reached'))
  const response = await POST(request())
  expect(response.status).toBe(429)
})
it('sanitizes provider errors in both the response and logs', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.send.mockRejectedValue(new Error('private-message-and-contact'))
  const response = await POST(request())
  expect(response.status).toBe(502)
  expect(JSON.stringify(await response.json())).not.toContain('private-message-and-contact')
  expect(JSON.stringify(log.mock.calls)).not.toContain('private-message-and-contact')
})

it('returns a retryable conflict while another turn is active', async () => {
  mocks.send.mockRejectedValue(new mocks.BusyError('PackBot is still answering. Please send this message again.'))
  const response = await POST(request())
  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ code: 'CONFLICT', error: expect.stringContaining('send this message again') })
})

it('maps account deletion to forbidden without a provider error', async () => {
  mocks.send.mockRejectedValue(new mocks.UnavailableError('This account is being removed.'))
  const response = await POST(request())
  expect(response.status).toBe(403)
})
