import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getActionUserId } from '@/lib/action-auth'
const mocks = vi.hoisted(() => ({ cookies: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: mocks.cookies }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
const unavailable = 'Authentication is temporarily unavailable. Please try again.'
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth-test.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key')
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'actor' })).toString('base64url')
  const session = { access_token: `header.${payload}.signature`, refresh_token: 'refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user: { id: 'actor' } }
  mocks.cookies.mockResolvedValue({ getAll: () => [{ name: 'sb-auth-test-auth-token', value: `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}` }], set: vi.fn() })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
it('returns null for a missing cookie session without contacting the provider', async () => {
  mocks.cookies.mockResolvedValue({ getAll: () => [], set: vi.fn() })
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
  expect(await getActionUserId()).toBeNull(); expect(fetch).not.toHaveBeenCalled()
})
it.each([400, 401, 403])('returns null for explicit SDK rejection %s', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Invalid token', code: 'bad_jwt' }), { status, headers: { 'content-type': 'application/json' } })))
  expect(await getActionUserId()).toBeNull()
})
it.each([429, 500, 503])('keeps provider %s failures retryable and generic', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Private provider details' }), { status, headers: { 'content-type': 'application/json' } })))
  await expect(getActionUserId()).rejects.toThrow(unavailable)
})
it('bounds real SDK requests and keeps transport errors generic', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn(async (_input, init: RequestInit) => {
    expect(init.signal).toBeInstanceOf(AbortSignal)
    throw new DOMException('Private timeout', 'AbortError')
  }))
  await expect(getActionUserId()).rejects.toThrow(unavailable)
  expect(timeout).toHaveBeenCalledWith(8000)
})
it('keeps invalid configuration retryable', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
  await expect(getActionUserId()).rejects.toThrow(unavailable)
})
it('returns only a verified SDK user', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'actor', aud: 'authenticated' }), { headers: { 'content-type': 'application/json' } })))
  expect(await getActionUserId()).toBe('actor')
})

it('preserves framework dynamic rendering control flow from cookies', async () => {
  const bailout = Object.assign(new Error('cookies require dynamic rendering'), { digest: 'DYNAMIC_SERVER_USAGE' });
  mocks.cookies.mockRejectedValue(bailout);
  await expect(getActionUserId()).rejects.toBe(bailout);
});

it('rejects a claimed actor mismatch after verification', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'actor', aud: 'authenticated' }), { headers: { 'content-type': 'application/json' } })))
  expect(await getActionUserId('other')).toBeNull()
})
