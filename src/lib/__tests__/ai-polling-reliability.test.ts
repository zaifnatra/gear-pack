import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), submit: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/backboard', () => ({ getRunState: mocks.refresh, submitToolOutputs: mocks.submit }))
vi.mock('@/lib/ai/tools', () => ({ createTrip: mocks.create, getUserGear: vi.fn(), getUserProfile: vi.fn(), getWeatherForecast: vi.fn(), updateUserPreferences: vi.fn(), addGearToTrip: vi.fn() }))
import { AI_POLL_TIMEOUT_MS, pollRun } from '@/lib/ai/chat/polling'
const call = { id: 'call', function: { name: 'create_trip', arguments: '{"name":"Test"}' } }
const action = { run_id: 'run', status: 'REQUIRES_ACTION', tool_calls: [call] }
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); mocks.create.mockResolvedValue({ success: true, tripId: 'trip' }); mocks.submit.mockResolvedValue({ run_id: 'run', status: 'COMPLETED', content: 'Done' }) })
afterEach(() => vi.useRealTimers())
it('refreshes queued and in-progress runs until their completed content is available', async () => {
  mocks.refresh.mockResolvedValueOnce({ run_id: 'run', status: 'IN_PROGRESS' }).mockResolvedValueOnce({ run_id: 'run', status: 'COMPLETED', content: 'New advice' })
  const pending = pollRun('thread', { run_id: 'run', status: 'QUEUED' }, 'owner')
  await vi.advanceTimersByTimeAsync(1000)
  expect(await pending).toMatchObject({ content: 'New advice' })
  expect(mocks.refresh).toHaveBeenCalledTimes(2)
})
it('reuses cached outputs for duplicate calls in a batch and across continuations', async () => {
  mocks.submit.mockResolvedValueOnce(action).mockResolvedValueOnce({ status: 'COMPLETED', content: 'Done' })
  await pollRun('thread', { ...action, tool_calls: [call, call] }, 'owner')
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(mocks.create).toHaveBeenCalledWith('owner', { name: 'Test' })
  expect(mocks.submit).toHaveBeenCalledTimes(2)
  expect(mocks.submit.mock.calls[0][2]).toHaveLength(1)
  expect(mocks.submit.mock.calls[1][2][0].output).toContain('trip')
})
it('rejects replayed IDs with changed arguments before a second mutation', async () => {
  mocks.submit.mockResolvedValue({ ...action, tool_calls: [{ ...call, function: { ...call.function, arguments: '{"name":"Changed"}' } }] })
  await expect(pollRun('thread', action, 'owner')).rejects.toThrow('reused a tool identity')
  expect(mocks.create).toHaveBeenCalledTimes(1)
})
it('bounds repeated requires_action continuations without repeating mutations', async () => {
  mocks.submit.mockResolvedValue(action)
  await expect(pollRun('thread', action, 'owner')).rejects.toThrow('step limit')
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(mocks.submit).toHaveBeenCalledTimes(60)
})
it('rejects requests missing a run identity before executing tools', async () => {
  await expect(pollRun('thread', { status: 'REQUIRES_ACTION', tool_calls: [call] }, 'owner')).rejects.toThrow('missing its run')
  expect(mocks.create).not.toHaveBeenCalled()
})
it('bounds the number of distinct tool mutations', async () => {
  mocks.submit.mockImplementation((_thread, _run, outputs) => ({ ...action, tool_calls: [{ ...call, id: `next-${outputs[0].tool_call_id}` }] }))
  await expect(pollRun('thread', action, 'owner')).rejects.toThrow('tool limit')
  expect(mocks.create).toHaveBeenCalledTimes(40)
})
it('rejects exhausted queued polling rather than reporting success', async () => {
  mocks.refresh.mockResolvedValue(null)
  const pending = expect(pollRun('thread', { run_id: 'run', status: 'QUEUED' }, 'owner')).rejects.toThrow('step limit')
  await vi.advanceTimersByTimeAsync(30_000)
  await pending
})
it('bounds slow refresh calls with an abort signal', async () => {
  mocks.refresh.mockImplementation((_thread, _run, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('timed out')), { once: true })))
  const pending = expect(pollRun('thread', { run_id: 'run', status: 'QUEUED' }, 'owner')).rejects.toThrow('timed out')
  await vi.advanceTimersByTimeAsync(AI_POLL_TIMEOUT_MS)
  await pending
})
it.each(['FAILED', 'CANCELLED', 'EXPIRED', 'INCOMPLETE', 'UNKNOWN'])('rejects terminal or unknown status %s', async status => {
  await expect(pollRun('thread', { run_id: 'run', status }, 'owner')).rejects.toThrow()
  expect(mocks.create).not.toHaveBeenCalled()
})
it('stops queued provider polling when the account guard rejects after waiting', async () => {
  const guard = vi.fn().mockRejectedValue(new Error('This account is being removed.'))
  const pending = expect(pollRun('thread', { run_id: 'run', status: 'QUEUED' }, 'owner', guard)).rejects.toThrow('being removed')
  await vi.advanceTimersByTimeAsync(500)
  await pending
  expect(guard).toHaveBeenCalledOnce()
  expect(mocks.refresh).not.toHaveBeenCalled()
})
