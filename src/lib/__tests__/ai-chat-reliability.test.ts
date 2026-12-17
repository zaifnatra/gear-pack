import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ user: vi.fn(), update: vi.fn(), limit: vi.fn(), add: vi.fn(), latest: vi.fn(), poll: vi.fn(), acquire: vi.fn(), release: vi.fn(), persist: vi.fn(), assert: vi.fn(), create: vi.fn(), active: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: mocks.user, update: mocks.update } } }))
vi.mock('@/lib/services/assistantTurns', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/services/assistantTurns')>()), acquireAssistantTurn: mocks.acquire, releaseAssistantTurn: mocks.release, persistAssistantTurn: mocks.persist, assertAssistantTurn: mocks.assert, assertAssistantAccountActive: mocks.active }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mocks.limit }))
vi.mock('@/lib/backboard', () => ({ addMessage: mocks.add, createThread: mocks.create, getLatestResponse: mocks.latest, getThreadHistory: vi.fn(), responseContent: (content: unknown) => typeof content === 'string' ? content : '' }))
vi.mock('@/lib/ai/chat/polling', () => ({ pollRun: mocks.poll }))
import { AIRateLimitError, AITurnBusyError, sendAIMessage } from '@/lib/services/aiChat'
beforeEach(() => { vi.clearAllMocks(); mocks.acquire.mockResolvedValue('lease'); mocks.release.mockResolvedValue(undefined); mocks.persist.mockResolvedValue(undefined); mocks.assert.mockResolvedValue(undefined); mocks.user.mockResolvedValue({ id: 'owner', isPaid: true, backboardThreadId: 'thread', preferences: {}, location: null }); mocks.limit.mockResolvedValue({ allowed: true }); mocks.add.mockResolvedValue({ run_id: 'current', status: 'QUEUED' }); mocks.poll.mockResolvedValue({ run_id: 'current', status: 'COMPLETED', content: 'Current advice' }) })
it('uses current completed content without consulting older thread history', async () => {
  const result = await sendAIMessage('owner', 'Which tent should I bring?')
  expect(result).toMatchObject({ status: 'ok', response: { message: 'Current advice' } })
  expect(mocks.latest).not.toHaveBeenCalled()
})
it('propagates unfinished run failures without fetching stale advice', async () => {
  mocks.poll.mockRejectedValue(new Error('PackBot response timed out'))
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toThrow('timed out')
  expect(mocks.latest).not.toHaveBeenCalled()
})
it('does not accept noncompleted content even if a poller returns it', async () => {
  mocks.poll.mockResolvedValue({ run_id: 'current', status: 'IN_PROGRESS', content: 'Partial' })
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toThrow('not complete')
  expect(mocks.latest).not.toHaveBeenCalled()
})
it('fetches a missing body using the completed turn identity', async () => {
  mocks.poll.mockResolvedValue({ run_id: 'current', message_id: 'message', status: 'COMPLETED' }); mocks.latest.mockResolvedValue('Current advice')
  await sendAIMessage('owner', 'Which tent should I bring?')
  expect(mocks.latest).toHaveBeenCalledWith('thread', { run_id: 'current', message_id: 'message', status: 'COMPLETED' })
})
it('rejects empty completed content and typed quota exhaustion', async () => {
  mocks.poll.mockResolvedValue({ run_id: 'current', status: 'COMPLETED', content: ' ' })
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toThrow('empty response')
  mocks.limit.mockResolvedValue({ allowed: false })
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toBeInstanceOf(AIRateLimitError)
})

it('allows only one concurrent initial provider thread and releases its lease', async () => {
  let active = false
  mocks.acquire.mockImplementation(async () => { if (active) return null; active = true; return 'lease' })
  mocks.release.mockImplementation(async () => { active = false })
  mocks.user.mockResolvedValue({ isPaid: true, backboardThreadId: null, preferences: {}, location: null })
  let resolveThread!: (thread: string) => void
  mocks.create.mockImplementation(() => new Promise<string>(resolve => { resolveThread = resolve }))
  const first = sendAIMessage('owner', 'Which tent should I bring?')
  await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
  await expect(sendAIMessage('owner', 'Which stove should I bring?')).rejects.toBeInstanceOf(AITurnBusyError)
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(mocks.limit).toHaveBeenCalledTimes(1)
  resolveThread('new-thread')
  expect(await first).toMatchObject({ status: 'ok' })
  expect(mocks.persist).toHaveBeenCalledWith('owner', 'lease', { backboardThreadId: 'new-thread' })
  expect(mocks.release).toHaveBeenCalledTimes(1)
})
it('releases leases on quota failure, provider failure and out-of-scope return', async () => {
  mocks.limit.mockResolvedValueOnce({ allowed: false })
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toBeInstanceOf(AIRateLimitError)
  mocks.add.mockRejectedValueOnce(new Error('provider failed'))
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toThrow('provider failed')
  await sendAIMessage('owner', 'Write a python web scraper')
  expect(mocks.release).toHaveBeenCalledTimes(3)
})
it('reads the latest thread after acquiring rather than overwriting the earlier turn', async () => {
  mocks.user.mockResolvedValueOnce({ isPaid: true, backboardThreadId: null }).mockResolvedValueOnce({ isPaid: true, backboardThreadId: 'saved-by-earlier-turn', preferences: {}, location: null })
  await sendAIMessage('owner', 'Which tent should I bring?')
  expect(mocks.create).not.toHaveBeenCalled()
  expect(mocks.add.mock.calls[0][0]).toBe('saved-by-earlier-turn')
})
it('does not persist or send a new thread after lease ownership is lost', async () => {
  mocks.user.mockResolvedValue({ isPaid: true, backboardThreadId: null, preferences: {}, location: null })
  mocks.create.mockResolvedValue('new-thread')
  mocks.persist.mockRejectedValueOnce(new AITurnBusyError('Your PackBot request expired.'))
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toBeInstanceOf(AITurnBusyError)
  expect(mocks.add).not.toHaveBeenCalled()
  expect(mocks.release).toHaveBeenCalledWith('owner', 'lease')
})

it('does not dispatch an initial provider thread when deletion invalidates the turn', async () => {
  mocks.user.mockResolvedValue({ isPaid: true, backboardThreadId: null })
  mocks.assert.mockRejectedValueOnce(new Error('This account is being removed.'))
  await expect(sendAIMessage('owner', 'Which tent should I bring?')).rejects.toThrow('being removed')
  expect(mocks.create).not.toHaveBeenCalled()
  expect(mocks.add).not.toHaveBeenCalled()
})
