"use client";

import { useRef, useState } from "react";
import { DestinationPicker } from "@/components/trips/DestinationPicker";
import type { Destination } from "@/lib/destinations";

export function DemoDestination({ destination, onSelect }: {
  destination?: Destination;
  onSelect: (destination: Destination | undefined) => void;
}) {
  const [editing, setEditing] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const closeSearch = () => { setEditing(false); toggle.current?.focus(); };
  return <section aria-label="Trip destination" className="mb-6 border-b border-neutral-200 pb-6 dark:border-neutral-800">
    <h2 className="text-sm font-medium">Destination</h2>
    {destination ? <>
      <p className="mt-3 text-sm">{destination.name}</p>
      <p className="mt-1 text-xs text-neutral-500">{destination.location}</p>
      {destination.kind === "hike" && <p className="mt-1 text-xs text-neutral-500">
        {destination.distanceKm !== undefined ? `${destination.distanceKm} km` : "Imported route"}
        {destination.elevationGainMeters !== undefined ? ` · ${destination.elevationGainMeters} m gain` : ""}
        {" · GPX estimate"}
      </p>}
    </> : <p className="mt-2 text-sm text-neutral-500">Choose a place or your own GPX route.</p>}
    <button ref={toggle} type="button" onClick={() => setEditing(!editing)} aria-expanded={editing} className="mt-3 text-sm font-medium text-emerald-800 dark:text-emerald-400">
      {editing ? "Close destination search" : destination ? "Change destination" : "Add a destination"}
    </button>
    {editing && <div className="mt-4 space-y-3">
      <DestinationPicker selected={destination} onSelect={next => { onSelect(next); closeSearch(); }} />
      {destination && <button type="button" onClick={() => { onSelect(undefined); closeSearch(); }} className="text-sm text-neutral-500">Remove destination</button>}
    </div>}
  </section>;
}
