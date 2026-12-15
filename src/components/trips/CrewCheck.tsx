import { CircleCheck, Users } from "lucide-react";
import {
  checkCrewPacking,
  type CrewGear,
  type CrewMember,
} from "@/lib/crew-check";

export function CrewCheck({
  members,
  gear,
}: {
  members: CrewMember[];
  gear: CrewGear[];
}) {
  const check = checkCrewPacking(members, gear);
  const maxWeight = Math.max(
    1,
    ...check.loads.map((load) => load.knownWeightGrams),
  );
  const weight = (grams: number) => `${(grams / 1000).toFixed(2)} kg`;
  return (
    <section
      aria-labelledby="crew-check-heading"
      className="surface p-5 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="crew-check-heading"
            className="flex items-center gap-2 font-heading text-xl font-semibold"
          >
            <Users className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            Crew check
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            {members.length} joined · {check.packedEntries} of{" "}
            {check.totalEntries} gear entries packed
          </p>
        </div>
        {gear.length > 0 && (
          <span className="text-sm font-medium">
            {check.unpacked.length
              ? `${check.unpacked.length} still to pack`
              : "Listed gear packed"}
          </span>
        )}
      </div>
      {gear.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-500">
          Add gear to the trip to see assignments and listed weights.
        </p>
      ) : (
        <>
          <ul className="mt-4 space-y-3 text-sm">
            {check.unassigned.length > 0 && (
              <li>
                <strong>
                  {check.unassigned.length}{" "}
                  {check.unassigned.length === 1
                    ? "entry needs"
                    : "entries need"}{" "}
                  a carrier.
                </strong>{" "}
                {check.unassigned.map((item) => item.name).join(", ")}. Assign
                someone who has joined this trip.
              </li>
            )}
            {check.providersToConfirm.length > 0 && (
              <li>
                <strong>Confirm gear availability.</strong>{" "}
                {check.providersToConfirm.map((item) => item.name).join(", ")}:
                the owner is not in the joined crew. Check borrowing or handoff
                plans before relying on it.
              </li>
            )}
            {check.unknownWeights.length > 0 && (
              <li className="text-neutral-600 dark:text-neutral-400">
                <strong>
                  {check.unknownWeights.length}{" "}
                  {check.unknownWeights.length === 1
                    ? "weight is"
                    : "weights are"}{" "}
                  missing.
                </strong>{" "}
                {check.unknownWeights.map((item) => item.name).join(", ")}. The
                weight comparison is incomplete.
              </li>
            )}
            {check.unassigned.length === 0 &&
              check.providersToConfirm.length === 0 &&
              check.unknownWeights.length === 0 &&
              check.unpacked.length === 0 && (
                <li className="flex items-start gap-2">
                  <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <span>
                    Every listed entry has a joined carrier, recorded weight,
                    and packing confirmation.
                  </span>
                </li>
              )}
            {check.unassigned.length === 0 &&
              check.providersToConfirm.length === 0 &&
              check.unpacked.length > 0 && (
                <li className="text-neutral-500">
                  Carriers are assigned. Confirm entries in the packing list as
                  they go into the pack.
                </li>
              )}
          </ul>
          <details className="mt-5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <summary className="cursor-pointer text-sm font-medium">
              Listed weights by person
            </summary>
            <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {check.loads.map((load) => (
                <li key={load.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words font-medium">
                      {load.name}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {weight(load.knownWeightGrams)}
                      {load.unknownWeights > 0 ? " + unknown" : ""}
                    </span>
                  </div>
                  <div
                    className="my-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{
                        width: `${(load.knownWeightGrams / maxWeight) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-neutral-500">
                    {load.entries === 0
                      ? "No assigned gear"
                      : `${load.entries} assigned · ${load.sharedEntries} shared · ${load.packedEntries} packed`}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-neutral-500">
              Only gear listed on this trip is counted. Food, water, and
              unlisted items may add weight.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
