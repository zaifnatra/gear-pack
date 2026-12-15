import { createClient } from '@/lib/supabase/server'

/** Resolve the caller from the session, never from a client-supplied ID. */
export async function getActionUserId(claimedId?: string) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()
    if (error || !user || (claimedId !== undefined && claimedId !== user.id)) return null
    return user.id
  } catch {
    return null
  }
}

export const unauthorizedAction = {
  success: false as const,
  data: undefined,
  error: 'Sign in to continue.',
}
