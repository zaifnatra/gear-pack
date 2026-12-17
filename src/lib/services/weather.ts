import { fetchWeatherForecast, geocodeLocationName } from '@/lib/ai/open-meteo'

export interface TripWeather {
  tempMax?: number
  tempMin?: number
  precipProb?: number
  condition?: string
  summary?: string
  error?: string
}

export async function getTripWeather(
  location: string,
  startDate: string,
  endDate?: string,
  coordinates?: { latitude: number; longitude: number },
): Promise<TripWeather> {
  try {
    if (!location && !coordinates) return { error: 'No location provided' }
    if (coordinates && (!Number.isFinite(coordinates.latitude) || Math.abs(coordinates.latitude) > 90 ||
      !Number.isFinite(coordinates.longitude) || Math.abs(coordinates.longitude) > 180))
      return { error: 'Choose valid trip coordinates.' }

    const start = Date.parse(startDate)
    const end = Date.parse(endDate || startDate)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
      return { error: 'Choose a valid date range.' }
    // 1. Geocode
    const candidates = coordinates ? [coordinates] : await geocodeLocationName(location, 1)
    if (!candidates || candidates.length === 0) {
      return { error: 'Location not found' }
    }
    const { latitude, longitude } = candidates[0]

    let startIso = startDate
    let endIso = endDate || startDate

    // Basic date cleanup if needed (open-meteo.ts handles it too)
    if (startIso.includes('T')) startIso = startIso.split('T')[0]
    if (endIso.includes('T')) endIso = endIso.split('T')[0]

    // Fetch
    const forecast = await fetchWeatherForecast({
      latitude,
      longitude,
      startDate: startIso,
      endDate: endIso,
      mode: 'daily',
    })

    if (!forecast.daily) {
      return { error: 'No forecast data available' }
    }

    const daily = forecast.daily as {
      temperature_2m_max: number[]
      temperature_2m_min: number[]
      precipitation_probability_max: number[]
      weather_code: number[]
    }

    const maxTemps = daily.temperature_2m_max
    const minTemps = daily.temperature_2m_min
    const precipProbs = daily.precipitation_probability_max
    const codes = daily.weather_code

    if (
      ![maxTemps, minTemps, precipProbs, codes].every(
        (values) => Array.isArray(values) && values.length > 0 && values.every(Number.isFinite),
      )
    )
      return { error: 'No forecast data available' }
    const tempMax = Math.max(...maxTemps)
    const tempMin = Math.min(...minTemps)
    const precipProb = Math.max(...precipProbs)
    const conditionCode = codes[0]

    // Map WMO code to string
    const condition = decodeWeatherCode(conditionCode)

    return {
      tempMax,
      tempMin,
      precipProb,
      condition,
      summary: forecast.summary?.headline,
    }
  } catch (e) {
    console.error('Weather Fetch Error:', e)
    return { error: 'Failed to load weather' }
  }
}

function decodeWeatherCode(code: number): string {
  // Simple WMO code mapping
  if (code === 0) return 'Clear sky'
  if (code === 1) return 'Mainly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code >= 45 && code <= 48) return 'Fog'
  if (code >= 51 && code <= 55) return 'Drizzle'
  if (code >= 56 && code <= 57) return 'Freezing Drizzle'
  if (code >= 61 && code <= 65) return 'Rain'
  if (code >= 66 && code <= 67) return 'Freezing Rain'
  if (code >= 71 && code <= 77) return 'Snow'
  if (code >= 80 && code <= 82) return 'Rain showers'
  if (code >= 85 && code <= 86) return 'Snow showers'
  if (code >= 96 && code <= 99) return 'Thunderstorm with hail'
  if (code === 95) return 'Thunderstorm'
  return 'Unknown'
}
