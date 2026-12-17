import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { acquireAssistantTurn, assertAssistantTurn, persistAssistantTurn, AIAccountUnavailableError } from '@/lib/services/assistantTurns'
import { getChatHistory, sendAIMessage } from '@/lib/services/aiChat'
import { getMe } from '@/lib/services/users'
import { GET as getMeRoute } from '@/app/api/v1/me/route'
import { GET as historyRoute } from '@/app/api/v1/ai/history/route'
import { POST as chatRoute } from '@/app/api/v1/ai/chat/route'
const auth = vi.hoisted(() => ({ getUser: vi.fn() }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: auth.getUser }))
const provider = vi.hoisted(() => ({ history: vi.fn(), create: vi.fn(), add: vi.fn() }))
vi.mock('@/lib/backboard', () => ({ getThreadHistory: provider.history, createThread: provider.create, addMessage: provider.add, getLatestResponse: vi.fn(), responseContent: vi.fn() }))
beforeEach(async () => { await cleanDatabase(); vi.clearAllMocks() })
afterAll(cleanDatabase)
it.each(['PENDING', 'RUNNING', 'FAILED', 'COMPLETE'] as const)('denies profile, history, send and lease writes for %s intent', async status => {
  const user = await createTestUser({ isPaid: true, backboardThreadId: 'private-thread' })
  const token = (await acquireAssistantTurn(user.id))!
  await prisma.accountDeletionJob.create({ data: { userId: user.id, status } })
  await expect(getChatHistory(user.id)).rejects.toBeInstanceOf(AIAccountUnavailableError)
  await expect(sendAIMessage(user.id, 'Which tent should I bring?')).rejects.toBeInstanceOf(AIAccountUnavailableError)
  await expect(acquireAssistantTurn(user.id)).rejects.toBeInstanceOf(AIAccountUnavailableError)
  await expect(assertAssistantTurn(user.id, token)).rejects.toBeInstanceOf(AIAccountUnavailableError)
  await expect(persistAssistantTurn(user.id, token, { preferences: { changed: true } })).rejects.toBeInstanceOf(AIAccountUnavailableError)
  expect(await getMe(user.id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).preferences).not.toEqual({ changed: true })
  expect(provider.history).not.toHaveBeenCalled(); expect(provider.create).not.toHaveBeenCalled(); expect(provider.add).not.toHaveBeenCalled()
})
it('rate limits history before provider dispatch', async () => {
  const user = await createTestUser({ backboardThreadId: 'private-thread' })
  provider.history.mockResolvedValue([])
  for (let i = 0; i < 30; i++) await getChatHistory(user.id)
  await expect(getChatHistory(user.id)).rejects.toThrow('request limit')
  expect(provider.history).toHaveBeenCalledTimes(30)
})
it('does not return provider history when deletion commits during its request', async () => {
  const user = await createTestUser({ backboardThreadId: 'private-thread' })
  provider.history.mockImplementationOnce(async () => {
    await prisma.accountDeletionJob.create({ data: { userId: user.id, status: 'FAILED' } })
    return [{ role: 'user', content: 'Private conversation' }]
  })
  await expect(getChatHistory(user.id)).rejects.toBeInstanceOf(AIAccountUnavailableError)
})
it.each(['acquire', 'assert', 'persist'] as const)('waits for queued deletion before %s', async operation => {
  const user = await createTestUser()
  const token = (await acquireAssistantTurn(user.id))!
  const control = new Client({ connectionString: process.env.DATABASE_URL })
  await control.connect()
  let mutation: Promise<unknown> | undefined
  try {
    await control.query('BEGIN')
    await control.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`account-delete:${user.id}`])
    await control.query('INSERT INTO "AccountDeletionJob"(id,"userId") VALUES($1,$2)', [randomUUID(), user.id])
    const { rows: [{ pid }] } = await control.query('SELECT pg_backend_pid() AS pid')
    let settled = false
    const work = operation === 'acquire' ? acquireAssistantTurn(user.id) : operation === 'assert' ? assertAssistantTurn(user.id, token) : persistAssistantTurn(user.id, token, { backboardThreadId: 'new-thread' })
    mutation = work.catch(error => error).finally(() => { settled = true })
    let waiting = false; const deadline = Date.now() + 2000
    while (!settled && !waiting && Date.now() < deadline) {
      await control.query('SELECT pg_stat_clear_snapshot()')
      waiting = (await control.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10))
    }
    expect(waiting).toBe(true)
    await control.query('COMMIT')
    expect(await mutation).toBeInstanceOf(AIAccountUnavailableError)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).backboardThreadId).toBeNull()
  } finally { await control.query('ROLLBACK'); await control.end(); await mutation }
})

it('returns native 403 without profile or provider data for deleting accounts', async () => {
  const user = await createTestUser({ isPaid: true, backboardThreadId: 'private-thread' })
  auth.getUser.mockResolvedValue({ user: { id: user.id } })
  await prisma.accountDeletionJob.create({ data: { userId: user.id, status: 'FAILED' } })
  const me = await getMeRoute(new Request('http://localhost/api/v1/me'))
  expect(me.status).toBe(403); expect((await me.json()).data).toBeUndefined()
  expect((await historyRoute(new Request('http://localhost/api/v1/ai/history'))).status).toBe(403)
  expect((await chatRoute(new Request('http://localhost/api/v1/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Which tent should I bring?' }) }))).status).toBe(403)
  expect(provider.history).not.toHaveBeenCalled(); expect(provider.add).not.toHaveBeenCalled()
})
it('returns native 429 when history provider quota is exhausted', async () => {
  const user = await createTestUser({ backboardThreadId: 'private-thread' })
  auth.getUser.mockResolvedValue({ user: { id: user.id } })
  provider.history.mockResolvedValue([])
  for (let i = 0; i < 30; i++) await getChatHistory(user.id)
  expect((await historyRoute(new Request('http://localhost/api/v1/ai/history'))).status).toBe(429)
  expect(provider.history).toHaveBeenCalledTimes(30)
})
it('loads an active profile and returns not found for a missing caller', async () => {
  const user = await createTestUser()
  expect(await getMe(user.id)).toMatchObject({ success: true, data: { id: user.id, email: user.email } })
  expect(await getMe(randomUUID())).toMatchObject({ success: false, code: 'NOT_FOUND' })
  await expect(acquireAssistantTurn(randomUUID())).rejects.toBeInstanceOf(AIAccountUnavailableError)
})
