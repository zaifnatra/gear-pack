"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_GPX_BYTES,
  parseGpxRoute,
  type Destination,
} from "@/lib/destinations";

export function DestinationPicker({
  onSelect,
  selected,
  disabled = false,
  onBusyChange,
}: {
  onSelect: (destination: Destination) => void;
  selected?: Destination | null;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Destination[]>([]);
  const [error, setError] = useState("");
  const [errorType, setErrorType] = useState<"search" | "import">("search");
  const [warning, setWarning] = useState("");
  const [searched, setSearched] = useState(false);
  const [pending, setPending] = useState<"search" | "import" | null>(null);
  const active = useRef(true);
  const revision = useRef(0);
  const operation = useRef<"search" | "import" | null>(null);
  const request = useRef<AbortController | null>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const callbacks = useRef({ onSelect, onBusyChange, disabled });
  useEffect(() => {
    callbacks.current = { onSelect, onBusyChange, disabled };
  }, [onSelect, onBusyChange, disabled]);
  useEffect(() => {
    active.current = true;
    revision.current++;
    return () => {
      active.current = false;
      request.current?.abort();
      callbacks.current.onBusyChange?.(false);
    };
  }, []);

  function changeQuery(value: string) {
    if (operation.current === "import") return;
    revision.current++;
    request.current?.abort();
    operation.current = null;
    callbacks.current.onBusyChange?.(false);
    setPending(null);
    setQuery(value);
    setResults([]);
    setError("");
    setWarning("");
    setSearched(false);
  }

  async function search() {
    if (operation.current || callbacks.current.disabled) return;
    const text = query.trim();
    setErrorType("search");
    if (text.length < 2 || text.length > 120) {
      setError("Enter a place or hike name between 2 and 120 characters.");
      return;
    }
    const version = ++revision.current;
    const controller = new AbortController();
    request.current = controller;
    operation.current = "search";
    callbacks.current.onBusyChange?.(true);
    setPending("search");
    setResults([]);
    setError("");
    setWarning("");
    setSearched(false);
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(
        `/api/v1/destinations?q=${encodeURIComponent(text)}`,
        { signal: controller.signal },
      );
      const result = await response.json();
      if (
        !active.current ||
        version !== revision.current ||
        callbacks.current.disabled
      )
        return;
      if (!response.ok || !result.success || !Array.isArray(result.data))
        throw new Error(
          result.error || "Could not search destinations. Try again.",
        );
      setResults(result.data);
      setWarning(typeof result.warning === "string" ? result.warning : "");
      setSearched(true);
    } catch (failure) {
      if (active.current && version === revision.current) {
        setError(
          failure instanceof Error && failure.name !== "AbortError"
            ? failure.message
            : "Destination search timed out. Try again.",
        );
      }
    } finally {
      window.clearTimeout(timeout);
      if (active.current && version === revision.current) {
        operation.current = null;
        setPending(null);
        callbacks.current.onBusyChange?.(false);
      }
    }
  }

  async function importRoute(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || operation.current || callbacks.current.disabled) return;
    setErrorType("import");
    if (!/\.gpx$/i.test(file.name) || file.size > MAX_GPX_BYTES) {
      setError("Choose a GPX route file under 2 MB.");
      input.value = "";
      return;
    }
    const version = ++revision.current;
    operation.current = "import";
    callbacks.current.onBusyChange?.(true);
    setPending("import");
    setError("");
    try {
      const destination = parseGpxRoute(await file.text(), file.name);
      if (
        !active.current ||
        version !== revision.current ||
        callbacks.current.disabled
      )
        return;
      callbacks.current.onSelect(destination);
      setResults([]);
      setSearched(false);
      setWarning("");
    } catch (failure) {
      if (active.current && version === revision.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not read this GPX route.",
        );
    } finally {
      input.value = "";
      if (active.current && version === revision.current) {
        operation.current = null;
        setPending(null);
        callbacks.current.onBusyChange?.(false);
      }
    }
  }

  return (
    <section
      aria-label="Destination selection"
      className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
    >
      <label className="block text-sm font-medium" htmlFor="destination-query">
        Find a hike or place
      </label>
      <div className="flex gap-2">
        <input
          ref={queryInput}
          id="destination-query"
          className="field min-w-0"
          value={query}
          maxLength={120}
          disabled={disabled || pending === "import"}
          placeholder="Canadian place or hike name"
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void search();
            }
          }}
        />
        <button
          type="button"
          disabled={disabled || !!pending}
          className="secondary-button shrink-0"
          onClick={() => void search()}
        >
          {pending === "search" ? "Searching…" : "Search"}
        </button>
      </div>
      {error && (
        <div>
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
          {errorType === "search" &&
            !pending &&
            searched === false &&
            query.trim().length >= 2 && (
              <button
                type="button"
                disabled={disabled}
                className="mt-2 text-sm font-medium text-emerald-800 dark:text-emerald-400"
                onClick={() => {
                  queryInput.current?.focus();
                  void search();
                }}
              >
                Retry destination search
              </button>
            )}
        </div>
      )}
      {warning && (
        <p role="status" className="text-xs text-neutral-500">
          {warning}
        </p>
      )}
      {results.length > 0 && (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {results.map((destination) => (
            <li key={destination.id}>
              <button
                type="button"
                disabled={disabled || !!pending}
                onClick={() => {
                  if (!operation.current && !callbacks.current.disabled)
                    onSelect(destination);
                }}
                className="w-full rounded-md border border-neutral-200 p-3 text-left text-sm hover:border-emerald-700 disabled:opacity-50 dark:border-neutral-800"
              >
                <span className="block font-medium">{destination.name}</span>
                <span className="block text-xs text-neutral-500">
                  {destination.location} ·{" "}
                  {destination.kind === "hike" ? "Hike" : "Place"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {searched && !results.length && !pending && (
        <p role="status" className="text-sm text-neutral-500">
          No matches. Try another name or import your GPX route.
        </p>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-neutral-500">
          Import a GPX route
        </summary>
        <div className="space-y-2 pt-3">
          <label className="block font-medium" htmlFor="destination-gpx">
            GPX route file
          </label>
          <input
            id="destination-gpx"
            type="file"
            accept=".gpx,application/gpx+xml"
            disabled={disabled || !!pending}
            onChange={(event) => void importRoute(event)}
            className="block w-full text-sm"
          />
          <p className="text-xs text-neutral-500">
            Your file stays on this device. Only route details are saved with
            the trip.
          </p>
          {pending === "import" && (
            <p role="status" className="text-xs text-neutral-500">
              Reading route…
            </p>
          )}
        </div>
      </details>
      {selected && (
        <div
          role="status"
          className="rounded-md bg-emerald-50 p-3 text-sm dark:bg-emerald-950"
        >
          <p className="font-medium">{selected.name}</p>
          <p className="text-xs text-neutral-500">{selected.location}</p>
          <p className="text-xs text-neutral-500">
            {selected.source}
            {selected.distanceKm !== undefined
              ? ` · ${selected.distanceKm} km`
              : ""}
            {selected.elevationGainMeters !== undefined
              ? ` · ${selected.elevationGainMeters} m gain`
              : ""}
          </p>
          {selected.kind === "hike" && (
            <p className="mt-1 text-xs text-neutral-500">
              Route measurements from GPX are calculated estimates. Check access
              and conditions before leaving.
            </p>
          )}
          {selected.sourceUrl && /^https:\/\//.test(selected.sourceUrl) && (
            <a
              href={selected.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-xs font-medium text-emerald-800 underline dark:text-emerald-400"
            >
              Open route source
            </a>
          )}
        </div>
      )}
      {searched && (
        <p className="text-xs text-neutral-500">
          Place data: GeoNames via Open-Meteo.
        </p>
      )}
    </section>
  );
}
