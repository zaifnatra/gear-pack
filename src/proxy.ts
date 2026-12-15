import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const isDashboard = request.nextUrl.pathname.startsWith('/dashboard')
  if (!url || !key) {
    return isDashboard ? NextResponse.redirect(new URL('/login', request.url)) : NextResponse.next()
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
  const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
  if ((isDashboard && !user) || (request.nextUrl.pathname === '/login' && user)) {
    const destination = new URL(user ? '/dashboard' : '/login', request.url)
    if (!user) destination.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)
    const redirect = NextResponse.redirect(destination)
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie))
    return redirect
  }
  return response
}

export const config = { matcher: ['/dashboard/:path*', '/login'] }
