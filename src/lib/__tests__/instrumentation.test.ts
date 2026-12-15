import { afterEach, expect, it, vi } from 'vitest'
import { onRequestError } from '@/instrumentation'

afterEach(() => vi.restoreAllMocks())
it('logs route templates while excluding request and error secrets', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  onRequestError(new Error('private-error'), { path: '/trip/private?token=secret', method: 'POST', headers: { authorization: 'private-key' } }, { routerKind: 'App Router', routePath: '/trip/[id]', routeType: 'route', revalidateReason: undefined })
  expect(log).toHaveBeenCalledWith('{"event":"request_error","route":"/trip/[id]","type":"route"}')
})
