"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { applyPlannedKit, createReviewedTrip } from "@/app/actions/tripPlans";
import {
  getDemoTripSnapshot,
  getServerDemoTripSnapshot,
  readDemoTrip,
  saveDemoTrip,
  subscribeDemoTrip,
} from "@/lib/demo-trip";
import type { getTripPlanContext } from "@/lib/services/tripPlans";
import {
  clearTripReviewKey,
  ensureTripReviewKey,
  getTripReviewChoicesSnapshot,
  parseTripReviewChoices,
  readTripReviewKey,
  saveTripReviewChoices,
  subscribeTripReviewKey,
  type TripReviewChoices,
} from "@/lib/trip-plan-draft";

type Context = Extract<
  Awaited<ReturnType<typeof getTripPlanContext>>,
  { success: true }
>;
const sampleNames: Record<string, string> = {
  tent: "Two-person tent",
  headlamp: "Headlamp",
  mug: "Camp mug",
  stove: "Camp stove",
  filter: "Water filter",
  pack: "Trail backpack",
};
export function TripPlanReview({ context }: { context: Context }) {
  const demoRaw = useSyncExternalStore(
    subscribeDemoTrip,
    getDemoTripSnapshot,
    getServerDemoTripSnapshot,
  );
  return (
    <TripPlanReviewSession
      key={JSON.stringify([
        context.actorId,
        context.mode,
        context.source?.id,
        context.mode === "demo" ? demoRaw : null,
      ])}
      context={context}
      demoRaw={demoRaw}
    />
  );
}
function TripPlanReviewSession({
  context,
  demoRaw,
}: {
  context: Context;
  demoRaw: string | null;
}) {
  const router = useRouter();
  const demo = useMemo(() => readDemoTrip(demoRaw), [demoRaw]);
  const destination = context.mode === "demo" ? demo?.destination : undefined;
  const keyContext = `${context.actorId}:${context.mode}:${context.source?.id || demoRaw || "demo"}`;
  const importKey = useSyncExternalStore(
    subscribeTripReviewKey,
    () => readTripReviewKey(keyContext),
    () => "",
  );
  const savedRaw = useSyncExternalStore(
    subscribeTripReviewKey,
    () => getTripReviewChoicesSnapshot(keyContext),
    () => null,
  );
  const choices = useMemo((): TripReviewChoices => {
    const saved = parseTripReviewChoices(savedRaw);
    const allowedFriends = new Set(context.friends.map((friend) => friend.id));
    const friends = [
      ...new Set(
        saved?.friends ?? (context.mode === "reuse" ? [...allowedFriends] : []),
      ),
    ].filter((id) => allowedFriends.has(id));
    const allowedItems = new Map(
      context.items.map((item) => [item.gearId, item]),
    );
    const selected = [...new Set(saved?.selected ?? [])].filter((id) => {
      const item = allowedItems.get(id);
      return (
        item &&
        (context.mode !== "kit" || item.joined) &&
        (context.mode !== "reuse" ||
          item.joined ||
          friends.includes(item.ownerId))
      );
    });
    const sampleIds = new Set(demo?.items.map((item) => item.id) ?? []);
    const mapping: TripReviewChoices["mapping"] = {};
    const used = new Set<string>();
    for (const [sample, value] of Object.entries(saved?.mapping ?? {})) {
      if (
        sampleIds.has(sample as keyof typeof mapping) &&
        value &&
        allowedItems.has(value) &&
        !used.has(value)
      ) {
        mapping[sample as keyof typeof mapping] = value;
        used.add(value);
      }
    }
    return {
      name:
        saved?.name ??
        (context.mode === "reuse"
          ? context.source.name
          : destination?.name || "My next trip"),
      date: saved?.date ?? "",
      friends,
      selected,
      mapping,
    };
  }, [savedRaw, context, demo, destination]);
  const { name, date, friends, selected, mapping } = choices;
  const updateChoices = (patch: Partial<TripReviewChoices>) =>
    saveTripReviewChoices(keyContext, { ...choices, ...patch });
  useEffect(() => {
    if (
      savedRaw &&
      JSON.stringify(choices) !==
        JSON.stringify(parseTripReviewChoices(savedRaw))
    )
      saveTripReviewChoices(keyContext, choices);
  }, [savedRaw, choices, keyContext]);
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const saved = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    ensureTripReviewKey(keyContext);
  }, [keyContext]);
  const eligible = context.items.filter(
    (item) => context.mode !== "kit" || item.joined,
  );
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current || saved.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const result =
        context.mode === "kit"
          ? await applyPlannedKit(context.source.id, selected, context.actorId)
          : await createReviewedTrip(
              {
                importKey,
                trip: {
                  name: name.trim(),
                  startDate: date,
                  type: "OVERNIGHT",
                  difficulty: "MODERATE",
                  visibility: "FRIENDS_ONLY",
                  ...(destination
                    ? {
                        location: destination.location,
                        latitude: destination.latitude,
                        longitude: destination.longitude,
                        distance: destination.distanceKm,
                        elevationGain: destination.elevationGainMeters,
                        externalUrl: destination.sourceUrl,
                      }
                    : {}),
                },
                friendIds: friends,
                gearIds:
                  context.mode === "demo"
                    ? Object.values(mapping).filter(Boolean)
                    : selected,
                ...(context.mode === "reuse"
                  ? { sourceTripId: context.source.id }
                  : {}),
              },
              context.actorId,
            );
      if (!mounted.current) return;
      if (!result.success || !("tripId" in result)) {
        setError(
          result.error || "Could not save your review. Please try again.",
        );
        return;
      }
      saved.current = true;
      setCompleted(true);
      clearTripReviewKey(keyContext);
      if (context.mode === "demo") saveDemoTrip(null);
      router.push(`/dashboard/trips/${result.tripId}`);
      router.refresh();
    } catch {
      if (mounted.current)
        setError(
          "Connection interrupted. Your choices are still here. Please try again.",
        );
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return (
    <div className="mx-auto max-w-2xl space-y-7">
      <Link href="/dashboard/trips" className="text-sm text-neutral-500">
        Trips
      </Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold">
          {context.mode === "demo"
            ? "Bring your demo trip"
            : context.mode === "reuse"
              ? "Plan another trip"
              : "Review previous kit"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-neutral-500">
          {context.mode === "demo"
            ? "Choose real friends and match sample items to gear you own. Nothing is added without your review."
            : context.mode === "reuse"
              ? "Choose a new date and invite your crew again. Gear starts unpacked and commitments start fresh."
              : "Friends must join before their gear can be proposed. They still confirm their own equipment and carrying commitments."}
        </p>
      </header>
      <form onSubmit={submit} className="space-y-7">
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <fieldset disabled={pending || completed} className="space-y-7">
          {context.mode !== "kit" && (
            <>
              <section>
                <h2 className="mb-3 font-medium">Who’s coming?</h2>
                {context.friends.length ? (
                  <div className="space-y-2">
                    {context.friends.map((friend) => (
                      <label
                        key={friend.id}
                        className="flex min-h-11 items-center gap-3 rounded-md border border-neutral-200 px-3"
                      >
                        <input
                          type="checkbox"
                          checked={friends.includes(friend.id)}
                          onChange={(event) =>
                            updateChoices({
                              friends: event.target.checked
                                ? [...friends, friend.id]
                                : friends.filter((id) => id !== friend.id),
                            })
                          }
                        />
                        <span className="text-sm">
                          {friend.fullName || friend.username}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-neutral-500">
                    No accepted friends yet.{" "}
                    <Link
                      className="text-emerald-700 underline"
                      href="/dashboard/social"
                    >
                      Add friends
                    </Link>{" "}
                    or create a solo trip.
                  </p>
                )}
              </section>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-2 text-sm">
                  <span>Trip name</span>
                  <input
                    className="field"
                    value={name}
                    maxLength={120}
                    required
                    onChange={(event) =>
                      updateChoices({ name: event.target.value })
                    }
                  />
                </label>
                <label className="space-y-2 text-sm">
                  <span>New trip date</span>
                  <input
                    className="field"
                    type="date"
                    value={date}
                    min={new Date().toISOString().slice(0, 10)}
                    required
                    onChange={(event) =>
                      updateChoices({ date: event.target.value })
                    }
                  />
                </label>
              </div>
              {destination && (
                <div className="rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800">
                  <p className="font-medium">{destination.name}</p>
                  <p className="mt-1 text-neutral-500">
                    {destination.location}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {destination.source}
                    {destination.distanceKm !== undefined
                      ? ` · ${destination.distanceKm} km`
                      : ""}
                    {destination.elevationGainMeters !== undefined
                      ? ` · ${destination.elevationGainMeters} m gain`
                      : ""}
                  </p>
                  <p className="mt-2 text-xs text-neutral-500">
                    Your destination will be included in this trip.
                  </p>
                </div>
              )}
            </>
          )}
          <section>
            <h2 className="mb-3 font-medium">
              {context.mode === "demo"
                ? "Match your own gear"
                : "Choose kit items"}
            </h2>
            {context.mode !== "kit" && (
              <p className="mb-4 text-sm text-neutral-500">
                Your selected gear starts assigned to you. Friends’ gear waits
                for their new invitation and approval.
              </p>
            )}
            {context.mode === "demo" ? (
              <>
                {!demo ? (
                  <p className="text-sm text-neutral-500">
                    No saved demo trip in this tab.{" "}
                    <Link
                      href="/try?view=trips"
                      className="text-emerald-700 underline"
                    >
                      Open the demo
                    </Link>{" "}
                    or continue with a fresh trip.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {demo.items.map((item) => (
                      <label key={item.id} className="block space-y-2 text-sm">
                        <span>
                          {sampleNames[item.id]}{" "}
                          <span className="text-neutral-500">
                            · sample item
                          </span>
                        </span>
                        <select
                          className="field"
                          aria-label={`Match ${sampleNames[item.id]}`}
                          value={mapping[item.id] || ""}
                          onChange={(event) =>
                            updateChoices({
                              mapping: {
                                ...mapping,
                                [item.id]: event.target.value,
                              },
                            })
                          }
                        >
                          <option value="">Leave out for now</option>
                          {context.items
                            .filter(
                              (gear) =>
                                gear.gearId === mapping[item.id] ||
                                !Object.values(mapping).includes(gear.gearId),
                            )
                            .map((gear) => (
                              <option key={gear.gearId} value={gear.gearId}>
                                {gear.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
                {!context.items.length && (
                  <p className="mt-3 text-sm text-neutral-500">
                    Your closet is empty. Create the trip now and{" "}
                    <Link
                      href="/dashboard/gear"
                      className="text-emerald-700 underline"
                    >
                      add real gear
                    </Link>{" "}
                    later.
                  </p>
                )}
              </>
            ) : context.items.length ? (
              <div className="space-y-2">
                {context.items.map((item) => (
                  <label
                    key={item.gearId}
                    className="flex min-h-14 items-center gap-3 rounded-md border border-neutral-200 px-3 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(item.gearId)}
                      disabled={
                        (context.mode === "kit" && !item.joined) ||
                        (context.mode === "reuse" && item.ownerId !== context.actorId && !friends.includes(item.ownerId))
                      }
                      onChange={(event) =>
                        updateChoices({
                          selected: event.target.checked
                            ? [...selected, item.gearId]
                            : selected.filter((id) => id !== item.gearId),
                        })
                      }
                    />
                    <span className="text-sm">
                      <span className="block font-medium">{item.name}</span>
                      <span className="text-neutral-500">
                        {item.ownerName}
                        {context.mode === "reuse" && item.ownerId !== context.actorId && !friends.includes(item.ownerId)
                          ? " · choose this friend first"
                          : context.mode === "kit" && !item.joined
                          ? " · waiting to join"
                          : context.mode === "reuse" && !item.joined
                            ? " · proposed after they join"
                            : ""}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">
                No confirmed, available kit items. You can choose gear from your
                closets after creating the trip.
              </p>
            )}
          </section>
          {context.mode === "kit" && !eligible.length && (
            <p className="text-sm text-neutral-500">
              Nothing is ready to propose yet. Return after your friends join.
            </p>
          )}
          <button
            className="primary-button"
            disabled={
              pending ||
              completed ||
              (context.mode === "kit"
                ? !selected.length
                : !importKey || !date || !name.trim())
            }
          >
            {pending
              ? "Saving…"
              : completed
                ? "Saved"
                : context.mode === "kit"
                  ? "Propose selected gear"
                  : "Create reviewed trip"}
          </button>
          {context.mode === "demo" && (
            <Link
              href="/try?view=trips&trip=custom"
              className="ml-4 text-sm text-neutral-500"
            >
              Back to your demo trip
            </Link>
          )}
        </fieldset>
      </form>
    </div>
  );
}
