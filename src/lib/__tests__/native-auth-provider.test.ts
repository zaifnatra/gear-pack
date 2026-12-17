import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getApiUser } from '@/lib/supabase/api'
const request = (header = 'Bearer token') => new Request('http://localhost/api/v1/me', { headers: { authorization: header } })
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth-test.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
async function expectUnavailable(result: Awaited<ReturnType<typeof getApiUser>>) {
  expect(result && 'response' in result).toBe(true)
  if (!result || !('response' in result)) throw new Error('Expected unavailable response')
  expect(result.response.status).toBe(503)
  expect(await result.response.json()).toEqual({ success: false, code: 'UNAVAILABLE', error: 'Authentication is temporarily unavailable. Please try again.' })
}
it.each(['', 'Basic token', 'Bearer '])('rejects missing bearer %j without configuration or provider access', async header => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
  expect(await getApiUser(request(header))).toBeNull(); expect(fetch).not.toHaveBeenCalled()
})
it.each([['NEXT_PUBLIC_SUPABASE_URL', ''], ['NEXT_PUBLIC_SUPABASE_URL', 'invalid'], ['NEXT_PUBLIC_SUPABASE_ANON_KEY', '']])('maps invalid configuration %s to a safe 503', async (name, value) => {
  vi.stubEnv(name, value); await expectUnavailable(await getApiUser(request()))
})
it.each([400, 401, 403])('keeps explicit token rejection %s as unauthenticated', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Invalid token', code: 'bad_jwt' }), { status, headers: { 'content-type': 'application/json' } })))
  expect(await getApiUser(request())).toBeNull()
})
it.each([429, 500, 503])('maps provider status %s to a safe retry response', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Private provider details' }), { status, headers: { 'content-type': 'application/json' } })))
  await expectUnavailable(await getApiUser(request()))
})
it('maps a real SDK transport failure to 503', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('private transport failure') }))
  await expectUnavailable(await getApiUser(request()))
})
it('passes a bounded abort signal and maps aborted authentication to 503', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn(async (_input, init: RequestInit) => {
    expect(init.signal).toBeInstanceOf(AbortSignal)
    throw new DOMException('Private timeout', 'AbortError')
  }))
  await expectUnavailable(await getApiUser(request()))
  expect(timeout).toHaveBeenCalledWith(8000)
})
it('returns only a verified SDK user and the supplied access token', async () => {
  const user = { id: 'actor', aud: 'authenticated', role: 'authenticated', email: 'actor@example.com' }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(user), { status: 200, headers: { 'content-type': 'application/json' } })))
  expect(await getApiUser(request())).toMatchObject({ user: { id: 'actor' }, accessToken: 'token' })
})
