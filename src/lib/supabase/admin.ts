import { createClient as createSupabaseClient } from '@supabase/supabase-js'

/** Privileged server-only client. Every provider request has an abort deadline. */
export function createAdminClient(options: { signal?: AbortSignal; timeoutMs?: number } = {}) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceRoleKey) return null
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, {
        ...init,
        signal: AbortSignal.any([AbortSignal.timeout(options.timeoutMs ?? 10_000), ...(options.signal ? [options.signal] : []), ...(init?.signal ? [init.signal] : [])]),
      }),
    },
  })
}
