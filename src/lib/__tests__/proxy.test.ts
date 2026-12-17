import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), getUser: vi.fn() }))
vi.mock('@supabase/ssr', () => ({ createServerClient: mocks.createClient }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://synthetic.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'synthetic-public-key')
  mocks.createClient.mockImplementation(() => ({ auth: { getUser: mocks.getUser } }))
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'synthetic-user' } } })
})
afterEach(() => vi.unstubAllEnvs())

const request = (path: string) => new NextRequest(`https://gear-pack.vercel.app${path}`)
const login = (next: string) => request(`/login?next=${encodeURIComponent(next)}`)

describe('session proxy destinations', () => {
  it('keeps an already signed-in demo user on the trip review path', async () => {
    const response = await proxy(request('/login?view=signup&next=%2Fdashboard%2Ftrips%2Fimport&demo=trip'))
    expect(response.headers.get('location')).toBe('https://gear-pack.vercel.app/dashboard/trips/import')
  })
  it('uses demo=trip as the destination even when next is absent or different', async () => {
    for (const query of ['demo=trip', 'demo=trip&next=%2Fmarketplace']) {
      const response = await proxy(request(`/login?${query}`))
      expect(response.headers.get('location')).toBe('https://gear-pack.vercel.app/dashboard/trips/import')
    }
  })
  it('preserves a validated internal return path, query and section', async () => {
    const response = await proxy(login('/dashboard/trips/synthetic?chat=open#crew-check'))
    expect(response.headers.get('location')).toBe('https://gear-pack.vercel.app/dashboard/trips/synthetic?chat=open#crew-check')
  })
  it.each(['https://external.invalid/path', '//external.invalid/path', '/\\external.invalid', '/login', '/login/?next=%2Fmarketplace', '/%6cogin', '/one/../login'])('falls back safely for an external or looping return path: %s', async next => {
    const response = await proxy(login(next))
    expect(response.headers.get('location')).toBe('https://gear-pack.vercel.app/dashboard')
  })
  it('copies refreshed session cookies onto the chosen destination', async () => {
    mocks.getUser.mockImplementationOnce(async () => {
      const cookies = mocks.createClient.mock.calls[0][2].cookies
      cookies.setAll([{ name: 'synthetic-auth', value: 'refreshed', options: { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: 3600 } }])
      return { data: { user: { id: 'synthetic-user' } } }
    })
    const response = await proxy(login('/marketplace/synthetic'))
    expect(response.headers.get('location')).toBe('https://gear-pack.vercel.app/marketplace/synthetic')
    expect(response.cookies.get('synthetic-auth')).toMatchObject({ value: 'refreshed', path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: 3600 })
  })
  it('keeps a signed-out user on the login page', async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null } })
    const response = await proxy(login('/dashboard/trips/import'))
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })
  it.each(['/login?next=%2Fdashboard%2Fprofile', '/dashboard/profile'])('rejects a user accompanied by an auth error on %s', async path => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: { id: 'synthetic-user' } }, error: { name: 'AuthApiError', status: 401 } })
    const response = await proxy(request(path))
    if (path.startsWith('/login')) {
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('x-middleware-next')).toBe('1')
    } else {
      const destination = new URL(response.headers.get('location')!)
      expect(destination.pathname).toBe('/login')
      expect(destination.searchParams.get('next')).toBe('/dashboard/profile')
    }
  })
  it.each(['signed-out'])('preserves protected path and query while redirecting %s visitors to login', async mode => {
    if (mode === 'unconfigured') vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')
    else if (mode === 'provider-failure') mocks.getUser.mockRejectedValueOnce(new Error('offline'))
    else mocks.getUser.mockResolvedValueOnce({ data: { user: null } })
    const response = await proxy(request('/dashboard/trips/import?source=synthetic'))
    const destination = new URL(response.headers.get('location')!)
    expect(destination.pathname).toBe('/login')
    expect(destination.searchParams.get('next')).toBe('/dashboard/trips/import?source=synthetic')
  })
})

it.each(['unconfigured', 'provider-failure', 'constructor-failure'])('defers uncertain %s authentication to the protected layout', async mode => {
  if (mode === 'unconfigured') vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')
  if (mode === 'provider-failure') mocks.getUser.mockRejectedValueOnce(new Error('offline'))
  if (mode === 'constructor-failure') mocks.createClient.mockImplementationOnce(() => { throw new Error('config') })
  const response = await proxy(request('/dashboard/trips?filter=past'))
  expect(response.headers.get('location')).toBeNull()
  expect(response.headers.get('x-middleware-next')).toBe('1')
})
