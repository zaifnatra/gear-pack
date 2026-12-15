"use client";

import type { GearWithCategory } from "@/types/entities";
import { useState, useEffect } from "react";
import { getGearItems } from "@/app/actions/gear";
import { addMultipleGearToTrip } from "@/app/actions/tripGear";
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

export function AddTripGearModal({
  isOpen,
  onClose,
  tripId,
  userId,
  isShared = true,
  existingGearIds = [],
}: AddTripGearModalProps) {
  const router = useRouter();
  const [gear, setGear] = useState<GearWithCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  const [previousOpen, setPreviousOpen] = useState(isOpen);
  if (isOpen !== previousOpen) {
    setPreviousOpen(isOpen);
    setSelectedIds(new Set());
    setSearch("");
    setLoading(true);
  }

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getGearItems(userId)
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setGear(res.data);
          setError("");
        } else setError(res.error || "Could not load your closet.");
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError("Could not load your closet. Try again.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, userId]);

  const filteredGear = gear.filter(
    (item) =>
      !existingGearIds.includes(item.id) &&
      (item.name.toLowerCase().includes(search.toLowerCase()) ||
        item.brand?.toLowerCase().includes(search.toLowerCase())),
  );

  const toggleSelection = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const handleAdd = async () => {
    if (selectedIds.size === 0) return;

    setAdding(true);
    try {
      const res = await addMultipleGearToTrip(
        tripId,
        Array.from(selectedIds),
        userId,
        isShared,
      );
      if (res.success) {
        router.refresh();
        onClose();
        setSelectedIds(new Set());
      } else setError(res.error || "Failed to add gear");
    } catch {
      setError("Could not add gear. Try again.");
    } finally {
      setAdding(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isShared ? "Add shared gear" : "Add my gear"}
    >
      <p className="mb-4 text-sm text-neutral-500">
        Choose from your closet. Items already on this trip are hidden.
      </p>
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="mb-4">
        <input
          aria-label="Search your closet"
          type="search"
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
        ) : filteredGear.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500">
            <div className="text-center">
              {search
                ? `No matching gear for “${search}”.`
                : gear.length
                  ? "All your gear is already on this trip."
                  : "Your closet is empty."}
              {gear.length === 0 && (
                <Link
                  href="/dashboard/gear"
                  className="mt-3 block font-medium text-emerald-700 dark:text-emerald-400"
                >
                  Add gear to your closet →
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
          onClick={onClose}
          className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          Cancel
        </button>
        <button
          onClick={handleAdd}
          disabled={selectedIds.size === 0 || adding}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {adding
            ? "Adding..."
            : `Add ${selectedIds.size} Item${selectedIds.size !== 1 ? "s" : ""}`}
        </button>
      </div>
    </Modal>
  );
}
