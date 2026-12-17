"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getSharedOngoingTripChoices } from "@/app/actions/sharedTripChoices";
import { addMultipleGearToTrip } from "@/app/actions/tripGear";
import { Modal } from "@/components/ui/Modal";
import { type TripSummary } from "@/lib/trips";

type TripChoice = Pick<
  TripSummary,
  "id" | "name" | "location" | "startDate" | "endDate"
>;
type Props = {
  viewerId: string;
  ownerId: string;
  ownerName: string;
  gearIds: string[];
  onClose: () => void;
  onAdded: (trip: { id: string; name: string; count: number }) => void;
};

export function ClosetTripPicker(props: Props) {
  return (
    <ClosetTripPickerSession
      key={JSON.stringify([props.viewerId, props.ownerId, props.gearIds])}
      {...props}
    />
  );
}

function ClosetTripPickerSession({
  viewerId,
  ownerId,
  ownerName,
  gearIds,
  onClose,
  onAdded,
}: Props) {
  const [trips, setTrips] = useState<TripChoice[]>([]);
  const [tripId, setTripId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState("");
  const pageBusy = useRef(false);
  const active = useRef(true);
  const busy = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    getSharedOngoingTripChoices(viewerId, ownerId)
      .then((result) => {
        if (!current) return;
        if (!result.success || !result.data) {
          setLoadError(result.error || "Could not load your trips.");
          return;
        }
        const eligible = result.data;
        setCursor(result.nextCursor);
        setTrips(
          eligible.map(({ id, name, location, startDate, endDate }) => ({
            id,
            name,
            location,
            startDate,
            endDate,
          })),
        );
        setTripId((previous) =>
          eligible.some((trip) => trip.id === previous) ? previous : "",
        );
        setLoadError("");
      })
      .catch(() => {
        if (current)
          setLoadError("Could not load your trips. Please try again.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [viewerId, ownerId, attempt]);

  async function loadMore() {
    if (!cursor || pageBusy.current || busy.current) return;
    pageBusy.current = true;
    setLoadingMore(true);
    setPageError("");
    try {
      const result = await getSharedOngoingTripChoices(viewerId, ownerId, {
        cursor,
      });
      if (!active.current) return;
      if (!result.success || !result.data) {
        if (
          "code" in result &&
          (result.code === "FORBIDDEN" || result.code === "UNAUTHENTICATED")
        ) {
          setTrips([]);
          setTripId("");
          setCursor(null);
          setLoadError(result.error || "These trips are unavailable.");
        } else if ("code" in result && result.code === "CONFLICT") {
          setCursor(null);
          setLoading(true);
          setAttempt((previous) => previous + 1);
        } else setPageError(result.error || "Could not load more trips.");
        return;
      }
      setTrips((previous) => {
        const ids = new Set(previous.map((trip) => trip.id));
        return [
          ...previous,
          ...result.data.filter((trip) => !ids.has(trip.id)),
        ];
      });
      setCursor(result.nextCursor);
    } catch {
      if (active.current) setPageError("Could not load more trips. Try again.");
    } finally {
      pageBusy.current = false;
      if (active.current) setLoadingMore(false);
    }
  }

  async function add() {
    const trip = trips.find((trip) => trip.id === tripId);
    if (
      busy.current ||
      loading ||
      loadError ||
      !trip ||
      !gearIds.length ||
      gearIds.length > 100
    )
      return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const result = await addMultipleGearToTrip(
        trip.id,
        gearIds,
        viewerId,
        true,
      );
      if (!active.current) return;
      if (!result.success) {
        setError(
          result.error ||
            "Could not add this gear. Your selection is still here.",
        );
        return;
      }
      onAdded({
        id: trip.id,
        name: trip.name,
        count: result.count ?? gearIds.length,
      });
    } catch {
      if (active.current)
        setError(
          "Connection interrupted. Your selection is still here. Try again.",
        );
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy.current) onClose();
      }}
      title="Add to a trip"
    >
      <p className="text-sm text-neutral-500">
        {gearIds.length} {gearIds.length === 1 ? "item" : "items"} from{" "}
        {ownerName}’s closet. New items still need {ownerName}’s confirmation.
      </p>
      {loading ? (
        <p role="status" className="py-8 text-sm text-neutral-500">
          Finding trips you’ve both joined…
        </p>
      ) : loadError ? (
        <div className="py-6">
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {loadError}
          </p>
          <button
            type="button"
            className="secondary-button mt-4"
            onClick={() => {
              setLoading(true);
              setLoadError("");
              setAttempt((value) => value + 1);
            }}
          >
            Retry loading trips
          </button>
        </div>
      ) : !trips.length ? (
        <div className="py-6">
          <h4 className="font-medium">No shared trips yet</h4>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            Invite {ownerName} to a trip first. You can add their gear after
            they join.
          </p>
          <Link
            href={`/dashboard/trips?create=true&friend=${encodeURIComponent(ownerId)}`}
            className="primary-button mt-4"
          >
            Plan with {ownerName}
          </Link>
        </div>
      ) : (
        <fieldset
          disabled={pending}
          className="mt-5 max-h-64 space-y-2 overflow-y-auto"
        >
          <legend className="sr-only">Choose a shared trip</legend>
          {trips.map((trip) => (
            <label
              key={trip.id}
              className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-lg border p-3 ${tripId === trip.id ? "border-emerald-700 bg-emerald-50 dark:bg-emerald-950" : "border-neutral-200 dark:border-neutral-700"}`}
            >
              <input
                type="radio"
                name="closet-trip"
                value={trip.id}
                checked={tripId === trip.id}
                onChange={() => {
                  if (!busy.current) {
                    setTripId(trip.id);
                    setError("");
                  }
                }}
                className="accent-emerald-800"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{trip.name}</span>
                <span className="mt-1 block text-xs text-neutral-500">
                  {new Date(trip.startDate).toLocaleDateString("en-CA", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                  {trip.location ? ` · ${trip.location}` : ""}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {pageError && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {pageError}
        </p>
      )}
      {cursor && !loadError && (
        <button
          type="button"
          className="secondary-button mt-3"
          disabled={loadingMore || pending}
          onClick={() => void loadMore()}
        >
          {loadingMore
            ? "Loading trips…"
            : pageError
              ? "Retry more trips"
              : "Load more trips"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {!!trips.length && !loading && !loadError && (
        <button
          type="button"
          disabled={pending || !tripId}
          onClick={() => void add()}
          className="primary-button mt-5 w-full"
        >
          {pending
            ? "Adding gear…"
            : `Add ${gearIds.length} ${gearIds.length === 1 ? "item" : "items"}`}
        </button>
      )}
    </Modal>
  );
}
