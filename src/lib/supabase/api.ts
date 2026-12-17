import { respond } from '@/lib/api/respond'
import type { NextResponse } from 'next/server'
import { createClient as createSupabaseClient, type User } from '@supabase/supabase-js'

/**
 * Auth helper for /api/v1 route handlers.
 *
 * Native clients (the iOS app) authenticate directly with Supabase and send
 * their access token as `Authorization: Bearer <jwt>` on every API call —
 * there are no auth cookies on this path.
 */
export function getBearerToken(request: Request): string | null {
    const header = request.headers.get('authorization')
    if (!header?.startsWith('Bearer ')) return null
    const token = header.slice('Bearer '.length).trim()
    return token || null
}

export async function getApiUser(
    request: Request
): Promise<{ user: User; accessToken: string } | null | { response: NextResponse }> {
    const token = getBearerToken(request)
    if (!token) return null

    const unavailable = () => ({ response: respond({ success: false, code: 'UNAVAILABLE', error: 'Authentication is temporarily unavailable. Please try again.' }) })
    try {
        const supabase = createSupabaseClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            {
                auth: { autoRefreshToken: false, persistSession: false },
                global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, {
                    ...init,
                    signal: AbortSignal.any([AbortSignal.timeout(8_000), ...(init?.signal ? [init.signal] : [])]),
                }) },
            }
        )
        const { data, error } = await supabase.auth.getUser(token)
        if (error) {
            // Only an explicit credential rejection should ask the native client
            // to sign in again. Provider, transport and configuration failures retry.
            if (error.name === 'AuthSessionMissingError' ||
                (error.name === 'AuthApiError' && [400, 401, 403].includes(error.status ?? 0))) return null
            return unavailable()
        }
        if (!data.user) return unavailable()
        return { user: data.user, accessToken: token }
    } catch {
        return unavailable()
    }
}
