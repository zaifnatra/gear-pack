"use client";

import type { TripGearDetails } from "@/types/entities";
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AddTripGearModal } from "./AddTripGearModal";
import { togglePacked, removeGearFromTrip } from "@/app/actions/tripGear";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "next/navigation";
import { TripGearControls, packingBlocker, type GearCommitment } from "./TripGearControls";
import type { CrewMember } from "@/lib/crew-check";
import { TRIP_GEAR_FOCUS_EVENT } from "@/lib/trip-next-step";

export function TripGearList(props: Parameters<typeof TripGearListSession>[0]) {
  return <TripGearListSession key={JSON.stringify([props.currentUserId, props.tripId])} {...props} />;
}

function TripGearListSession({
  tripId,
  currentUserId,
  gearList,
  members = [],
  organizerId,
  focusedGearId,
}: {
  tripId: string;
  currentUserId: string;
  gearList: (TripGearDetails & GearCommitment)[];
  members?: CrewMember[];
  organizerId?: string;
  focusedGearId?: string;
}) {
  const targetItem = gearList.find(item => item.id === focusedGearId &&
    (item.isShared || item.gear.userId === currentUserId || item.carriedById === currentUserId));
  const targetMode = targetItem && !targetItem.isShared ? "mine" : "shared";
  const [selection, setSelection] = useState<{ target?: string; mode: "shared" | "mine"; hidePacked: boolean; focusId?: string; request: number }>({ target: focusedGearId, mode: targetMode, hidePacked: false, focusId: targetItem?.id, request: 0 });
  const mode = selection.target === focusedGearId ? selection.mode : targetMode;
  const hidePacked = selection.target === focusedGearId ? selection.hidePacked : false;
  const focusId = selection.target === focusedGearId ? selection.focusId : targetItem?.id;
  const focusRow = useRef<HTMLDivElement>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const busyIds = useRef(new Set<string>());
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const router = useRouter();
  const clearPrivateGear = (message: string) => {
    setDenied(true);
    setError(message);
    setRemovingId(null);
    setIsAddModalOpen(false);
    router.refresh();
  };
  useEffect(() => {
    const focus = (event: Event) => {
      const detail = (event as CustomEvent<{ tripId?: string; gearId?: string }>).detail;
      if (detail?.tripId !== tripId || typeof detail.gearId !== "string") return;
      const item = gearList.find(item => item.id === detail.gearId && (item.isShared || item.gear.userId === currentUserId || item.carriedById === currentUserId));
      if (item) setSelection(previous => ({ target: focusedGearId, mode: item.isShared ? "shared" : "mine", hidePacked: false, focusId: item.id, request: previous.request + 1 }));
    };
    window.addEventListener(TRIP_GEAR_FOCUS_EVENT, focus);
    return () => window.removeEventListener(TRIP_GEAR_FOCUS_EVENT, focus);
  }, [tripId, gearList, currentUserId, focusedGearId]);
  useEffect(() => {
    if (focusId && focusRow.current) {
      focusRow.current.scrollIntoView?.({ block: "nearest" });
      focusRow.current.focus({ preventScroll: true });
    }
  }, [focusId, selection.request]);
  const shared = gearList.filter((item) => item.isShared);
  const mine = gearList.filter(
    (item) =>
      !item.isShared &&
      (item.gear.userId === currentUserId ||
        item.carriedById === currentUserId),
  );
  const selectedList = mode === "shared" ? shared : mine;
  const filteredList = selectedList.filter(
    (item) => !hidePacked || !item.isPacked,
  );
  const activeList = selectedList.filter(item => !item.returnedAt);
  const packed = activeList.filter((item) => item.isPacked).length;

  const mutateItem = async (
    id: string,
    operation: () => Promise<{ success: boolean; error?: string; code?: string }>,
  ) => {
    if (!mounted.current || denied || busyIds.current.has(id)) return;
    busyIds.current.add(id);
    setPendingIds((previous) => new Set(previous).add(id));
    setError("");
    try {
      const result = await operation();
      if (!mounted.current) return;
      if (result.success) {
        setRemovingId(null);
        router.refresh();
      } else if (["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
        clearPrivateGear(result.error || "This gear is unavailable.");
      else setError(result.error || "Could not update this item.");
    } catch {
      if (mounted.current) setError("Could not update this item. Try again.");
    } finally {
      busyIds.current.delete(id);
      if (mounted.current) setPendingIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  };

  if (denied) return <p role="alert">{error}</p>;

  return (
    <section
      aria-labelledby="packing-list-heading"
      className="surface p-5 md:p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2
          id="packing-list-heading"
          className="font-heading text-xl font-semibold"
        >
          Packing list
        </h2>
        <button
          onClick={() => setIsAddModalOpen(true)}
          className="primary-button"
        >
          <Plus size={16} />
          {mode === "shared" ? "Add shared gear" : "Add my gear"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {error}
        </p>
      )}
      <div aria-label="Packing list views" className="mb-4 flex gap-2">
        {(
          [
            { value: "shared", label: "Shared gear", count: shared.length },
            { value: "mine", label: "My gear", count: mine.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            aria-pressed={mode === tab.value}
            onClick={() => setSelection(previous => ({ ...previous, target: focusedGearId, mode: tab.value, hidePacked }))}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${mode === tab.value ? "bg-emerald-900 text-white dark:bg-emerald-800" : "text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}
          >
            {tab.label}{" "}
            <span className="ml-1 text-xs opacity-70">{tab.count}</span>
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500">
        <span>
          {packed} of {activeList.length} gear entries packed
        </span>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={hidePacked}
            onChange={(event) => setSelection(previous => ({ ...previous, target: focusedGearId, mode, hidePacked: event.target.checked }))}
            className="h-4 w-4 rounded accent-emerald-700"
          />
          Hide packed
        </label>
      </div>
      <div className="space-y-2">
        {filteredList.length ? (
          filteredList.map((item) => (
            <div
              key={item.id}
              id={`trip-gear-${item.id}`}
              ref={item.id === focusId ? focusRow : undefined}
              tabIndex={-1}
              aria-label={`${item.gear.name} packing entry`}
              className={`scroll-mt-6 flex items-start gap-3 rounded-lg border p-3 focus:outline-2 focus:outline-offset-2 focus:outline-emerald-700 ${item.isPacked ? "border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900" : "border-neutral-200 dark:border-neutral-800"}`}
            >
              <input
                aria-label={`Mark ${item.gear.name} as packed`}
                type="checkbox"
                checked={item.isPacked}
                onChange={() =>
                  mutateItem(item.id, () =>
                    togglePacked(item.id, !item.isPacked),
                  )
                }
                disabled={pendingIds.has(item.id) || !!packingBlocker(item) || ![item.gear.userId, item.carriedById, organizerId].includes(currentUserId) || (!!members.length && !members.some(member => member.id === item.carriedById))}
                title={packingBlocker(item) || undefined}
                aria-describedby={`gear-${item.id}-status`}
                className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded accent-emerald-700 disabled:opacity-50"
              />
              <div className="min-w-0 flex-1">
                <p
                  className={`break-words text-sm font-medium ${item.isPacked ? "text-neutral-500" : ""}`}
                >
                  {item.gear.name}
                  {item.quantity > 1 && (
                    <span className="ml-2 font-normal text-neutral-500">
                      × {item.quantity}
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  {item.gear.weightGrams != null
                    ? `${item.gear.weightGrams * item.quantity} g`
                    : "Weight not recorded"}
                  {item.gear.brand ? ` · ${item.gear.brand}` : ""}
                </p>
                <p
                  className={`mt-1 text-xs ${item.carrier ? "text-neutral-500" : "text-amber-700 dark:text-amber-400"}`}
                >
                  {item.carrier
                    ? `Carried by ${item.carrier.fullName || item.carrier.username}`
                    : "No carrier assigned"}
                </p>
                <TripGearControls item={item} currentUserId={currentUserId} organizerId={organizerId} members={members} onAccessDenied={clearPrivateGear} />
              </div>
              {[item.gear.userId, item.carriedById, organizerId].includes(currentUserId) && (!item.handedOverAt || item.returnedAt) && <button
                aria-label={`Remove ${item.gear.name}`}
                disabled={pendingIds.has(item.id)}
                onClick={() => setRemovingId(item.id)}
                className="rounded-lg p-2 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
              >
                <Trash2 size={16} />
              </button>}
            </div>
          ))
        ) : (
          <div className="rounded-lg bg-neutral-50 p-5 text-sm text-neutral-500 dark:bg-neutral-900">
            {hidePacked && selectedList.length
              ? "Every entry in this view is packed."
              : mode === "shared"
                ? "Add the equipment your crew will share, such as a tent or stove."
                : "Add your own gear to this trip. Only your listed gear appears here."}
          </div>
        )}
      </div>
      <Modal
        isOpen={!!removingId}
        onClose={() => setRemovingId(null)}
        title="Remove from trip"
      >
        <p className="text-sm text-neutral-500">
          This item will stay in its owner’s closet.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            onClick={() => setRemovingId(null)}
            className="secondary-button"
          >
            Cancel
          </button>
          <button
            disabled={!removingId || pendingIds.has(removingId)}
            onClick={() =>
              removingId &&
              mutateItem(removingId, () => removeGearFromTrip(removingId))
            }
            className="primary-button"
          >
            Remove item
          </button>
        </div>
      </Modal>
      <AddTripGearModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        tripId={tripId}
        userId={currentUserId}
        isShared={mode === "shared"}
        existingGearIds={gearList.map((item) => item.gearId)}
      />
    </section>
  );
}
