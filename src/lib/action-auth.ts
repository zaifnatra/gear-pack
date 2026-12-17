import { createClient } from '@/lib/supabase/server'
import { unstable_rethrow } from 'next/navigation'

/** Resolve the caller from the session, never from a client-supplied ID. */
export async function getActionUserId(claimedId?: string) {
  try {
    const supabase = await createClient({ timeoutMs: 8_000 })
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()
    if (error) {
      if (error.name === 'AuthSessionMissingError' ||
        (error.name === 'AuthApiError' && [400, 401, 403].includes(error.status ?? 0))) return null
      throw error
    }
    if (!user || (claimedId !== undefined && claimedId !== user.id)) return null
    return user.id
  } catch (error) {
    unstable_rethrow(error)
    throw new Error('Authentication is temporarily unavailable. Please try again.')
  }
}

export const unauthorizedAction = {
  success: false as const,
  data: undefined,
  error: 'Sign in to continue.',
}
