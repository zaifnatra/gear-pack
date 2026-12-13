'use server'

import { getActionUserId } from '@/lib/action-auth'

import * as weatherService from '@/lib/services/weather'

export type TripWeather = weatherService.TripWeather

export async function getTripWeather(
  location: string,
  startDate: string,
  endDate?: string,
): Promise<TripWeather> {
  if (!(await getActionUserId())) return { error: 'Sign in to view the forecast.' }
  return weatherService.getTripWeather(location, startDate, endDate)
}
