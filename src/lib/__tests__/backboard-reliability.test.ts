import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BACKBOARD_REQUEST_TIMEOUT_MS, backboardFetch, getLatestResponse, getRunState, submitToolOutputs } from '@/lib/backboard'
const fetchMock = vi.fn()
beforeEach(() => { vi.stubEnv('BACKBOARD_API_KEY', 'test-provider-key'); vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset() })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks() })
it('submits one JSON batch to the originating run, preserving every tool result', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 'COMPLETED', content: 'Done' })))
  const outputs = [{ tool_call_id: 'one', output: 'first' }, { tool_call_id: 'two', output: 'second' }]
  await submitToolOutputs('thread', 'run', outputs)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toMatch(/threads\/thread\/runs\/run\/submit-tool-outputs$/)
  expect(JSON.parse(init.body)).toEqual({ tool_outputs: outputs })
})
it('refreshes the current assistant turn and excludes unrelated completed messages', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ messages: [
    { role: 'assistant', run_id: 'old', status: 'COMPLETED', content: 'Old advice' },
    { role: 'assistant', run_id: 'current', status: 'IN_PROGRESS' },
    { role: 'assistant', run_id: 'other', status: 'COMPLETED', content: 'Other advice' },
  ] })))
  expect(await getRunState('thread', { run_id: 'current' })).toMatchObject({ status: 'IN_PROGRESS' })
})
it('matches message identity when the thread omits run IDs', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ messages: [{ role: 'assistant', message_id: 'message', status: 'COMPLETED', content: 'Current' }] })))
  expect(await getLatestResponse('thread', { run_id: 'run', message_id: 'message' })).toBe('Current')
})
it('does not turn missing or unfinished current responses into stale success', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ messages: [{ role: 'assistant', run_id: 'old', status: 'COMPLETED', content: 'Old' }] }))))
  await expect(getLatestResponse('thread', { run_id: 'new' })).rejects.toThrow('not complete')
})
it('aborts a hung provider request and sanitizes its error', async () => {
  vi.useFakeTimers()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('private-provider-context')), { once: true })))
  const pending = expect(backboardFetch('/threads/test')).rejects.toThrow('timed out')
  await vi.advanceTimersByTimeAsync(BACKBOARD_REQUEST_TIMEOUT_MS)
  await pending
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
  expect(JSON.stringify(log.mock.calls)).not.toContain('private-provider-context')
})
it('keeps the deadline active while a response body is still downloading', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockImplementation((_url, init) => Promise.resolve({ ok: true, text: () => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('private-body')), { once: true })) }))
  const pending = expect(backboardFetch('/threads/test')).rejects.toThrow('timed out')
  await vi.advanceTimersByTimeAsync(BACKBOARD_REQUEST_TIMEOUT_MS)
  await pending
})
it('never reads or logs provider error bodies or network details', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const text = vi.fn().mockResolvedValue('private-contact-and-message')
  fetchMock.mockResolvedValue({ ok: false, status: 500, text })
  await expect(backboardFetch('/threads/test')).rejects.toThrow('provider request failed')
  expect(text).not.toHaveBeenCalled()
  expect(JSON.stringify(log.mock.calls)).not.toContain('private-contact-and-message')
  fetchMock.mockRejectedValue(new Error('private-network-query'))
  await expect(backboardFetch('/threads/test')).rejects.not.toThrow('private-network-query')
})
