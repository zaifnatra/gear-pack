import { LoginSchema, RegistrationSchema, ResetSchema } from '@/lib/auth-schemas'
import { getAppOrigin } from '@/lib/urls'
import { prisma } from '@/lib/prisma'
import { syncAuthUser } from '@/lib/services/users'
import { createClient as createSupabaseClient, type Session } from '@supabase/supabase-js'

const appOrigin = getAppOrigin()

function createStatelessClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, {
        ...init,
        signal: AbortSignal.any([AbortSignal.timeout(8_000), ...(init?.signal ? [init.signal] : [])]),
      }) },
    },
  )
}

const unavailable = () => ({ success: false as const, error: 'Authentication is temporarily unavailable. Please try again.', code: 'UNAVAILABLE' as const })
function isProviderFailure(error: { name: string; status?: number }) {
  return error.name !== 'AuthApiError' || ![400, 401, 403, 422].includes(error.status ?? 0)
}

function toSessionPayload(session: Session) {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    expires_at: session.expires_at,
    token_type: session.token_type,
  }
}

/**
 * Password login for native clients. Mirrors the web `signIn` action:
 * accepts a username or an email, resolves usernames server-side so the
 * mapping is never exposed, and returns the Supabase session tokens for the
 * app to store (the web keeps its cookie flow instead).
 */
export async function loginWithPassword(login: string, password: string) {
  try {
    const parsed = LoginSchema.safeParse({ login, password })
    if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
    login = parsed.data.login
    const isEmail = login.includes('@')
    let email = login

    if (!isEmail) {
      const user = await prisma.user.findUnique({
        where: { username: login },
      })

      if (!user) {
        return { success: false, error: 'Invalid login credentials' }
      }
      email = user.email
    }

    const supabase = createStatelessClient()
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })

    if (error || !data.session) {
      if (error && isProviderFailure(error)) return unavailable()
      return { success: false, error: error?.message ?? 'Invalid login credentials' }
    }

    return { success: true, data: { session: toSessionPayload(data.session) } }
  } catch {
    console.error(JSON.stringify({ event: 'native_login_failed' }))
    return unavailable()
  }
}

/**
 * Registration for native clients. Mirrors the web `signUp` action:
 * pre-checks username/email uniqueness in Prisma, creates the Supabase auth
 * user, and creates the Prisma User row (reserving the username even before
 * email confirmation).
 */
export async function register(input: {
  email: string
  username: string
  password: string
  fullName: string
}) {
  try {
    const parsed = RegistrationSchema.safeParse(input)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
    input = parsed.data
    const existingUser = await prisma.user.findUnique({
      where: { username: input.username },
    })

    if (existingUser) {
      return { success: false, error: 'Username already taken' }
    }

    const existingEmail = await prisma.user.findUnique({
      where: { email: input.email },
    })

    if (existingEmail) {
      return { success: false, error: 'Email already registered. Try signing in.' }
    }

    const supabase = createStatelessClient()
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        emailRedirectTo: `${appOrigin}/auth/callback`,
        data: {
          full_name: input.fullName,
          username: input.username,
        },
      },
    })

    if (error) {
      if (isProviderFailure(error)) return unavailable()
      return { success: false, error: error.message }
    }

    if (!data.user) {
      return { success: false, error: 'Failed to create account' }
    }

    const profile = await syncAuthUser({ userId: data.user.id, email: input.email, username: input.username, fullName: input.fullName })
    if (!profile.success) return profile

    return {
      success: true,
      data: {
        checkEmail: !data.session,
        session: data.session ? toSessionPayload(data.session) : null,
      },
    }
  } catch {
    console.error(JSON.stringify({ event: 'native_registration_failed' }))
    return unavailable()
  }
}

export async function requestPasswordReset(email: string) {
  try {
    const parsed = ResetSchema.safeParse({ email })
    if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
    email = parsed.data.email
    const supabase = createStatelessClient()
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${appOrigin}/auth/callback?next=/dashboard/profile`, // Redirect to profile to set new password
    })

    if (error) {
      if (isProviderFailure(error)) return unavailable()
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch {
    console.error(JSON.stringify({ event: 'native_password_reset_failed' }))
    return unavailable()
  }
}

/**
 * Server-side part of logout: clears the user's AI thread, matching the web
 * `signOut` action. Token revocation itself happens client-side via
 * `supabase.auth.signOut()` in the app.
 */
export async function clearSessionState(userId: string) {
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { backboardThreadId: null },
    })
    return { success: true }
  } catch (e) {
    console.error('Failed to clear AI thread on logout', e)
    return { success: false, error: 'Failed to clear session state' }
  }
}
