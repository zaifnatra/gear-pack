'use server'

import { createClient } from '@/lib/supabase/server'
import { redirect, unstable_rethrow } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { getAppOrigin, safeRedirectPath } from '@/lib/urls'
import { LoginSchema, RegistrationSchema, ResetSchema } from '@/lib/auth-schemas'
import { syncAuthUser } from '@/lib/services/users'
import { headers } from 'next/headers'
import { checkRateLimit } from '@/lib/rate-limit'

async function allowAuthAction(action: string, count: number) {
  const incoming = await headers()
  const ip = incoming.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  return (await checkRateLimit(`web:${action}:${ip}`, count, 15 * 60 * 1000)).allowed
}

export async function signIn(formData: FormData) {
  const parsed = LoginSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  try {
    if (!await allowAuthAction('login', 10)) return { success: false, error: 'Please wait before trying to sign in again.' }
    const { login, password } = parsed.data
    const email = login.includes('@')
      ? login
      : (await prisma.user.findUnique({ where: { username: login }, select: { email: true } }))
          ?.email
    if (!email) return { success: false, error: 'Invalid login credentials' }
    const supabase = await createClient({ timeoutMs: 8_000 })
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? { success: false, error: error.message } : { success: true }
  } catch (error) {
    unstable_rethrow(error)
    return { success: false, error: 'Could not sign in. Please try again.' }
  }
}

export async function signUp(formData: FormData) {
  const parsed = RegistrationSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  try {
    if (!await allowAuthAction('register', 5)) return { success: false, error: 'Please wait before trying to create an account again.' }
    const { email, username, password, fullName } = parsed.data
    const existing = await prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { username: true },
    })
    if (existing)
      return {
        success: false,
        error:
          existing.username === username
            ? 'Username already taken'
            : 'Email already registered. Try signing in.',
      }
    const supabase = await createClient({ timeoutMs: 8_000 })
    const callback = new URL('/auth/callback', getAppOrigin())
    const next = safeRedirectPath(typeof formData.get('next') === 'string' ? formData.get('next') as string : null)
    if (next !== '/dashboard') callback.searchParams.set('next', next)
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: callback.toString(),
        data: { full_name: fullName, username },
      },
    })
    if (error || !data.user)
      return { success: false, error: error?.message || 'Could not create your account.' }
    const profile = await syncAuthUser({ userId: data.user.id, email, username, fullName })
    if (!profile.success)
      return { success: false, error: profile.error || 'Could not create your profile.' }
    return { success: true, checkEmail: !data.session }
  } catch (error) {
    unstable_rethrow(error)
    return { success: false, error: 'Could not create your account. Please try again.' }
  }
}

export async function signOut() {
  try {
    const supabase = await createClient({ timeoutMs: 8_000 })
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.auth.signOut()
    if (error) return { success: false, error: 'Could not sign out. Please try again.' }
    if (user) {
      try {
        await prisma.user.update({ where: { id: user.id }, data: { backboardThreadId: null } })
      } catch (error) {
        unstable_rethrow(error)
        /* Signing out can succeed even when clearing optional AI state fails. */
      }
    }
  } catch (error) {
    unstable_rethrow(error)
    return { success: false, error: 'Could not sign out. Please try again.' }
  }
  redirect('/login')
}

export async function resetPassword(formData: FormData) {
  const parsed = ResetSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  try {
    if (!await allowAuthAction('reset', 5)) return { success: false, error: 'Please wait before requesting another reset link.' }
    const supabase = await createClient({ timeoutMs: 8_000 })
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${getAppOrigin()}/auth/callback?next=/dashboard/profile`,
    })
    return error ? { success: false, error: error.message } : { success: true }
  } catch (error) {
    unstable_rethrow(error)
    return { success: false, error: 'Could not send the reset link. Please try again.' }
  }
}
