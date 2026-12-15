"use client";

import { useState, useTransition } from "react";
import { createTrip } from "@/app/actions/trips";
import { useRouter, usePathname } from "next/navigation";
import { TripType, Difficulty } from "@prisma/client";

const TRIP_TYPES = {
  DAY_HIKE: "Day hike",
  OVERNIGHT: "Overnight",
  MULTI_DAY: "Multi-day",
  THRU_HIKE: "Thru-hike",
  OTHER: "Other",
};
const DIFFICULTIES = {
  EASY: "Easy",
  MODERATE: "Moderate",
  HARD: "Hard",
  EXTREME: "Extreme",
};

export function CreateTripModal({
  userId,
  onSuccess,
}: {
  userId: string;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [type, setType] = useState<TripType>("OVERNIGHT");
  const [difficulty, setDifficulty] = useState<Difficulty>("MODERATE");
  const [distance, setDistance] = useState("");
  const [elevation, setElevation] = useState("");
  const [description, setDescription] = useState("");
  const [externalUrl, setExternalUrl] = useState("");

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const result = await createTrip(userId, {
          name: name.trim(),
          location: location.trim() || undefined,
          startDate,
          endDate: endDate || undefined,
          type,
          difficulty,
          distance: distance ? Number(distance) : undefined,
          elevationGain: elevation ? Number(elevation) : undefined,
          description: description.trim() || undefined,
          externalUrl: externalUrl || undefined,
          visibility: "FRIENDS_ONLY",
        });
        if (result.success) {
          onSuccess();
          if ("data" in result && result.data?.id)
            router.push(`/dashboard/trips/${result.data.id}`);
          else router.refresh();
        } else setError(result.error || "Could not create this trip.");
      } catch {
        setError("Could not save your changes. Please try again.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <p className="text-sm text-neutral-500">
        Start a packing plan. You can add gear and invite people next.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <div className="space-y-2">
        <label htmlFor="trip-name" className="text-sm font-medium">
          Trip Name
        </label>
        <input
          id="trip-name"
          required
          autoFocus
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Algonquin weekend"
          className="field"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="trip-location" className="text-sm font-medium">
          Location{" "}
          <span className="font-normal text-neutral-500">(optional)</span>
        </label>
        <input
          id="trip-location"
          maxLength={200}
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          placeholder="Park, trail, or meeting place"
          className="field"
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor="trip-start" className="text-sm font-medium">
            Start Date
          </label>
          <input
            id="trip-start"
            type="date"
            required
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            className="field"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="trip-end" className="text-sm font-medium">
            End Date{" "}
            <span className="font-normal text-neutral-500">(optional)</span>
          </label>
          <input
            id="trip-end"
            type="date"
            min={startDate}
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
            className="field"
          />
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="trip-type" className="text-sm font-medium">
          Trip Type
        </label>
        <select
          id="trip-type"
          value={type}
          onChange={(event) => setType(event.target.value as TripType)}
          className="field"
        >
          {Object.entries(TRIP_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <details className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <summary className="cursor-pointer text-sm font-medium">
          Route details (optional)
        </summary>
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="trip-distance" className="text-sm font-medium">
                Distance (km)
              </label>
              <input
                id="trip-distance"
                type="number"
                step="any"
                min="0"
                value={distance}
                onChange={(event) => setDistance(event.target.value)}
                className="field"
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="trip-elevation" className="text-sm font-medium">
                Elevation (m)
              </label>
              <input
                id="trip-elevation"
                type="number"
                step="1"
                min="0"
                value={elevation}
                onChange={(event) => setElevation(event.target.value)}
                className="field"
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="trip-difficulty" className="text-sm font-medium">
              Difficulty
            </label>
            <select
              id="trip-difficulty"
              value={difficulty}
              onChange={(event) =>
                setDifficulty(event.target.value as Difficulty)
              }
              className="field"
            >
              {Object.entries(DIFFICULTIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="trip-description" className="text-sm font-medium">
              Trip notes
            </label>
            <textarea
              id="trip-description"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Meeting time, campsite, or plans"
              className="field"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="trip-url" className="text-sm font-medium">
              Route link
            </label>
            <input
              id="trip-url"
              type="url"
              value={externalUrl}
              onChange={(event) => setExternalUrl(event.target.value)}
              placeholder="https://…"
              className="field"
            />
          </div>
        </div>
      </details>
      <button
        type="submit"
        disabled={isPending || !name.trim()}
        className="primary-button w-full"
      >
        {isPending ? "Creating trip…" : "Create Trip"}
      </button>
      <button
        type="button"
        onClick={() => {
          router.push(pathname + "?chat=open");
          onSuccess();
        }}
        className="w-full text-xs text-neutral-500 underline hover:text-emerald-700"
      >
        Plan with PackBot
      </button>
    </form>
  );
}
