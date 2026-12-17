import type { Destination } from '@/lib/destinations';
import { geocodeLocationName } from '@/lib/ai/open-meteo';

export async function searchDestinations(query: string): Promise<{ success: true; data: Destination[] } | { success: false; error: string }> {
  const name = query.trim();
  if (name.length < 2 || name.length > 120 || /[\u0000-\u001f]/.test(name)) return { success: false, error: 'Enter a place name between 2 and 120 characters.' };
  try {
    const places = await geocodeLocationName(name, 6, 'CA');
    return { success: true, data: places.filter(place => place.countryCode === 'CA' &&
      Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180).map(place => ({
      id: `place:${place.latitude}:${place.longitude}:${place.name}`,
      kind: 'place', name: place.name,
      location: [place.name, place.admin1, place.country].filter(Boolean).join(', ').slice(0, 200),
      latitude: place.latitude, longitude: place.longitude,
      source: 'GeoNames via Open-Meteo',
    })) };
  } catch { return { success: false, error: 'Place search is unavailable. Try again or enter a location manually.' }; }
}
