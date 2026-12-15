import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase } from '@/test/db'
const signup = vi.hoisted(() => vi.fn())
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { signUp: signup } }) }))
import { register } from '@/lib/services/auth'
const input = { email: 'native@example.com', username: 'native_explorer', password: 'password123', fullName: 'Native Explorer' }
beforeEach(async () => { await cleanDatabase(); signup.mockReset(); signup.mockResolvedValue({ error: null, data: { user: { id: 'native-user' }, session: null } }) })
afterEach(() => vi.restoreAllMocks())
afterAll(cleanDatabase)
it('recovers concurrent native registrations for the same provider user with one profile', async () => {
  const results = await Promise.all(Array.from({ length: 4 }, () => register(input)))
  expect(results.every(result => result.success)).toBe(true)
  expect(await prisma.user.count()).toBe(1)
  expect((await prisma.user.findUniqueOrThrow({ where: { id: 'native-user' } })).username).toBe(input.username)
})
it('does not recreate a provider account with persisted deletion intent', async () => {
  signup.mockImplementationOnce(async () => { await prisma.accountDeletionJob.create({ data: { userId: 'native-user', status: 'FAILED' } }); return { error: null, data: { user: { id: 'native-user' }, session: null } } })
  const result = await register(input)
  expect(result.success).toBe(false)
  expect('error' in result ? result.error : undefined).toMatch(/deleted/)
  expect(await prisma.user.count()).toBe(0)
})
