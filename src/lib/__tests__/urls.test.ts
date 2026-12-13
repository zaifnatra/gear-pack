import { describe, it, expect } from 'vitest'
import { safeRedirectPath } from '../urls'

describe('authentication return paths', () => {
  it('preserves local paths and their query strings', () => {
    expect(safeRedirectPath('/dashboard/trips/123?chat=open')).toBe('/dashboard/trips/123?chat=open')
  })
  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/dashboard\nLocation: bad', '', undefined])('rejects unsafe path %s', value => {
    expect(safeRedirectPath(value)).toBe('/dashboard')
  })
})
