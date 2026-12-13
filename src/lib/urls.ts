export function getAppOrigin(fallback = 'http://localhost:3000') {
  const value = process.env.NEXT_PUBLIC_APP_ORIGIN || fallback
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('App origin must use http or https')
  return url.origin
}

export function safeRedirectPath(value: string | null | undefined, fallback = '/dashboard') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) return fallback
  try {
    const base = 'https://gearpack.invalid'
    const url = new URL(value, base)
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback
  } catch {
    return fallback
  }
}
