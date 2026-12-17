"use client";

import { useEffect, useState, useTransition, useRef } from "react";
import { createTrip, inviteUserToTrip } from "@/app/actions/trips";
import { getFriends } from "@/app/actions/social";
import type { Friend } from "@/types/entities";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TripType, Difficulty } from "@prisma/client";
import { DestinationPicker } from "./DestinationPicker";
import type { Destination } from "@/lib/destinations";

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
  initialFriendId,
  onBusyChange,
}: {
  userId: string;
  onSuccess: () => void;
  initialFriendId?: string;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const creating = useRef(false);
  const router = useRouter();
  const [step, setStep] = useState<"friends" | "details">("friends");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(true);
  const [friendsError, setFriendsError] = useState("");
  const [friendsRequest, setFriendsRequest] = useState(0);
  const [friendQuery, setFriendQuery] = useState("");
  const [selectedFriends, setSelectedFriends] = useState<string[]>(initialFriendId ? [initialFriendId] : []);
  const [savedTripId, setSavedTripId] = useState<string | null>(null);
  const [inviteErrors, setInviteErrors] = useState<{ id: string; error: string }[]>([]);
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
  const [destination, setDestination] = useState<Destination | null>(null);
  const [destinationBusy, setDestinationBusy] = useState(false);
  const destinationOperation = useRef(false);

  const selectDestination = (next: Destination) => {
    if (creating.current) return;
    setName(previous => !previous.trim() || previous === destination?.name ? next.name.slice(0, 120) : previous);
    setLocation(next.location.slice(0, 200));
    setDistance(next.distanceKm !== undefined ? String(next.distanceKm) : "");
    setElevation(next.elevationGainMeters !== undefined ? String(next.elevationGainMeters) : "");
    setExternalUrl(previous => !previous || previous === destination?.sourceUrl ? next.sourceUrl || "" : previous);
    setDestination(next);
  };

  useEffect(() => {
    let active = true;
    getFriends(userId)
      .then(result => {
        if (!active) return;
        if (result.success && result.data) {
          setFriends(result.data);
          setSelectedFriends(ids => ids.filter(id => result.data!.some(friend => friend.id === id)));
          setFriendsError("");
        } else setFriendsError(result.error || "Could not load your friends.");
      })
      .catch(() => {
        if (active) setFriendsError("Could not load your friends. Please try again.");
      })
      .finally(() => { if (active) setFriendsLoading(false); });
    return () => { active = false; };
  }, [userId, friendsRequest]);

  const openTrip = (tripId: string) => {
    onSuccess();
    router.push(`/dashboard/trips/${tripId}`);
  };

  const sendInvitations = async (tripId: string, friendIds: string[]) => {
    const results = await Promise.all(friendIds.map(async id => {
        try {
          const result = await inviteUserToTrip(tripId, id, userId);
          return result.success
            ? null
            : { id, error: result.error || "Invitation could not be sent." };
        } catch {
          return { id, error: "Invitation could not be sent. Please try again." };
        }
      }));
    const failures = results.filter((result): result is { id: string; error: string } => result !== null);
    setInviteErrors(failures);
    if (!failures.length) openTrip(tripId);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (creating.current || destinationOperation.current || savedTripId) return;
    creating.current = true;
    onBusyChange?.(true);
    setError("");
    startTransition(async () => {
      try {
        const result = await createTrip(userId, {
          name: name.trim(),
          location: location.trim() || undefined,
          latitude: destination?.latitude,
          longitude: destination?.longitude,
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
          if ("data" in result && result.data?.id) {
            setSavedTripId(result.data.id);
            await sendInvitations(result.data.id, selectedFriends);
          } else { onSuccess(); router.refresh(); }
        } else setError(result.error || "Could not create this trip.");
      } catch {
        setError("Could not save your changes. Please try again.");
      } finally { creating.current = false; onBusyChange?.(false); }
    });
  };

  const friendName = (id: string) => {
    const friend = friends.find(friend => friend.id === id);
    return friend?.fullName || friend?.username || "Friend";
  };

  if (savedTripId) return (
    <div className="space-y-5">
      <h2 className="font-heading text-xl font-semibold">Your trip is created</h2>
      {isPending ? (
        <p role="status" className="text-sm text-neutral-500">Sending invitations…</p>
      ) : (
        <>
          <p className="text-sm text-neutral-500">Your trip is saved. These invitations still need to be sent:</p>
          <ul className="space-y-3">
            {inviteErrors.map(({ id, error }) => (
              <li key={id} className="surface p-3">
                <p className="text-sm font-medium">{friendName(id)}</p>
                <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        className="primary-button w-full"
        disabled={isPending}
        onClick={() => {
          if (creating.current) return;
          creating.current = true; onBusyChange?.(true);
          startTransition(async () => { try { await sendInvitations(savedTripId, inviteErrors.map(({ id }) => id)); } finally { creating.current = false; onBusyChange?.(false); } });
        }}
      >
        {isPending ? "Sending invitations…" : "Retry failed invitations"}
      </button>
      <button type="button" className="secondary-button w-full" disabled={isPending} onClick={() => openTrip(savedTripId)}>Open trip</button>
    </div>
  );

  if (step === "friends") {
    const visibleFriends = friends.filter(friend =>
      `${friend.fullName || ""} ${friend.username}`.toLowerCase().includes(friendQuery.trim().toLowerCase())
    );
    return <div className="space-y-5">
      <div>
        <h2 className="font-heading text-xl font-semibold">Who’s coming?</h2>
        <p className="mt-2 text-sm leading-6 text-neutral-500">Choose friends first. They’ll receive an invitation when you create the trip.</p>
      </div>
      {friendsLoading ? (
        <p role="status" className="text-sm text-neutral-500">Loading friends…</p>
      ) : friendsError ? (
        <div>
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{friendsError}</p>
          <button
            type="button"
            className="secondary-button mt-3"
            onClick={() => { setFriendsLoading(true); setFriendsRequest(value => value + 1); }}
          >Retry loading friends</button>
        </div>
      ) : friends.length ? <>
        {friends.length > 5 && <input aria-label="Search friends" className="field" value={friendQuery} onChange={event => setFriendQuery(event.target.value)} placeholder="Search friends" />}
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {visibleFriends.map(friend => (
            <label
              key={friend.id}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${selectedFriends.includes(friend.id) ? "border-emerald-700 bg-emerald-50 dark:bg-emerald-950" : "border-neutral-200 dark:border-neutral-800"}`}
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-emerald-800"
                checked={selectedFriends.includes(friend.id)}
                onChange={event => setSelectedFriends(ids => event.target.checked ? [...ids, friend.id] : ids.filter(id => id !== friend.id))}
              />
              <span>
                <span className="block text-sm font-medium">{friend.fullName || friend.username}</span>
                <span className="text-xs text-neutral-500">@{friend.username}</span>
              </span>
            </label>
          ))}
          {!visibleFriends.length && <p className="text-sm text-neutral-500">No matching friends.</p>}
        </div>
      </> : <p className="text-sm leading-6 text-neutral-500">No friends yet. <Link className="font-medium text-emerald-800 underline dark:text-emerald-400" href="/dashboard/social">Add friends</Link> or start a trip on your own.</p>}
      <button type="button" disabled={friendsLoading || !!friendsError} className="primary-button w-full" onClick={() => setStep("details")}>{selectedFriends.length ? `Continue with ${selectedFriends.length} friend${selectedFriends.length === 1 ? "" : "s"}` : "Continue on my own"}</button>
    </div>;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <fieldset disabled={isPending} className="space-y-5">
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-neutral-500">{selectedFriends.length ? `${selectedFriends.length} friend${selectedFriends.length === 1 ? "" : "s"} selected` : "Solo trip"}</p><button type="button" className="text-sm font-medium text-emerald-800 underline dark:text-emerald-400" onClick={() => setStep("friends")}>Change friends</button></div>
      <p className="text-sm text-neutral-500">Add a name and date, then choose gear from your friends’ closets.</p>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <DestinationPicker selected={destination} onSelect={selectDestination} disabled={isPending} onBusyChange={busy => { destinationOperation.current = busy; setDestinationBusy(busy); }} />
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
          onChange={(event) => {
            setLocation(event.target.value);
            if (destination) {
              if (externalUrl === destination.sourceUrl) setExternalUrl("");
              if (destination.distanceKm !== undefined && distance === String(destination.distanceKm)) setDistance("");
              if (destination.elevationGainMeters !== undefined && elevation === String(destination.elevationGainMeters)) setElevation("");
              setDestination(null);
            }
          }}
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
      <details className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <summary className="cursor-pointer text-sm font-medium">Route details (optional)</summary>
        <div className="mt-4 space-y-4">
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
        disabled={isPending || destinationBusy || !name.trim()}
        className="primary-button w-full"
      >
        {isPending ? "Creating trip…" : "Create Trip"}
      </button>
      </fieldset>
    </form>
  );
}
