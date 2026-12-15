import { persistAssistantTurn } from "@/lib/services/assistantTurns";
import { prisma } from "@/lib/prisma";
import { TripType, Difficulty, Prisma } from "@prisma/client";
import { createTrip as createValidatedTrip } from "@/lib/services/trips";
import { addGearPlanToTrip } from "@/lib/services/tripGear";
import {
  applyPreferenceUpdates,
  normalizePreferenceStore,
} from "@/lib/ai/preferences";
import type { PreferenceKey, PreferenceUpdate } from "@/lib/ai/preferences";
import { fetchWeatherForecast } from "@/lib/ai/open-meteo";

// Tool 1: Create Trip
interface CreateTripParams {
  name: string;
  location: string;
  startDate: string; // ISO string
  endDate: string; // ISO string
  type: TripType;
  difficulty: Difficulty;
  distance: number;
  elevationGain: number;
  description: string;
  externalUrl?: string;
  latitude?: number;
  longitude?: number;
}

export async function createTrip(userId: string, params: CreateTripParams) {
  try {
    const result = await createValidatedTrip(userId, params);
    if (!result.success || !result.data) return result;
    const trip = result.data;

    // Auto-fetch weather to enforce brand requirement
    let weatherData = null;
    if (params.latitude != null && params.longitude != null) {
      try {
        // Reuse existing weather logic (daily by default for general trip view)
        const weatherRes = await getWeatherForecast({
          latitude: params.latitude,
          longitude: params.longitude,
          startDate: params.startDate,
          endDate: params.endDate,
          tripType: "OTHER", // Default to daily for summary
        });
        if (weatherRes.success) {
          weatherData = weatherRes;
        }
      } catch {
        console.error(JSON.stringify({ event: "ai_trip_weather_failed" }));
      }
    }

    return {
      success: true,
      tripId: trip.id,
      message: `Trip "${trip.name}" created successfully!`,
      weather: weatherData
        ? weatherData
        : "Weather could not be fetched (missing coordinates or error).",
    };
  } catch {
    console.error(JSON.stringify({ event: "ai_trip_creation_failed" }));
    return { success: false, error: "Failed to create trip in database." };
  }
}

// Tool 2: Get User Gear
export async function getUserGear(userId: string) {
  try {
    const gear = await prisma.gearItem.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { category: { name: "asc" } },
    });

    if (!gear || gear.length === 0) return [];

    // Format for AI as compact strings to save huge amounts of tokens
    // Format: "Item Name (Category) [ID: uuid] - Weight"
    return gear.map((item) => {
      const weight = item.weightGrams ? `${item.weightGrams}g` : "?";
      const temp = item.tempRating ? ` ${item.tempRating}F` : "";
      return `${item.name} (${item.category.name}) [ID: ${item.id}] - ${weight}${temp}`;
    });
  } catch {
    console.error(JSON.stringify({ event: "ai_gear_read_failed" }));
    return { success: false, error: "Failed to fetch gear." };
  }
}

// Tool 3: Add Gear to Trip
interface AddGearParams {
  tripId: string;
  gearItems: {
    gearId: string;
    quantity?: number;
    isShared?: boolean;
    carriedById?: string;
  }[];
}

export async function addGearToTrip(userId: string, params: AddGearParams) {
  return addGearPlanToTrip(userId, params);
}
// Tool 4: Get User Profile
export async function getUserProfile(userId: string, turnToken?: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        fullName: true,
        location: true,
        preferences: true,
      },
    });

    if (!user) return null;

    const { store, changed } = normalizePreferenceStore(user.preferences);
    if (changed) {
      const data = { preferences: store as unknown as Prisma.InputJsonValue };
      if (turnToken) await persistAssistantTurn(userId, turnToken, data);
      else await prisma.user.update({ where: { id: userId }, data });
    }

    // Format for AI (stable preferences only)
    return {
      name: user.fullName || "User",
      location: user.location || "Unknown",
      preferences: store.profile,
    };
  } catch {
    console.error(JSON.stringify({ event: "ai_profile_read_failed" }));
    return null;
  }
}

/**
 * Tool 5: Update User Preferences (stored in User.preferences JSON)
 *
 * Supports confidence + conflict logging:
 * - If existing confidence is "confirmed" and a different value arrives, it is NOT overwritten.
 * - A conflict record is appended instead.
 */
export async function updateUserPreferences(
  userId: string,
  params: {
    updates: Array<{
      key: PreferenceKey;
      value: string;
      confidence: "default" | "inferred" | "confirmed";
      evidence?: string;
    }>;
  },
  turnToken?: string,
) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });

    const { store } = normalizePreferenceStore(user?.preferences);
    const updates: PreferenceUpdate[] = Array.isArray(params?.updates)
      ? params.updates
      : [];
    const {
      store: nextStore,
      applied,
      conflictsAdded,
    } = applyPreferenceUpdates(store, updates);

    const data = { preferences: nextStore as unknown as Prisma.InputJsonValue };
    if (turnToken) await persistAssistantTurn(userId, turnToken, data);
    else await prisma.user.update({ where: { id: userId }, data });

    return {
      success: true,
      applied,
      conflictsAdded,
      preferences: nextStore.profile,
      message:
        applied.length > 0
          ? "Saved your preferences for next time."
          : "No changes were made.",
    };
  } catch {
    console.error(JSON.stringify({ event: "ai_preferences_update_failed" }));
    return { success: false, error: "Failed to update user preferences." };
  }
}

type TripKindForForecast =
  "DAY_HIKE" | "OVERNIGHT" | "MULTI_DAY" | "THRU_HIKE" | "OTHER";

// Tool 7: Weather Forecast (Open-Meteo)
export async function getWeatherForecast(params: {
  latitude: number;
  longitude: number;
  startDate: string;
  endDate: string;
  tripType?: TripKindForForecast;
}) {
  try {
    const tripType = params.tripType;
    const isSameDay =
      params.startDate.trim().slice(0, 10) ===
      params.endDate.trim().slice(0, 10);
    const mode = tripType
      ? tripType === "DAY_HIKE"
        ? "hourly"
        : "daily"
      : isSameDay
        ? "hourly"
        : "daily";
    const forecast = await fetchWeatherForecast({
      latitude: params.latitude,
      longitude: params.longitude,
      startDate: params.startDate,
      endDate: params.endDate,
      mode,
    });

    // Optimization: Return only the essential data to save tokens
    // We strip 'units', 'source', 'timezone', and raw coordinate repeats if they are standard.
    // We keep the quantitative data (daily/hourly) and the summary.
    return {
      success: true,
      summary: forecast.summary,
      // Only include ONE of hourly/daily based on mode to avoid double-sending
      [mode]: mode === "hourly" ? forecast.hourly : forecast.daily,
    };
  } catch {
    console.error(JSON.stringify({ event: "ai_weather_failed" }));
    return {
      success: false,
      error:
        "Could not fetch the weather forecast. Please try again.",
    };
  }
}
