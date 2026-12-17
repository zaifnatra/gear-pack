import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ send: vi.fn(), auth: vi.fn(), BusyError: class extends Error {}, UnavailableError: class extends Error {}, RateError: class extends Error {} }))
vi.mock('@/lib/services/aiChat', () => ({ sendAIMessage: mocks.send, AIAccountUnavailableError: mocks.UnavailableError, AITurnBusyError: mocks.BusyError, AIRateLimitError: mocks.RateError }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.auth } }) }))
import { sendAIMessage } from '@/app/actions/ai-chat/send'
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ data: { user: { id: 'owner' } } }) })
it('shows a clear retry message for an active turn without throwing an opaque server error', async () => {
  mocks.send.mockRejectedValue(new mocks.BusyError('PackBot is still answering. Please send this message again.'))
  expect(await sendAIMessage('Which tent?')).toMatchObject({ isJSON: false, message: expect.stringContaining('send this message again') })
})
it('shows the shared quota message and keeps unexpected failures distinct', async () => {
  mocks.send.mockRejectedValueOnce(new mocks.RateError('Assistant request limit reached. Please try again later.'))
  expect(await sendAIMessage('Which tent?')).toMatchObject({ message: expect.stringContaining('limit reached') })
  mocks.send.mockRejectedValueOnce(new Error('Provider failed'))
  await expect(sendAIMessage('Which tent?')).rejects.toThrow('Provider failed')
})

it('shows the account lifecycle message without an opaque server error', async () => {
  mocks.send.mockRejectedValue(new mocks.UnavailableError('This account is being removed.'))
  expect(await sendAIMessage('Which tent?')).toMatchObject({ message: 'This account is being removed.' })
})
