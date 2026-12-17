import type { Destination } from "@/lib/destinations";
import { geocodeLocationName } from "@/lib/ai/open-meteo";

export async function searchDestinations(
  query: string,
): Promise<
  { success: true; data: Destination[] } | { success: false; error: string }
> {
  const name = query.trim();
  if (name.length < 2 || name.length > 120 || /[\u0000-\u001f]/.test(name))
    return {
      success: false,
      error: "Enter a place name between 2 and 120 characters.",
    };
  try {
    const places = await geocodeLocationName(name, 6, "CA");
    const seen = new Set<string>();
    const data: Destination[] = places
      .filter(
        (place) =>
          place.countryCode === "CA" &&
          Math.abs(place.latitude) <= 90 &&
          Math.abs(place.longitude) <= 180,
      )
      .filter((place) => {
        const key =
          place.id !== undefined
            ? `geonames:${place.id}`
            : JSON.stringify([place.name, place.latitude, place.longitude]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((place) => ({
        id:
          place.id !== undefined
            ? `place:geonames:${place.id}`
            : `place:${place.latitude}:${place.longitude}:${place.name}`,
        kind: "place",
        name: place.name,
        location: [
          ...new Set(
            [place.name, place.admin2, place.admin1, place.country].filter(
              Boolean,
            ),
          ),
        ]
          .join(", ")
          .slice(0, 200),
        latitude: place.latitude,
        longitude: place.longitude,
        source: "GeoNames via Open-Meteo",
      }));
    const labels = new Map<string, number>();
    for (const place of data)
      labels.set(place.location, (labels.get(place.location) || 0) + 1);
    return {
      success: true,
      data: data.map((place) =>
        labels.get(place.location)! > 1
          ? {
              ...place,
              location: `${place.location.slice(0, 170)} · ${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`,
            }
          : place,
      ),
    };
  } catch {
    return {
      success: false,
      error:
        "Place search is unavailable. Try again or enter a location manually.",
    };
  }
}
