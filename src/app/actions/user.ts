'use server'

import { deleteAccount as deleteAccountService } from '@/lib/services/users'
import { createClient } from '@/lib/supabase/server'
import { redirect, unstable_rethrow } from 'next/navigation'
import { getActionUserId } from '@/lib/action-auth'

export async function deleteAccount(expectedActorId?: string) {
  let deleted = false

  try {
    let actorId: string | null
    try {
      actorId = await getActionUserId(expectedActorId)
    } catch (error) {
      unstable_rethrow(error)
      return { success: false, error: 'Authentication is temporarily unavailable. Please try again.' }
    }
    if (!actorId) return { success: false, error: 'Unauthorized' }
    const supabase = await createClient({ timeoutMs: 8_000 })

    // 1. Delete application data + Supabase auth user
    const result = await deleteAccountService(actorId)
    if (!result.success) {
      return result
    }
    deleted = true

    // 2. Sign out from Supabase
    await supabase.auth.signOut()

    // 3. Redirect to home
  } catch (error) {
    unstable_rethrow(error)
    console.error('Failed to delete account:', error)
    if (!deleted) {
      return { success: false, error: 'Failed to delete account' }
    }
  }

  redirect('/')
}
