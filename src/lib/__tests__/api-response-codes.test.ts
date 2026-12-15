import { expect, it } from 'vitest'
import { respond, type ServiceErrorCode } from '@/lib/api/respond'
it.each<[ServiceErrorCode, number]>([['BAD_REQUEST', 400], ['UNAUTHENTICATED', 401], ['FORBIDDEN', 403], ['NOT_FOUND', 404], ['CONFLICT', 409], ['RATE_LIMITED', 429], ['UNAVAILABLE', 503], ['INTERNAL_ERROR', 500]])('uses stable code %s regardless of message wording', async (code, status) => {
  const result = { success: false, code, error: 'Please try something else.' }
  const response = respond(result)
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual(result)
})
it('preserves success and existing untyped validation behavior', () => {
  expect(respond({ success: true, data: 'ok' }).status).toBe(200)
  expect(respond({ success: false, error: 'Choose valid dates.' }).status).toBe(400)
})
it.each(['Failed to fetch categories', 'Could not load the review queue.', 'Could not save the review decision.'])('preserves retry semantics for legacy service failure: %s', error => {
  expect(respond({ success: false, error }).status).toBe(503)
})
it.each(['Only the gear owner can make this decision.', 'Join this trip before viewing its gear.'])('maps legacy membership checks to forbidden: %s', error => {
  expect(respond({ success: false, error }).status).toBe(403)
})
