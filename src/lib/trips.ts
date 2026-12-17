export interface TripSummary {
  id: string
  name: string
  location: string | null
  latitude?: number | null
  longitude?: number | null
  startDate: Date | string
  endDate: Date | string | null
  type: string
  difficulty: string
  distance: number | null
  elevationGain: number | null
  organizerId: string
  imageUrl?: string | null
  participants: { user: { id: string; fullName: string | null; avatarUrl: string | null } }[]
  _count: { gearList: number; participants?: number }
}

export type TripFilter = 'upcoming' | 'past' | 'all'

function day(value: Date | string) {
  const date = new Date(value)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

export function isPastTrip(trip: Pick<TripSummary, 'startDate' | 'endDate'>, now = new Date()) {
  return day(trip.endDate ?? trip.startDate) < day(now)
}

export function tripDayCount(start: Date | string, end: Date | string | null) {
  return end ? Math.max(1, Math.round((day(end) - day(start)) / 86_400_000) + 1) : 1
}

export function filterTrips(trips: TripSummary[], query: string, filter: TripFilter, now = new Date()) {
  const search = query.trim().toLowerCase()
  return trips.filter(trip => {
    const past = isPastTrip(trip, now)
    return (filter === 'all' || (filter === 'past' ? past : !past)) &&
      (!search || [trip.name, trip.location, trip.type.replaceAll('_', ' ')].some(value => value?.toLowerCase().includes(search)))
  }).sort((a, b) => {
    const pastA = isPastTrip(a, now)
    const pastB = isPastTrip(b, now)
    if (pastA !== pastB) return pastA ? 1 : -1
    return pastA ? day(b.startDate) - day(a.startDate) : day(a.startDate) - day(b.startDate)
  })
}
