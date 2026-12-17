import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loginWithPassword, register, requestPasswordReset } from '@/lib/services/auth'
import { respond } from '@/lib/api/respond'
const mocks = vi.hoisted(() => ({ user: vi.fn(), sync: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: mocks.user } } }))
vi.mock('@/lib/services/users', () => ({ syncAuthUser: mocks.sync }))
const operations = [
  ['login', () => loginWithPassword('actor@example.com', 'password123')],
  ['register', () => register({ email: 'actor@example.com', username: 'actor', password: 'password123', fullName: 'Actor User' })],
  ['reset', () => requestPasswordReset('actor@example.com')],
] as const
beforeEach(() => {
  vi.clearAllMocks(); mocks.user.mockResolvedValue(null)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth-test.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
const unavailable = { success: false, code: 'UNAVAILABLE', error: 'Authentication is temporarily unavailable. Please try again.' }
it.each(operations)('bounds real SDK %s and handles abort without leaking provider details', async (_name, operation) => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn(async (_input, init: RequestInit) => {
    expect(init.signal).toBeInstanceOf(AbortSignal)
    throw new DOMException('Private provider details', 'AbortError')
  }))
  const result = await operation()
  expect(result).toEqual(unavailable); expect(respond(result).status).toBe(503)
  expect(timeout).toHaveBeenCalledWith(8000); expect(mocks.sync).not.toHaveBeenCalled()
})
it.each(operations.flatMap(([name, operation]) => [429, 503].map(status => [name, operation, status] as const)))('maps real SDK %s provider outage %s to retry', async (_name, operation, status) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Private provider details' }), { status, headers: { 'content-type': 'application/json' } })))
  expect(await operation()).toEqual(unavailable); expect(mocks.sync).not.toHaveBeenCalled()
})
it.each(operations)('maps real SDK %s invalid configuration to retry', async (_name, operation) => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
  expect(await operation()).toEqual(unavailable); expect(mocks.sync).not.toHaveBeenCalled()
})
it('preserves explicit password rejection without an outage code', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Invalid login credentials', code: 'invalid_credentials' }), { status: 400, headers: { 'content-type': 'application/json' } })))
  expect(await loginWithPassword('actor@example.com', 'password123')).toEqual({ success: false, error: 'Invalid login credentials' })
})
