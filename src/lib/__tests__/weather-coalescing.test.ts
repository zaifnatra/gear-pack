import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ geocode: vi.fn(), forecast: vi.fn() }));
vi.mock("@/lib/ai/open-meteo", () => ({
  geocodeLocationName: mocks.geocode,
  fetchWeatherForecast: mocks.forecast,
}));

const forecast = {
  daily: {
    temperature_2m_max: [12],
    temperature_2m_min: [2],
    precipitation_probability_max: [40],
    weather_code: [3],
  },
};
const coordinates = { latitude: 45, longitude: -79 };
let getTripWeather: typeof import("@/lib/services/weather").getTripWeather;

describe("shared trip forecasts", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    mocks.geocode.mockResolvedValue([coordinates]);
    mocks.forecast.mockResolvedValue(forecast);
    getTripWeather = (await import("@/lib/services/weather")).getTripWeather;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("coalesces concurrent requests after resolving coordinates and normalizing dates", async () => {
    let resolve!: (value: typeof forecast) => void;
    mocks.forecast.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const first = getTripWeather("Park", "2026-12-18", undefined, coordinates);
    const second = getTripWeather(
      "Other label",
      "2026-12-18T12:00:00Z",
      "2026-12-18T12:00:00Z",
      coordinates,
    );
    const third = getTripWeather("Park", "2026-12-18");
    await Promise.resolve();
    expect(mocks.forecast).toHaveBeenCalledTimes(1);
    resolve(forecast);
    expect(await Promise.all([first, second, third])).toEqual([
      expect.objectContaining({ tempMax: 12 }),
      expect.objectContaining({ tempMax: 12 }),
      expect.objectContaining({ tempMax: 12 }),
    ]);
  });

  it("compares unzoned timestamps in UTC while preserving forecast calendar days", async () => {
    const parse = Date.parse;
    const spy = vi.spyOn(Date, "parse").mockImplementation(value => {
      // Simulate a host timezone that would shift a timezone-less noon to 17:00 UTC.
      if (value === "2026-12-18T12:00") return parse("2026-12-18T17:00Z");
      return parse(value);
    });
    expect(await getTripWeather("Park", "2026-12-18T12:00", "2026-12-18T13:00Z", coordinates)).toMatchObject({ tempMax: 12 });
    expect(spy).toHaveBeenCalledWith("2026-12-18T12:00Z");
    expect(mocks.forecast).toHaveBeenCalledWith({ latitude: 45, longitude: -79, startDate: "2026-12-18", endDate: "2026-12-18", mode: "daily" });
  });

  it("isolates exact coordinates and date ranges", async () => {
    await getTripWeather("Park", "2026-12-18", undefined, coordinates);
    await getTripWeather("Park", "2026-12-18", undefined, {
      ...coordinates,
      latitude: 45.000001,
    });
    await getTripWeather("Park", "2026-12-19", undefined, coordinates);
    await getTripWeather("Park", "2026-12-18", "2026-12-19", coordinates);
    expect(mocks.forecast).toHaveBeenCalledTimes(4);
  });

  it("preserves itinerary days and shares their cache entries across midnight offsets", async () => {
    await getTripWeather(
      "Park",
      "2026-12-18T23:30:00-05:00",
      "2026-12-19T23:30:00-05:00",
      coordinates,
    );
    await getTripWeather("Park", "2026-12-18", "2026-12-19", coordinates);
    expect(mocks.forecast).toHaveBeenCalledTimes(1);
    expect(mocks.forecast).toHaveBeenCalledWith({
      ...coordinates,
      startDate: "2026-12-18",
      endDate: "2026-12-19",
      mode: "daily",
    });

    await getTripWeather(
      "Park",
      "2026-12-18T00:30:00+05:00",
      undefined,
      coordinates,
    );
    await getTripWeather("Park", "2026-12-18", undefined, coordinates);
    expect(mocks.forecast).toHaveBeenCalledTimes(2);
    expect(mocks.forecast).toHaveBeenLastCalledWith({
      ...coordinates,
      startDate: "2026-12-18",
      endDate: "2026-12-18",
      mode: "daily",
    });
  });

  it("rejects overflowing calendar dates before provider calls", async () => {
    expect(
      (await getTripWeather("Park", "2027-02-29T12:00:00Z", undefined, coordinates)).error,
    ).toBe("Choose a valid date range.");
    expect(
      (await getTripWeather("Park", "2026-12-18", "2027-02-29", coordinates)).error,
    ).toBe("Choose a valid date range.");
    expect(mocks.geocode).not.toHaveBeenCalled();
    expect(mocks.forecast).not.toHaveBeenCalled();
  });

  it("expires successful forecasts sixty seconds after completion", async () => {
    await getTripWeather("Park", "2026-12-18", undefined, coordinates);
    vi.advanceTimersByTime(59_999);
    await getTripWeather("Park", "2026-12-18", undefined, coordinates);
    expect(mocks.forecast).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await getTripWeather("Park", "2026-12-18", undefined, coordinates);
    expect(mocks.forecast).toHaveBeenCalledTimes(2);
  });

  it("evicts provider errors and unusable data so subsequent requests retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.forecast.mockRejectedValueOnce(new Error("offline"));
    expect(
      (await getTripWeather("Park", "2026-12-18", undefined, coordinates))
        .error,
    ).toBeDefined();
    mocks.forecast.mockResolvedValueOnce({ daily: {} });
    expect(
      (await getTripWeather("Park", "2026-12-18", undefined, coordinates))
        .error,
    ).toBeDefined();
    expect(
      await getTripWeather("Park", "2026-12-18", undefined, coordinates),
    ).toMatchObject({ tempMax: 12 });
    expect(mocks.forecast).toHaveBeenCalledTimes(3);
  });

  it("bounds pending requests while preserving sharing at capacity", async () => {
    let resolve!: (value: typeof forecast) => void;
    const pending = new Promise<typeof forecast>((done) => {
      resolve = done;
    });
    mocks.forecast.mockReturnValue(pending);
    const requests = Array.from({ length: 128 }, (_, index) =>
      getTripWeather("Park", "2026-12-18", undefined, {
        latitude: 0,
        longitude: index,
      }),
    );
    const duplicate = getTripWeather("Park", "2026-12-18", undefined, {
      latitude: 0,
      longitude: 0,
    });
    expect(
      (
        await getTripWeather("Park", "2026-12-18", undefined, {
          latitude: 0,
          longitude: 128,
        })
      ).error,
    ).toBe("Forecast temporarily unavailable");
    expect(mocks.forecast).toHaveBeenCalledTimes(128);
    resolve(forecast);
    await Promise.all([...requests, duplicate]);
    // Once work settles, a new key can replace a cached result.
    expect(
      await getTripWeather("Park", "2026-12-18", undefined, {
        latitude: 0,
        longitude: 128,
      }),
    ).toMatchObject({ tempMax: 12 });
    expect(mocks.forecast).toHaveBeenCalledTimes(129);
  });
});

