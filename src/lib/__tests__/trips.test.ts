import { describe, it, expect } from 'vitest'
import { filterTrips, isPastTrip, tripDayCount, type TripSummary } from '../trips'

const now = new Date('2026-12-13T18:00:00Z')
const trip: TripSummary = { id: '1', name: 'Ridge walk', location: 'Algonquin', startDate: '2026-12-12', endDate: '2026-12-14', type: 'DAY_HIKE', difficulty: 'EASY', distance: 10, elevationGain: 100, organizerId: 'user', participants: [], _count: { gearList: 0 } }

describe('trip discovery', () => {
  it('keeps ongoing trips and trips ending today in upcoming', () => {
    expect(isPastTrip(trip, now)).toBe(false)
    expect(isPastTrip({ ...trip, endDate: '2026-12-13' }, now)).toBe(false)
    expect(isPastTrip({ ...trip, endDate: '2026-12-12' }, now)).toBe(true)
  })
  it('treats day trips as completed after the start day', () => {
    expect(isPastTrip({ ...trip, startDate: '2026-12-12', endDate: null }, now)).toBe(true)
  })
  it('combines location and type searches with trip status', () => {
    expect(filterTrips([trip], ' algonquin ', 'upcoming', now)).toEqual([trip])
    expect(filterTrips([trip], 'day hike', 'all', now)).toEqual([trip])
    expect(filterTrips([trip], '', 'past', now)).toEqual([])
  })
  it('orders upcoming trips first and completed trips most recent first', () => {
    const past = { ...trip, id: '2', startDate: '2026-11-01', endDate: null }
    const recent = { ...past, id: '3', startDate: '2026-12-01' }
    const items = [past, recent, trip]
    expect(filterTrips(items, '', 'all', now).map(item => item.id)).toEqual(['1', '3', '2'])
    expect(items.map(item => item.id)).toEqual(['2', '3', '1'])
  })
  it('counts calendar days inclusively across daylight saving transitions', () => {
    expect(tripDayCount('2026-03-07', '2026-03-09')).toBe(3)
    expect(tripDayCount('2026-11-01', null)).toBe(1)
    expect(tripDayCount('2026-11-01', '2026-11-01')).toBe(1)
  })
})
