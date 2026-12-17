"use client";

import type { TripClosetItem } from "@/lib/services/tripGear";
import { useState, useEffect, useRef } from "react";
import { addMultipleGearToTrip, getTripClosetGear } from "@/app/actions/tripGear";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface AddTripGearModalProps {
  isOpen: boolean;
  onClose: () => void;
  tripId: string;
  userId: string;
  isShared?: boolean;
  existingGearIds?: string[];
}

export function AddTripGearModal(props: AddTripGearModalProps) {
  return <AddTripGearSession key={JSON.stringify([props.tripId, props.userId, props.isShared ?? true])} {...props} />;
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const [previousOpen, setPreviousOpen] = useState(isOpen);
  if (isOpen !== previousOpen) {
    setPreviousOpen(isOpen);
    setSelectedIds(new Set());
    setSearch("");
    setClosetOwner("");
    setLoading(true);
  }

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getTripClosetGear(tripId, isShared)
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setGear(res.data);
          setLoadError("");
        } else setLoadError(res.error || "Could not load crew closets.");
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

  const availableIds = new Set(gear.filter(item => !existingGearIds.includes(item.id)).map(item => item.id));
  const selectedGearIds = [...selectedIds].filter(id => availableIds.has(id));

  const closetOwners = Array.from(new Map(gear.map(item => [item.userId, item.user])).values());
  const filteredGear = gear.filter(
    (item) =>
      !existingGearIds.includes(item.id) &&
      (!closetOwner || item.userId === closetOwner) &&
      (item.name.toLowerCase().includes(search.toLowerCase()) ||
        item.brand?.toLowerCase().includes(search.toLowerCase())),
  );

  const toggleSelection = (id: string) => {
    if (busy.current || !availableIds.has(id)) return;
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const handleAdd = async () => {
    if (busy.current || loading || loadError || selectedGearIds.length === 0) return;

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
      } else setError(res.error || "Failed to add gear");
    } catch {
      if (mounted.current) setError("Could not add gear. Try again.");
    } finally {
      busy.current = false;
      if (mounted.current) setAdding(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => { if (!busy.current) onClose(); }}
      title={isShared ? "Add shared gear" : "Add my gear"}
    >
      <p className="mb-4 text-sm text-neutral-500">
        {isShared ? "Choose what to take from your crew’s closets." : "Choose from your closet."} Items already on this trip are hidden.
      </p>
      {(error || loadError) && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {loadError || error}
        </p>
      )}
      {loadError && !loading && <button type="button" className="secondary-button mb-4" onClick={() => { setLoading(true); setLoadError(""); setRetry(value => value + 1); }}>Retry loading closets</button>}
      {isShared && closetOwners.length > 1 && (
        <select disabled={adding || loading || !!loadError} aria-label="Choose a closet" className="field mb-3" value={closetOwner} onChange={event => setClosetOwner(event.target.value)}>
          <option value="">All crew closets</option>
          {closetOwners.map(owner => <option key={owner.id} value={owner.id}>{owner.id === userId ? "My closet" : `${owner.fullName || owner.username}’s closet`}</option>)}
        </select>
      )}
      <div className="mb-4">
        <input
          aria-label={isShared ? "Search crew closets" : "Search your closet"}
          type="search"
          disabled={adding || loading || !!loadError}
          placeholder="Search for tent, stove, etc..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 dark:border-neutral-800 dark:bg-neutral-800"
          autoFocus
        />
      </div>

      <div className="mb-4 h-64 overflow-y-auto space-y-2 rounded-lg border border-neutral-100 bg-neutral-50/50 p-2 dark:border-neutral-800 dark:bg-neutral-800/50">
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500 animate-pulse">
            Loading closet...
          </div>
        ) : loadError ? null : filteredGear.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500">
            <div className="text-center">
              {search
                ? `No matching gear for “${search}”.`
                : gear.length
                  ? "No more gear in this view."
                  : isShared ? "No gear available from your crew yet." : "Your closet is empty."}
              {gear.length === 0 && isShared && <p className="mt-2">Friends’ gear appears after they join the trip.</p>}
              {gear.length === 0 && (
                <Link
                  href="/dashboard/gear"
                  className="mt-3 block font-medium text-emerald-700 dark:text-emerald-400"
                >
                  Add gear to your closet
                </Link>
              )}
            </div>
          </div>
        ) : (
          filteredGear.map((item) => (
            <button
              key={item.id}
              disabled={adding}
              aria-pressed={selectedIds.has(item.id)}
              onClick={() => toggleSelection(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left text-sm transition-all ${
                selectedIds.has(item.id)
                  ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20"
                  : "border-transparent hover:bg-white dark:hover:bg-neutral-800"
              }`}
            >
              <div
                className={`relative flex h-5 w-5 items-center justify-center rounded border ${selectedIds.has(item.id) ? "bg-emerald-500 border-emerald-500" : "border-neutral-300 dark:border-neutral-600"}`}
              >
                {selectedIds.has(item.id) && (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-white"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </div>
              <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-md bg-neutral-200 object-cover dark:bg-neutral-700">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : null}
              </div>
              <div className="flex-1">
                <div className="font-medium text-neutral-900 dark:text-neutral-100">
                  {item.name}
                </div>
                {isShared && item.user && <p className="text-xs text-neutral-500">{item.userId === userId ? "My closet" : `${item.user.fullName || item.user.username}’s closet`}</p>}
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <span>{item.brand}</span>
                  {item.weightGrams != null && (
                    <span>• {item.weightGrams}g</span>
                  )}
                </div>
              </div>
            </button>
          ))
        )}
      </div>

      <div className="flex justify-end gap-3">
        <button
          disabled={adding}
          onClick={() => { if (!busy.current) onClose(); }}
          className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          Cancel
        </button>
        <button
          onClick={handleAdd}
          disabled={selectedGearIds.length === 0 || adding || loading || !!loadError}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {adding
            ? "Adding..."
            : `Add ${selectedGearIds.length} Item${selectedGearIds.length !== 1 ? "s" : ""}`}
        </button>
      </div>
    </Modal>
  );
}
