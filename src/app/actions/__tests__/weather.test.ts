import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ geocode: vi.fn(), forecast: vi.fn() }));
vi.mock("@/lib/ai/open-meteo", () => ({
  geocodeLocationName: mocks.geocode,
  fetchWeatherForecast: mocks.forecast,
}));
let getTripWeather: typeof import("@/lib/services/weather").getTripWeather;

describe("weather responses", () => {
  beforeEach(async () => {
    vi.resetModules();
    getTripWeather = (await import("@/lib/services/weather")).getTripWeather;
    vi.clearAllMocks();
    mocks.geocode.mockResolvedValue([{ latitude: 45, longitude: -79 }]);
    mocks.forecast.mockResolvedValue({
      daily: {
        temperature_2m_max: [10, 12],
        temperature_2m_min: [2, 4],
        precipitation_probability_max: [20, 40],
        weather_code: [96, 3],
      },
    });
  });
  it("summarizes daily temperatures and precipitation", async () => {
    expect(
      await getTripWeather("Algonquin", "2027-01-01", "2027-01-02"),
    ).toMatchObject({
      tempMax: 12,
      tempMin: 2,
      precipProb: 40,
      condition: "Thunderstorm with hail",
    });
  });
  it("uses imported route coordinates without geocoding a coordinate label", async () => {
    await getTripWeather("43.0000, -79.0000", "2027-01-01", undefined, {
      latitude: 43,
      longitude: -79,
    });
    expect(mocks.geocode).not.toHaveBeenCalled();
    expect(mocks.forecast).toHaveBeenCalledWith(
      expect.objectContaining({ latitude: 43, longitude: -79 }),
    );
  });
  it("accepts zero coordinates and rejects invalid coordinates before provider calls", async () => {
    await getTripWeather("", "2027-01-01", undefined, {
      latitude: 0,
      longitude: 0,
    });
    expect(mocks.forecast).toHaveBeenCalledWith(
      expect.objectContaining({ latitude: 0, longitude: 0 }),
    );
    mocks.forecast.mockClear();
    expect(
      (
        await getTripWeather("Park", "2027-01-01", undefined, {
          latitude: NaN,
          longitude: 0,
        })
      ).error,
    ).toBeDefined();
    expect(mocks.forecast).not.toHaveBeenCalled();
    expect(mocks.geocode).not.toHaveBeenCalled();
  });
  it("rejects invalid date ranges before making external requests", async () => {
    expect((await getTripWeather("Algonquin", "invalid")).error).toBeDefined();
    expect(
      (await getTripWeather("Algonquin", "2027-01-02", "2027-01-01")).error,
    ).toBeDefined();
    expect(mocks.geocode).not.toHaveBeenCalled();
  });
  it("does not display infinite values from an empty response", async () => {
    mocks.forecast.mockResolvedValue({
      daily: {
        temperature_2m_max: [],
        temperature_2m_min: [],
        precipitation_probability_max: [],
        weather_code: [],
      },
    });
    expect((await getTripWeather("Algonquin", "2027-01-01")).error).toBe(
      "No forecast data available",
    );
  });
  it("handles missing locations and provider errors", async () => {
    mocks.geocode.mockResolvedValueOnce([]);
    expect((await getTripWeather("Unknown", "2027-01-01")).error).toBe(
      "Location not found",
    );
    mocks.forecast.mockRejectedValueOnce(new Error("offline"));
    expect((await getTripWeather("Algonquin", "2027-01-01")).error).toBe(
      "Failed to load weather",
    );
  });
});