it('excludes unavailable dates before geocoding and labels a partial forecast independently of shared cache', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-17T12:00:00Z'))
  vi.resetModules(); vi.clearAllMocks(); mocks.geocode.mockResolvedValue([coordinates]); mocks.forecast.mockResolvedValue(forecast)
  const { getTripWeather } = await import('@/lib/services/weather')
  expect(await getTripWeather('Park', '2026-06-28')).toEqual({ error: 'Forecast unavailable for past trips.' })
  expect(await getTripWeather('Park', '2027-03-01')).toEqual({ error: 'Forecast available within 16 days of your trip.' })
  expect(mocks.geocode).not.toHaveBeenCalled(); expect(mocks.forecast).not.toHaveBeenCalled()
  expect(await getTripWeather('Park', '2026-12-10', '2027-01-10', coordinates)).toMatchObject({ tempMax: 12, forecastWindow: 'Forecast covers 2026-12-17 to 2027-01-01 only; other trip days are unavailable.' })
  expect(await getTripWeather('Park', '2026-12-17', '2027-01-01', coordinates)).not.toHaveProperty('forecastWindow')
  expect(mocks.forecast).toHaveBeenCalledTimes(1)
  expect(mocks.forecast).toHaveBeenCalledWith({ ...coordinates, startDate: '2026-12-17', endDate: '2027-01-01', mode: 'daily' })
  vi.useRealTimers()
})
