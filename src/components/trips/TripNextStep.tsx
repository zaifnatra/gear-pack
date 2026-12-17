"use client";
import Link from "next/link";
import { getTripNextStep, TRIP_GEAR_FOCUS_EVENT } from "@/lib/trip-next-step";
import type { CrewGear, CrewMember } from "@/lib/crew-check";

export function TripNextStep(props: {
  members: CrewMember[];
  gear: CrewGear[];
  currentUserId: string;
  organizerId?: string;
  tripEnded?: boolean;
  tripId?: string;
}) {
  const next = getTripNextStep(props);
  const href = props.tripId && next.itemId
    ? `/dashboard/trips/${encodeURIComponent(props.tripId)}?gear=${encodeURIComponent(next.itemId)}#trip-gear-${encodeURIComponent(next.itemId)}`
    : "#trip-packing-list";
  return <div className="mt-5 rounded-lg bg-[#f1f5ed] p-4 dark:bg-emerald-950/50">
    <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Next step</p>
    <h3 className="mt-1 font-heading text-lg font-semibold">{next.title}</h3>
    <p className="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-300">{next.detail}</p>
    <Link href={href} onClick={event => {
      if (props.tripId && next.itemId && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)
        window.dispatchEvent(new CustomEvent(TRIP_GEAR_FOCUS_EVENT, { detail: { tripId: props.tripId, gearId: next.itemId } }));
    }} className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-emerald-800 underline underline-offset-4 dark:text-emerald-300">{next.action}</Link>
  </div>;
}
