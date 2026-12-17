"use client";

import type { TripClosetItem } from "@/lib/services/tripGear";
import { useState, useEffect, useRef } from "react";
import {
  addMultipleGearToTrip,
  getTripClosetGear,
} from "@/app/actions/tripGear";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { SocialAvatar } from "@/components/social/SocialAvatar";
import { formatWeight } from "@/lib/gear";
import { canOptimizeImage } from "@/lib/images";

interface AddTripGearModalProps {
  isOpen: boolean;
  onClose: () => void;
  tripId: string;
  userId: string;
  isShared?: boolean;
  existingGearIds?: string[];
}

export function AddTripGearModal(props: AddTripGearModalProps) {
  return props.isOpen ? (
    <AddTripGearSession
      key={JSON.stringify([props.tripId, props.userId, props.isShared ?? true])}
      {...props}
    />
  ) : null;
}

function GearPhoto({ item }: { item: TripClosetItem }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return (
    <div className="relative flex h-28 items-center justify-center overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800">
      {item.imageUrl && failedSource !== item.imageUrl ? (
        <Image
          src={item.imageUrl}
          alt=""
          width={240}
          height={160}
          unoptimized={!canOptimizeImage(item.imageUrl)}
          onError={() => setFailedSource(item.imageUrl)}
          className="h-full w-full object-contain p-2"
        />
      ) : (
        <span className="px-3 text-center text-xs text-neutral-500">
          {item.category?.name || "Gear"}
          <span className="mt-1 block text-[11px]">No photo</span>
        </span>
      )}
    </div>
  );
}

