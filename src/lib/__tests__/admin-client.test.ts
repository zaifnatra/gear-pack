import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ client: vi.fn((_url: string, _key: string, options: { global: { fetch: typeof fetch } }) => ({ options })) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.client }))
import { createAdminClient } from '@/lib/supabase/admin'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); mocks.client.mockClear() })
describe('admin provider deadlines', () => {
  it('fails safely when admin operations are not configured', () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    expect(createAdminClient()).toBeNull()
    expect(mocks.client).not.toHaveBeenCalled()
  })
  it('aborts hung fetches and preserves caller cancellation', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-only-key')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.test')
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init!.signal!
      if (signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })))
    createAdminClient({ timeoutMs: 10 })
    const request = mocks.client.mock.calls[0][2].global.fetch
    await expect(request('https://project.test/auth')).rejects.toThrow()
    const cancellation = new AbortController()
    cancellation.abort(new Error('Caller canceled'))
    await expect(request('https://project.test/auth', { signal: cancellation.signal })).rejects.toThrow('Caller canceled')
  })
})
