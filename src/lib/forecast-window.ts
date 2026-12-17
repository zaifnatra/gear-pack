import { isCalendarDay } from '@/lib/calendar-date'

/** Forecasts cover today and the next 15 UTC itinerary days. */
export function forecastWindow(start: string, end: string, now = new Date()) {
  if (!isCalendarDay(start) || !isCalendarDay(end) || end < start)
    return { available: false as const, message: 'Choose a valid date range.' }
  const today = now.toISOString().slice(0, 10)
  const horizon = new Date(`${today}T00:00:00Z`)
  horizon.setUTCDate(horizon.getUTCDate() + 15)
  const last = horizon.toISOString().slice(0, 10)
  if (end < today) return { available: false as const, message: 'Forecast unavailable for past trips.' }
  if (start > last) return { available: false as const, message: 'Forecast available within 16 days of your trip.' }
  const startDate = start < today ? today : start
  const endDate = end > last ? last : end
  return {
    available: true as const, startDate, endDate,
    notice: startDate !== start || endDate !== end
      ? `Forecast covers ${startDate} to ${endDate} only; other trip days are unavailable.` : undefined,
  }
}
