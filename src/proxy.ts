import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { safeRedirectPath } from '@/lib/urls'

function signInDestination(request: NextRequest) {
  const destination = new URL('/login', request.url)
  destination.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)
  return destination
}

function signedInDestination(request: NextRequest) {
  const next = request.nextUrl.searchParams.get('demo') === 'trip'
    ? '/dashboard/trips/import'
    : safeRedirectPath(request.nextUrl.searchParams.get('next'))
  const destination = new URL(next, request.url)
  try {
    // Keep login and encoded/trailing-slash variants from sending an
    // authenticated visitor back through this same redirect.
    if (decodeURIComponent(destination.pathname).replace(/\/+$/, '') !== '/login') return destination
  } catch { /* Malformed path escapes use the default destination. */ }
  return new URL('/dashboard', request.url)
}

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const isDashboard = request.nextUrl.pathname.startsWith('/dashboard')
  if (!url || !key) {
    return isDashboard ? NextResponse.redirect(signInDestination(request)) : NextResponse.next()
  }

  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookies) {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { data: { user: authenticatedUser }, error: authError } = await supabase.auth.getUser()
    .catch(() => ({ data: { user: null }, error: true }))
  const user = authError ? null : authenticatedUser
  if ((isDashboard && !user) || (request.nextUrl.pathname === '/login' && user)) {
    const destination = user ? signedInDestination(request) : signInDestination(request)
    const redirect = NextResponse.redirect(destination)
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie))
    return redirect
  }
  return response
}

export const config = { matcher: ['/dashboard/:path*', '/login'] }