function AddTripGearSession({
  isOpen,
  onClose,
  tripId,
  userId,
  isShared = true,
  existingGearIds = [],
}: AddTripGearModalProps) {
  const router = useRouter();
  const [gear, setGear] = useState<TripClosetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [closetOwner, setClosetOwner] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [adding, setAdding] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clearPrivateGear = (message: string) => {
    setDenied(true);
    setGear([]);
    setSelectedIds(new Set());
    setClosetOwner("");
    setSearch("");
    setError(message);
    setLoadError("");
  };

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getTripClosetGear(tripId, isShared)
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setGear(res.data);
          setLoadError("");
        } else if ("code" in res && ["FORBIDDEN", "UNAUTHENTICATED"].includes(String(res.code)))
          clearPrivateGear(res.error || "These closets are unavailable.");
        else setLoadError(res.error || "Could not load crew closets.");
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setLoadError("Could not load crew closets. Try again.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, tripId, isShared, retry]);

  const availableIds = new Set(
    gear
      .filter((item) => !existingGearIds.includes(item.id))
      .map((item) => item.id),
  );
  const selectedGearIds = [...selectedIds].filter((id) => availableIds.has(id));
  if (selectedGearIds.length !== selectedIds.size) {
    setSelectedIds(new Set(selectedGearIds));
  }
  const selectedGear = gear.filter((item) => selectedGearIds.includes(item.id));
  const knownWeight = selectedGear.reduce(
    (total, item) => total + (item.weightGrams ?? 0),
    0,
  );
  const unknownWeights = selectedGear.filter(
    (item) => item.weightGrams == null,
  ).length;
  const query = search.trim().toLowerCase();
  const closetOwners = Array.from(
    new Map(
      gear
        .filter((item) => availableIds.has(item.id))
        .map((item) => [item.userId, item.user]),
    ).values(),
  );
  const filteredGear = gear.filter(
    (item) =>
      !existingGearIds.includes(item.id) &&
      (selectedOnly
        ? selectedIds.has(item.id)
        : (!closetOwner || item.userId === closetOwner) &&
          [item.name, item.brand, item.category?.name].some((value) =>
            value?.toLowerCase().includes(query),
          )),
  );

  const toggleSelection = (id: string) => {
    if (busy.current || !availableIds.has(id)) return;
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      if (selectedGearIds.length >= 100) {
        setError("Choose up to 100 items at a time.");
        return;
      }
      newSet.add(id);
    }
    setSelectedIds(newSet);
    setError("");
  };

  const handleAdd = async () => {
    if (denied || busy.current || loading || loadError || selectedGearIds.length === 0)
      return;

    busy.current = true;
    setAdding(true);
    setError("");
    try {
      const res = await addMultipleGearToTrip(
        tripId,
        selectedGearIds,
        userId,
        isShared,
      );
      if (!mounted.current) return;
      if (res.success) {
        router.refresh();
        onClose();
        setSelectedIds(new Set());
      } else if ("code" in res && ["FORBIDDEN", "UNAUTHENTICATED"].includes(String(res.code)))
        clearPrivateGear(res.error || "These closets are unavailable.");
      else setError(res.error || "Failed to add gear");
    } catch {
      if (mounted.current) setError("Could not add gear. Try again.");
    } finally {
      busy.current = false;
      if (mounted.current) setAdding(false);
    }
  };

  if (!isOpen) return null;
  if (denied) return <Modal isOpen onClose={onClose} title={isShared ? "Add shared gear" : "Add my gear"}><p role="alert">{error}</p></Modal>;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!busy.current) onClose();
      }}
      title={isShared ? "Add shared gear" : "Add my gear"}
    >
      <p className="mb-5 text-sm text-neutral-500">
        {isShared
          ? "Choose gear from the friends who’ve joined. Owners confirm what they lend."
          : "Choose what you’re bringing from your closet."}
      </p>
      {(error || loadError) && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {loadError || error}
        </p>
      )}
      {loadError && !loading && !denied && (
        <button
          type="button"
          className="secondary-button mb-4"
          onClick={() => {
            setLoading(true);
            setLoadError("");
            setRetry((value) => value + 1);
          }}
        >
          Retry loading closets
        </button>
      )}
      {isShared && closetOwners.length > 1 && (
        <div
          role="group"
          aria-label="Choose a closet"
          className="mb-4 flex gap-2 overflow-x-auto pb-2"
        >
          <button
            type="button"
            disabled={adding || loading || !!loadError}
            aria-pressed={!closetOwner && !selectedOnly}
            className={`min-h-14 shrink-0 rounded-lg border px-3 text-sm font-medium ${!closetOwner && !selectedOnly ? "border-emerald-800 bg-emerald-50 dark:bg-emerald-950" : "border-neutral-200 dark:border-neutral-800"}`}
            onClick={() => {
              setClosetOwner("");
              setSelectedOnly(false);
            }}
          >
            All closets
          </button>
          {closetOwners.map((owner) => (
            <button
              key={owner.id}
              type="button"
              disabled={adding || loading || !!loadError}
              aria-pressed={closetOwner === owner.id && !selectedOnly}
              onClick={() => {
                setClosetOwner(owner.id);
                setSelectedOnly(false);
              }}
              className={`flex min-h-14 shrink-0 items-center gap-2 rounded-lg border px-3 text-left text-sm ${closetOwner === owner.id && !selectedOnly ? "border-emerald-800 bg-emerald-50 dark:bg-emerald-950" : "border-neutral-200 dark:border-neutral-800"}`}
            >
              <span aria-hidden="true">
                <SocialAvatar
                  src={owner.avatarUrl}
                  name={owner.fullName || owner.username}
                  size="sm"
                />
              </span>
              {owner.id === userId
                ? "My closet"
                : `${owner.fullName || owner.username}’s closet`}
            </button>
          ))}
        </div>
      )}
      {!selectedOnly && (
        <div className="mb-4">
          <input
            aria-label={isShared ? "Search crew closets" : "Search your closet"}
            type="search"
            disabled={adding || loading || !!loadError}
            placeholder="Search gear or categories"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="field"
            autoFocus
          />
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-neutral-500" aria-live="polite">
          {loading
            ? "Loading closets…"
            : loadError
              ? "Closets unavailable"
              : `${filteredGear.length} ${selectedOnly ? "selected" : "available"} item${filteredGear.length === 1 ? "" : "s"}`}
        </p>
        {(selectedGearIds.length > 0 || selectedOnly) && (
          <button
            type="button"
            disabled={adding || loading || !!loadError}
            aria-pressed={selectedOnly}
            className="min-h-10 text-sm font-medium text-emerald-800 dark:text-emerald-400"
            onClick={() => setSelectedOnly((value) => !value)}
          >
            {selectedOnly
              ? "Browse all gear"
              : `Review ${selectedGearIds.length} selected`}
          </button>
        )}
      </div>
      <div className="max-h-[45dvh] min-h-48 overflow-y-auto overscroll-contain pb-2">
        {loading ? (
          <p
            role="status"
            className="py-12 text-center text-sm text-neutral-500"
          >
            Loading crew closets…
          </p>
        ) : loadError ? null : filteredGear.length === 0 ? (
          <div className="py-10 text-center text-sm text-neutral-500">
            <p>
              {selectedOnly
                ? "Nothing selected yet."
                : query
                  ? `No matching gear for “${search.trim()}”.`
                  : gear.length
                    ? "No more gear in this closet."
                    : isShared
                      ? "No gear available from your crew yet."
                      : "Your closet is empty."}
            </p>
            {!selectedOnly && (query || closetOwner) && (
              <button
                type="button"
                className="secondary-button mt-4"
                onClick={() => {
                  setSearch("");
                  setClosetOwner("");
                }}
              >
                Show all available gear
              </button>
            )}
            {gear.length === 0 && isShared && (
              <p className="mt-2">
                Friends’ gear appears after they join the trip.
              </p>
            )}
            {gear.length === 0 && (
              <Link
                href="/dashboard/gear"
                className="mt-4 inline-block font-medium text-emerald-800 dark:text-emerald-400"
              >
                Add gear to your closet
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filteredGear.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={adding}
                aria-pressed={selectedIds.has(item.id)}
                onClick={() => toggleSelection(item.id)}
                className={`relative min-w-0 rounded-xl border p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 ${selectedIds.has(item.id) ? "border-emerald-800 bg-emerald-50 dark:bg-emerald-950" : "border-neutral-200 bg-white hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900"}`}
              >
                <GearPhoto item={item} />
                <span
                  aria-hidden="true"
                  className={`absolute right-4 top-4 flex size-6 items-center justify-center rounded-full border ${selectedIds.has(item.id) ? "border-emerald-800 bg-emerald-800 text-white" : "border-neutral-300 bg-white dark:bg-neutral-900"}`}
                >
                  {selectedIds.has(item.id) && (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
                <span className="mt-3 block break-words px-1 text-sm font-medium">
                  {item.name}
                </span>
                {isShared && (
                  <span className="mt-1 block truncate px-1 text-xs text-neutral-500">
                    {item.userId === userId
                      ? "My closet"
                      : `${item.user.fullName || item.user.username}’s closet`}
                  </span>
                )}
                <span className="mb-1 mt-2 block px-1 text-xs text-neutral-500">
                  {[
                    item.brand,
                    item.weightGrams != null
                      ? formatWeight(item.weightGrams)
                      : "Weight not added",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sticky -bottom-6 -mx-6 mt-4 border-t border-neutral-200 bg-white px-6 pb-6 pt-4 dark:border-neutral-800 dark:bg-neutral-900">
        <div
          className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          aria-live="polite"
        >
          <p className="font-medium">
            {selectedGearIds.length} item
            {selectedGearIds.length === 1 ? "" : "s"} selected
          </p>
          {selectedGearIds.length > 0 && (
            <p className="text-xs text-neutral-500">
              {unknownWeights === selectedGearIds.length
                ? "Weights not added"
                : `${formatWeight(knownWeight)}${unknownWeights ? ` known · ${unknownWeights} missing weight` : " listed weight"}`}
            </p>
          )}
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={adding}
            onClick={() => {
              if (!busy.current) onClose();
            }}
            className="secondary-button"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAdd}
            disabled={
              selectedGearIds.length === 0 || adding || loading || !!loadError
            }
            className="primary-button min-w-0 flex-1"
          >
            {adding
              ? "Adding…"
              : `Add ${selectedGearIds.length} Item${selectedGearIds.length !== 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
