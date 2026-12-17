import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
let requestCookie = ''
const request = () => new NextRequest('https://gearpack.test/dashboard/trips?filter=past', { headers: { cookie: requestCookie } })
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth-test.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key')
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'actor' })).toString('base64url')
  const session = { access_token: `header.${payload}.signature`, refresh_token: 'refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user: { id: 'actor' } }
  requestCookie = `sb-auth-test-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
it('returns null for a missing cookie session without contacting the provider', async () => {
  requestCookie = ''
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
  expect((await proxy(request())).headers.get('location')).toContain('/login?next='); expect(fetch).not.toHaveBeenCalled()
})
it.each([400, 401, 403])('returns null for explicit SDK rejection %s', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Invalid token', code: 'bad_jwt' }), { status, headers: { 'content-type': 'application/json' } })))
  expect((await proxy(request())).headers.get('location')).toContain('/login?next=')
})
it.each([429, 500, 503])('keeps provider %s failures retryable and generic', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ msg: 'Private provider details' }), { status, headers: { 'content-type': 'application/json' } })))
  expect((await proxy(request())).headers.get('location')).toBeNull()
})
it('bounds real SDK requests and keeps transport errors generic', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn(async (_input, init: RequestInit) => {
    expect(init.signal).toBeInstanceOf(AbortSignal)
    throw new DOMException('Private timeout', 'AbortError')
  }))
  expect((await proxy(request())).headers.get('location')).toBeNull()
  expect(timeout).toHaveBeenCalledWith(8000)
})
it('keeps invalid configuration retryable', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
  expect((await proxy(request())).headers.get('location')).toBeNull()
})
it('returns only a verified SDK user', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'actor', aud: 'authenticated' }), { headers: { 'content-type': 'application/json' } })))
  expect((await proxy(request())).headers.get('x-middleware-next')).toBe('1')
})

