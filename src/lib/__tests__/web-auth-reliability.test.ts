import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  client: vi.fn(), login: vi.fn(), signup: vi.fn(), reset: vi.fn(), user: vi.fn(), logout: vi.fn(),
  existing: vi.fn(), update: vi.fn(), sync: vi.fn(), headers: vi.fn(), quota: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findFirst: mocks.existing, update: mocks.update } } }))
vi.mock('@/lib/services/users', () => ({ syncAuthUser: mocks.sync }))
vi.mock('next/headers', () => ({ headers: mocks.headers }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mocks.quota }))
import { signIn, signUp, resetPassword, signOut } from '@/app/actions/auth'
const form = (values: Record<string, string>) => {
  const result = new FormData()
  for (const [key, value] of Object.entries(values)) result.set(key, value)
  return result
}
const login = () => signIn(form({ login: 'actor@example.com', password: 'password123' }))
const signup = () => signUp(form({ email: 'actor@example.com', username: 'actor', fullName: 'Actor', password: 'password123' }))
const reset = () => resetPassword(form({ email: 'actor@example.com' }))
beforeEach(() => {
  vi.resetAllMocks()
  mocks.headers.mockResolvedValue({ get: () => null })
  mocks.quota.mockResolvedValue({ allowed: true })
  mocks.client.mockResolvedValue({ auth: { signInWithPassword: mocks.login, signUp: mocks.signup, resetPasswordForEmail: mocks.reset, getUser: mocks.user, signOut: mocks.logout } })
  mocks.login.mockResolvedValue({ error: null })
  mocks.signup.mockResolvedValue({ data: { user: { id: 'actor' }, session: null }, error: null })
  mocks.reset.mockResolvedValue({ error: null })
  mocks.user.mockResolvedValue({ data: { user: { id: 'actor' } }, error: null })
  mocks.logout.mockResolvedValue({ error: null })
  mocks.existing.mockResolvedValue(null)
  mocks.sync.mockResolvedValue({ success: true })
  mocks.update.mockResolvedValue({})
})
it.each([['login', login], ['signup', signup], ['reset', reset]] as const)('bounds %s provider requests', async (_name, action) => {
  expect(await action()).toMatchObject({ success: true })
  expect(mocks.client).toHaveBeenCalledWith({ timeoutMs: 8000 })
})
it.each(['client', 'user', 'logout'] as const)('returns a retryable signout failure when %s throws', async operation => {
  mocks[operation].mockRejectedValueOnce(new TypeError('private transport details'))
  expect(await signOut()).toEqual({ success: false, error: 'Could not sign out. Please try again.' })
  expect(mocks.update).not.toHaveBeenCalled()
})
it('keeps signout retryable after provider rejection', async () => {
  mocks.logout.mockResolvedValueOnce({ error: new Error('provider failure') })
  expect(await signOut()).toEqual({ success: false, error: 'Could not sign out. Please try again.' })
  expect(mocks.update).not.toHaveBeenCalled()
})
it('redirects after successful signout even if optional AI cleanup fails', async () => {
  mocks.update.mockRejectedValueOnce(new Error('storage unavailable'))
  await expect(signOut()).rejects.toMatchObject({ digest: 'NEXT_REDIRECT;replace;/login;307;' })
  expect(mocks.client).toHaveBeenCalledWith({ timeoutMs: 8000 })
  expect(mocks.logout).toHaveBeenCalledOnce()
})
it.each([['login', login], ['signup', signup], ['reset', reset], ['logout', signOut]] as const)('preserves %s framework control flow', async (_name, action) => {
  const signal = Object.assign(new Error('dynamic render'), { digest: 'DYNAMIC_SERVER_USAGE' })
  mocks.client.mockRejectedValueOnce(signal)
  await expect(action()).rejects.toBe(signal)
})
