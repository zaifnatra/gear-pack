import type { Instrumentation } from 'next'

export const onRequestError: Instrumentation.onRequestError = (error, _request, context) => {
  const digest = error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(error.digest) ? error.digest : undefined
  console.error(JSON.stringify({ event: 'request_error', route: context.routePath, type: context.routeType, digest }))
}
