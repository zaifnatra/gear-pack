import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeatherWidget } from "@/components/trips/WeatherWidget";

const props = {
  latitude: 45,
  longitude: -79,
  startDate: new Date("2026-12-18T12:00:00Z"),
};
const response = (temperature = 20) => ({
  ok: true,
  json: async () => ({
    daily: {
      time: ["2026-12-18"],
      temperature_2m_max: [temperature],
      temperature_2m_min: [10],
      precipitation_probability_max: [25],
      weather_code: [0],
    },
  }),
});
describe("trip weather request changes", () => {
  const fetchWeather = vi.fn();
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-17T12:00:00Z"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    fetchWeather.mockReset();
    vi.stubGlobal("fetch", fetchWeather);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("clears a previous error when a different forecast succeeds", async () => {
    fetchWeather
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(response());
    const view = render(<WeatherWidget {...props} />);
    expect(
      await screen.findByText("Weather data could not be loaded."),
    ).toBeInTheDocument();
    view.rerender(<WeatherWidget {...props} latitude={46} />);
    expect(screen.getByText("Loading forecast...")).toBeInTheDocument();
    expect(await screen.findByText("20° / 10°")).toBeInTheDocument();
    expect(
      screen.queryByText("Weather data could not be loaded."),
    ).not.toBeInTheDocument();
  });

  it("shows loading instead of the previous forecast while a new request is pending", async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    fetchWeather.mockResolvedValueOnce(response()).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<WeatherWidget {...props} />);
    await screen.findByText("20° / 10°");
    view.rerender(<WeatherWidget {...props} longitude={-80} />);
    expect(screen.getByText("Loading forecast...")).toBeInTheDocument();
    expect(screen.queryByText("20° / 10°")).not.toBeInTheDocument();
    await act(async () => finish(response(28)));
    expect(screen.getByText("28° / 10°")).toBeInTheDocument();
  });

  it("ignores a late response for the previous location and aborts its request", async () => {
    let oldFinish!: (value: ReturnType<typeof response>) => void;
    fetchWeather
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            oldFinish = resolve;
          }),
      )
      .mockResolvedValueOnce(response(32));
    const view = render(<WeatherWidget {...props} />);
    const oldSignal = fetchWeather.mock.calls[0][1].signal as AbortSignal;
    view.rerender(<WeatherWidget {...props} latitude={47} />);
    await screen.findByText("32° / 10°");
    expect(oldSignal.aborted).toBe(true);
    await act(async () => oldFinish(response(12)));
    expect(screen.getByText("32° / 10°")).toBeInTheDocument();
    expect(screen.queryByText("12° / 10°")).not.toBeInTheDocument();
  });

  it("shows an error instead of an empty forecast for an unusable response", async () => {
    fetchWeather.mockResolvedValue({ ok: true, json: async () => ({}) });
    render(<WeatherWidget {...props} />);
    await waitFor(() =>
      expect(
        screen.getByText("Weather data could not be loaded."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText("Loading forecast...")).not.toBeInTheDocument();
  });
  it("retries a transient failure for the same future trip without claiming it is too early", async () => {
    fetchWeather
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(response(28));
    render(<WeatherWidget {...props} startDate={new Date("2026-12-18")} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Weather data could not be loaded.",
    );
    expect(screen.queryByText(/Too early/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry forecast" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading forecast");
    expect(await screen.findByText("28° / 10°")).toBeInTheDocument();
    expect(fetchWeather).toHaveBeenCalledTimes(2);
    expect(fetchWeather.mock.calls[0][0]).toBe(fetchWeather.mock.calls[1][0]);
    expect(screen.getByRole("link", { name: "Open-Meteo" })).toHaveAttribute(
      "href",
      "https://open-meteo.com/",
    );
  });
  it.each([null, undefined, NaN, Infinity, "20"])(
    "rejects nonnumeric temperature %s",
    async (temperature) => {
      const valid = await response().json();
      fetchWeather.mockResolvedValue({
        ok: true,
        json: async () => ({
          daily: { ...valid.daily, temperature_2m_max: [temperature] },
        }),
      });
      render(<WeatherWidget {...props} />);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Weather data could not be loaded.",
      );
      expect(screen.queryByText(/° \/ /)).not.toBeInTheDocument();
    },
  );
  it("rejects mismatched daily arrays", async () => {
    const valid = await response().json();
    fetchWeather.mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: { ...valid.daily, precipitation_probability_max: [] },
      }),
    });
    render(<WeatherWidget {...props} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Weather data could not be loaded.",
    );
  });
  it("rejects impossible forecast calendar days", async () => {
    const valid = await response().json();
    fetchWeather.mockResolvedValue({
      ok: true,
      json: async () => ({ daily: { ...valid.daily, time: ["2027-02-29"] } }),
    });
    render(<WeatherWidget {...props} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Weather data could not be loaded.",
    );
  });
});

describe('forecast availability', () => {
  const fetchWeather = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-17T12:00:00Z'))
    fetchWeather.mockReset(); vi.stubGlobal('fetch', fetchWeather)
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  it.each([['2026-06-28', 'Forecast unavailable for past trips.'], ['2027-03-01', 'Forecast available within 16 days of your trip.']])('avoids futile fetching and retry for %s', (date, message) => {
    render(<WeatherWidget {...props} startDate={new Date(date)} />)
    expect(screen.getByRole('status')).toHaveTextContent(message)
    expect(fetchWeather).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Retry forecast' })).not.toBeInTheDocument()
  })
  it('fetches and labels only the remaining available days of a long ongoing trip', async () => {
    fetchWeather.mockResolvedValue(response())
    render(<WeatherWidget {...props} startDate={new Date('2026-12-10')} endDate={new Date('2027-01-10')} />)
    await screen.findByText('20° / 10°')
    const url = new URL(fetchWeather.mock.calls[0][0])
    expect(url.searchParams.get('start_date')).toBe('2026-12-17')
    expect(url.searchParams.get('end_date')).toBe('2027-01-01')
    expect(screen.getByText('Forecast covers 2026-12-17 to 2027-01-01 only; other trip days are unavailable.')).toBeInTheDocument()
  })
})
