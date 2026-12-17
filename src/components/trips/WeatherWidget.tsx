"use client";

import { useState, useEffect } from "react";
import { isCalendarDay } from "@/lib/calendar-date";
import { forecastWindow } from "@/lib/forecast-window";

interface WeatherWidgetProps {
  latitude?: number;
  longitude?: number;
  startDate: Date;
  endDate?: Date;
}

interface DailyForecast {
  date: string;
  maxTemp: number;
  minTemp: number;
  precipitationProb: number;
  weatherCode: number;
}

function getWeatherIcon(code: number) {
  if (code === 0) return "☀️";
  if (code <= 3) return "⛅";
  if (code <= 48) return "🌫️";
  if (code <= 65) return "🌧️";
  if (code <= 77) return "❄️";
  if (code <= 99) return "⛈️";
  return "🌡️";
}

export function WeatherWidget({
  latitude,
  longitude,
  startDate,
  endDate,
}: WeatherWidgetProps) {
  const day = (date: Date) => Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
  const forecastRange = forecastWindow(day(startDate), day(endDate || startDate));
  const startStr = forecastRange.available ? forecastRange.startDate : "";
  const endStr = forecastRange.available ? forecastRange.endDate : "";
  const requestKey = `${latitude}:${longitude}:${startStr}:${endStr}`;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    forecast: DailyForecast[];
    error: string | null;
  } | null>(null);
  const current = result?.key === requestKey ? result : null;
  const forecast = current?.forecast || [];
  const loading = !current;
  const error = current?.error;

  useEffect(() => {
    if (latitude == null || longitude == null || !startStr || !endStr) return;
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    const fetchWeather = async () => {
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&start_date=${startStr}&end_date=${endStr}`;

        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error("Weather data unavailable");

        const data = await res.json();

        const daily = data.daily;
        if (
          Array.isArray(daily?.time) &&
          daily.time.length > 0 &&
          daily.time.every(
            (value: unknown) =>
              typeof value === "string" && isCalendarDay(value),
          ) &&
          [
            "temperature_2m_max",
            "temperature_2m_min",
            "precipitation_probability_max",
            "weather_code",
          ].every(
            (field) =>
              Array.isArray(daily[field]) &&
              daily[field].length === daily.time.length &&
              daily[field].every(
                (value: unknown) =>
                  typeof value === "number" && Number.isFinite(value),
              ),
          )
        ) {
          const days = data.daily.time.map((time: string, i: number) => ({
            date: time,
            maxTemp: data.daily.temperature_2m_max[i],
            minTemp: data.daily.temperature_2m_min[i],
            precipitationProb: data.daily.precipitation_probability_max[i],
            weatherCode: data.daily.weather_code[i],
          }));
          if (active)
            setResult({ key: requestKey, forecast: days, error: null });
        } else throw new Error("Weather data unavailable");
      } catch (err) {
        if (active) {
          console.error(err);
          setResult({
            key: requestKey,
            forecast: [],
            error: "Weather data could not be loaded.",
          });
        }
      } finally {
        window.clearTimeout(timeout);
      }
    };

    fetchWeather();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [latitude, longitude, startStr, endStr, requestKey, attempt]);

  if (latitude == null || longitude == null) return null;
  if (!forecastRange.available) return <section className="surface p-6"><h2 className="font-semibold">Weather Forecast</h2><p role="status" className="mt-3 text-sm text-neutral-500">{forecastRange.message}</p></section>;

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
      <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
        <span>Weather Forecast</span>
        <span className="text-xs font-normal text-neutral-500 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded-full">
          {latitude.toFixed(2)}, {longitude.toFixed(2)}
        </span>
      </h2>
      {forecastRange.notice && <p className="mb-3 text-sm text-neutral-500">{forecastRange.notice}</p>}

      {loading && (
        <div role="status" className="text-sm text-neutral-500 animate-pulse">
          Loading forecast...
        </div>
      )}

      {!loading && error && (
        <div className="p-4 bg-neutral-50 dark:bg-neutral-800 rounded-lg text-sm text-neutral-500 text-center">
          <p role="alert">{error}</p>
          <button
            type="button"
            className="mt-2 min-h-11 px-3 font-medium text-emerald-800 dark:text-emerald-400"
            onClick={() => {
              setResult(null);
              setAttempt((previous) => previous + 1);
            }}
          >
            Retry forecast
          </button>
        </div>
      )}
      <p className="mt-3 text-xs text-neutral-500">
        Weather data:{" "}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Open-Meteo
        </a>
      </p>

      {!loading && !error && forecast.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 overflow-x-auto pb-2">
          {forecast.map((day) => (
            <div
              key={day.date}
              className="flex flex-col items-center p-3 rounded-xl bg-blue-50/50 border border-blue-100 dark:bg-blue-900/10 dark:border-blue-800/30 min-w-[120px]"
            >
              <span className="text-xs font-medium text-neutral-500 uppercase mb-1">
                {new Date(day.date + "T12:00:00").toLocaleDateString(
                  undefined,
                  { weekday: "short", day: "numeric" },
                )}
              </span>
              <span className="text-2xl mb-1">
                {getWeatherIcon(day.weatherCode)}
              </span>
              <span className="text-sm font-semibold">
                {Math.round(day.maxTemp)}° / {Math.round(day.minTemp)}°
              </span>
              <div className="mt-2 flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
                  <path d="M16 20a4.8 4.5 0 0 1-9.6 0" />
                </svg>
                {day.precipitationProb}% Rain
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
