import { expect, it } from 'vitest'
import { forecastWindow } from '@/lib/forecast-window'
const now = new Date('2026-12-17T12:00:00Z')
it.each([['2026-06-28', '2026-06-28', 'Forecast unavailable for past trips.'], ['2027-01-02', '2027-01-02', 'Forecast available within 16 days of your trip.'], ['invalid', '2026-12-18', 'Choose a valid date range.']])('does not request unavailable range %s', (start, end, message) => {
  expect(forecastWindow(start, end, now)).toEqual({ available: false, message })
})
it('includes today through day fifteen and labels partial remaining ranges', () => {
  expect(forecastWindow('2026-12-17', '2027-01-01', now)).toMatchObject({ available: true, startDate: '2026-12-17', endDate: '2027-01-01', notice: undefined })
  expect(forecastWindow('2026-12-10', '2027-01-10', now)).toMatchObject({ available: true, startDate: '2026-12-17', endDate: '2027-01-01', notice: 'Forecast covers 2026-12-17 to 2027-01-01 only; other trip days are unavailable.' })
})
