import { describe, expect, it } from 'vitest'
import { GearSchema, TripSchema } from '@/lib/api/schemas'
import { RegistrationSchema } from '@/lib/auth-schemas'

describe('input validation shared by web and API', () => {
  it.each(['javascript:alert(1)', 'data:text/html,test', 'ftp://example.com/file'])('rejects unsafe link %s', url => {
    expect(TripSchema.safeParse({ name: 'Trip', startDate: '2027-01-01', type: 'DAY_HIKE', difficulty: 'EASY', externalUrl: url }).success).toBe(false)
    expect(GearSchema.safeParse({ name: 'Tent', categoryId: 'shelter', imageUrl: url }).success).toBe(false)
  })
  it('accepts HTTPS image and trail links', () => {
    expect(GearSchema.safeParse({ name: 'Tent', categoryId: 'shelter', imageUrl: 'https://example.com/photo.jpg' }).success).toBe(true)
    expect(TripSchema.safeParse({ name: 'Trip', startDate: '2027-01-01', type: 'DAY_HIKE', difficulty: 'EASY', externalUrl: 'https://example.com/trail' }).success).toBe(true)
  })
  it('uses one password and username policy for registration', () => {
    const input = { email: 'user@example.com', fullName: 'Explorer', username: 'explorer', password: 'password123' }
    expect(RegistrationSchema.safeParse(input).success).toBe(true)
    expect(RegistrationSchema.safeParse({ ...input, password: 'short' }).success).toBe(false)
    expect(RegistrationSchema.safeParse({ ...input, username: 'two words' }).success).toBe(false)
  })
})
