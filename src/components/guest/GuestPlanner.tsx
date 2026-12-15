"use client";

import { publicAsset } from "@/lib/public-assets";
import { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Download, Plus, Trash2 } from "lucide-react";
import { useGuestPlan } from "@/lib/hooks/use-guest-plan";
import {
  createGuestPlan,
  parseGuestPlan,
  packingCsv,
  GuestPlanSchema,
  type GuestTrip,
} from "@/lib/guest-plan";

export function GuestPlanner() {
  const { plan, setPlan, saved, storageError, recovery, clearRecovery } =
    useGuestPlan();
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"shared" | "personal">("shared");
  const [hidePacked, setHidePacked] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [clearTrip, setClearTrip] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [fields, setFields] = useState({
    name: "",
    carrier: "",
    quantity: "1",
    weight: "",
  });
  const [backup, setBackup] = useState("");
  const restoreRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const trip = plan?.trips.find((item) => item.id === plan.activeTripId);

  const changeTrip = (change: (trip: GuestTrip) => GuestTrip) => {
    setPlan((previous) =>
      previous
        ? {
            ...previous,
            trips: previous.trips.map((trip) =>
              trip.id === previous.activeTripId ? change(trip) : trip,
            ),
          }
        : previous,
    );
  };
  const resetForm = () => {
    setEditing(null);
    setFields({ name: "", carrier: "", quantity: "1", weight: "" });
    setError("");
  };
  const add = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan || !trip) return;
    const entry = {
      id: editing || crypto.randomUUID(),
      name: fields.name.trim(),
      carrier: fields.carrier.trim(),
      shared: mode === "shared",
      packed:
        trip.entries.find((entry) => entry.id === editing)?.packed || false,
      quantity: Number(fields.quantity),
      weightGrams: fields.weight.trim() ? Number(fields.weight) : null,
    };
    const next = {
      ...plan,
      trips: plan.trips.map((item) =>
        item.id === trip.id
          ? {
              ...item,
              entries: editing
                ? item.entries.map((item) =>
                    item.id === editing ? entry : item,
                  )
                : [...item.entries, entry],
            }
          : item,
      ),
    };
    const result = GuestPlanSchema.safeParse(next);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    setPlan(result.data);
    resetForm();
    nameRef.current?.focus();
  };
  const download = (content: string, filename: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const restore = () => {
    try {
      const restored = parseGuestPlan(backup);
      setPlan(restored);
      resetForm();
      setBackup("");
      setClearTrip(false);
    } catch {
      setError(
        "This is not a valid GearPack backup. Your current plan has been kept.",
      );
    }
  };
  if (!plan || !trip)
    return (
      <main className="p-6">
        <p role="status">Opening your packing plan…</p>
      </main>
    );
  const entries = trip.entries.filter(
    (entry) =>
      entry.shared === (mode === "shared") && (!hidePacked || !entry.packed),
  );
  const packed = trip.entries.filter((entry) => entry.packed).length;
  return (
    <div className="min-h-dvh bg-neutral-50 dark:bg-neutral-950">
      <header className="border-b border-neutral-200 bg-white px-4 py-4 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 font-heading text-xl font-semibold"
          >
            <Image src="/logo-light.svg" alt="" width={28} height={28} />
            GearPack
          </Link>
          <div className="flex items-center gap-4">
            <span className="text-xs text-neutral-500" role="status">
              {saved ? "Saved in this browser" : "Browser plan"}
            </span>
            <Link
              href="/login"
              className="text-sm font-medium text-emerald-700 dark:text-emerald-400"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 p-4 pb-12 sm:p-6">
        {recovery && (
          <div role="alert" className="surface p-4">
            <p className="text-sm">
              Your saved plan could not be read. Its original data has been
              kept. Download it before starting a new plan.
            </p>
            <button
              onClick={() =>
                download(recovery, "gearpack-recovery.json", "application/json")
              }
              className="secondary-button mt-3"
            >
              Download original data
            </button>
            <button onClick={clearRecovery} className="secondary-button ml-2">
              Start a new browser plan
            </button>
          </div>
        )}
        {storageError && (
          <p
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
          >
            {storageError}
          </p>
        )}
        <div className="relative overflow-hidden rounded-2xl bg-neutral-900 p-6 text-white sm:p-8">
          <Image
            src={publicAsset("/header1.jpg")}
            alt=""
            fill
            sizes="100vw"
            className="object-cover opacity-40"
          />
          <div className="relative">
            <p className="text-sm text-white/80">
              Your packing plan · no account needed
            </p>
            <h1 className="mt-2 break-words font-heading text-3xl font-semibold">
              {trip.name}
            </h1>
            <p className="mt-2 text-sm text-white/90">
              {[trip.location, trip.startDate].filter(Boolean).join(" · ") ||
                "Add gear now. Trip details can come later."}
            </p>
          </div>
        </div>
        <details className="surface p-4">
          <summary className="cursor-pointer font-medium">
            Trip details and saved plans
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm">
              Trip name
              <input
                aria-label="Trip name"
                className="field mt-2"
                value={trip.name}
                maxLength={120}
                onChange={(event) =>
                  changeTrip((trip) => ({ ...trip, name: event.target.value }))
                }
                onBlur={() =>
                  changeTrip((trip) => ({
                    ...trip,
                    name: trip.name.trim() || "My next trip",
                  }))
                }
              />
            </label>
            <label className="text-sm">
              Location (optional)
              <input
                className="field mt-2"
                value={trip.location}
                maxLength={200}
                onChange={(event) =>
                  changeTrip((trip) => ({
                    ...trip,
                    location: event.target.value,
                  }))
                }
              />
            </label>
            <label className="text-sm">
              Start date (optional)
              <input
                type="date"
                className="field mt-2"
                value={trip.startDate}
                onChange={(event) =>
                  changeTrip((trip) => ({
                    ...trip,
                    startDate: event.target.value,
                  }))
                }
              />
            </label>
            <label className="text-sm">
              Open saved plan
              <select
                className="field mt-2"
                value={plan.activeTripId}
                onChange={(event) => {
                  setPlan({ ...plan, activeTripId: event.target.value });
                  resetForm();
                  setRemoving(null);
                  setClearTrip(false);
                }}
              >
                {plan.trips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    {trip.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={plan.trips.length >= 50}
              onClick={() => {
                const next = createGuestPlan().trips[0];
                setPlan({
                  ...plan,
                  activeTripId: next.id,
                  trips: [...plan.trips, next],
                });
                resetForm();
              }}
              className="secondary-button"
            >
              <Plus size={16} />
              New trip
            </button>
            <button
              onClick={() => setClearTrip(true)}
              className="secondary-button text-red-700"
            >
              <Trash2 size={16} />
              Delete this browser plan
            </button>
            {clearTrip && (
              <div className="rounded-lg border border-red-200 p-3 sm:col-span-2">
                <p className="text-sm">
                  Delete “{trip.name}” and its packing list? Download a backup
                  first if you need it.
                </p>
                <div className="mt-3 flex gap-3">
                  <button
                    onClick={() => {
                      const remaining = plan.trips.filter(
                        (item) => item.id !== trip.id,
                      );
                      setPlan(
                        remaining.length
                          ? {
                              ...plan,
                              trips: remaining,
                              activeTripId: remaining[0].id,
                            }
                          : createGuestPlan(),
                      );
                      setClearTrip(false);
                      resetForm();
                    }}
                    className="primary-button"
                  >
                    Delete plan
                  </button>
                  <button
                    onClick={() => setClearTrip(false)}
                    className="secondary-button"
                  >
                    Keep plan
                  </button>
                </div>
              </div>
            )}
          </div>
        </details>
        <section className="surface p-4 sm:p-6" aria-label="Packing list">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-heading text-xl font-semibold">Packing list</h2>
            <span className="text-sm text-neutral-500">
              {packed} of {trip.entries.length} packed
            </span>
          </div>
          <div className="my-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2" role="group" aria-label="Gear view">
              {(["shared", "personal"] as const).map((view) => (
                <button
                  key={view}
                  aria-pressed={mode === view}
                  onClick={() => {
                    setMode(view);
                    resetForm();
                  }}
                  className={
                    mode === view ? "primary-button" : "secondary-button"
                  }
                >
                  {view === "shared" ? "Shared gear" : "My gear"}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hidePacked}
                onChange={(event) => setHidePacked(event.target.checked)}
              />
              Hide packed
            </label>
          </div>
          <form
            onSubmit={add}
            className="space-y-3 rounded-xl bg-neutral-50 p-4 dark:bg-neutral-950"
          >
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <label className="min-w-0 flex-1 text-sm">
                Item name
                <input
                  ref={nameRef}
                  required
                  maxLength={100}
                  value={fields.name}
                  onChange={(event) =>
                    setFields({ ...fields, name: event.target.value })
                  }
                  placeholder={
                    mode === "shared" ? "e.g. Group tent" : "e.g. Sleeping bag"
                  }
                  className="field mt-2"
                />
              </label>
              <label className="min-w-0 flex-1 text-sm">
                Who brings it? (optional)
                <input
                  maxLength={100}
                  value={fields.carrier}
                  onChange={(event) =>
                    setFields({ ...fields, carrier: event.target.value })
                  }
                  placeholder="Name"
                  className="field mt-2"
                />
              </label>
              <button type="submit" className="primary-button">
                {editing ? "Save item" : "Add item"}
              </button>
            </div>
            <details>
              <summary className="cursor-pointer text-sm text-neutral-600 dark:text-neutral-400">
                Quantity and weight (optional)
              </summary>
              <div className="mt-3 flex flex-wrap gap-3">
                <label className="text-sm">
                  Quantity
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    required
                    value={fields.quantity}
                    onChange={(event) =>
                      setFields({ ...fields, quantity: event.target.value })
                    }
                    className="field mt-2"
                  />
                </label>
                <label className="text-sm">
                  Weight per item (grams)
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    value={fields.weight}
                    onChange={(event) =>
                      setFields({ ...fields, weight: event.target.value })
                    }
                    className="field mt-2"
                  />
                </label>
              </div>
            </details>
            {editing && (
              <button
                type="button"
                onClick={resetForm}
                className="text-sm text-emerald-700"
              >
                Cancel edit
              </button>
            )}
          </form>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}
          <ul className="mt-4 divide-y divide-neutral-200 dark:divide-neutral-800">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center gap-3 py-4"
              >
                <label className="flex min-w-0 flex-1 items-center gap-3">
                  <input
                    aria-label={`Packed ${entry.name}`}
                    type="checkbox"
                    checked={entry.packed}
                    onChange={(event) =>
                      changeTrip((trip) => ({
                        ...trip,
                        entries: trip.entries.map((item) =>
                          item.id === entry.id
                            ? { ...item, packed: event.target.checked }
                            : item,
                        ),
                      }))
                    }
                    className="h-5 w-5 accent-emerald-700"
                  />
                  <span className="min-w-0">
                    <span
                      className={`block break-words font-medium ${entry.packed ? "text-neutral-500 line-through" : ""}`}
                    >
                      {entry.quantity > 1 ? `${entry.quantity} × ` : ""}
                      {entry.name}
                    </span>
                    <span className="block break-words text-sm text-neutral-500">
                      {entry.carrier || "Carrier to be decided"}
                      {entry.weightGrams !== null
                        ? ` · ${entry.weightGrams * entry.quantity} g total`
                        : ""}
                    </span>
                  </span>
                </label>
                <button
                  aria-label={`Edit ${entry.name}`}
                  className="secondary-button text-sm"
                  onClick={() => {
                    setEditing(entry.id);
                    setFields({
                      name: entry.name,
                      carrier: entry.carrier,
                      quantity: String(entry.quantity),
                      weight:
                        entry.weightGrams === null
                          ? ""
                          : String(entry.weightGrams),
                    });
                    nameRef.current?.focus();
                  }}
                >
                  Edit
                </button>
                <button
                  aria-label={`Remove ${entry.name}`}
                  className="rounded-lg p-3 text-neutral-500 hover:text-red-700"
                  onClick={() => setRemoving(entry.id)}
                >
                  <Trash2 size={16} />
                </button>
                {removing === entry.id && (
                  <div className="flex w-full flex-wrap items-center gap-3 rounded-lg bg-neutral-100 p-3 dark:bg-neutral-800">
                    <span className="text-sm">Remove {entry.name}?</span>
                    <button
                      className="text-sm font-medium text-red-700"
                      onClick={() => {
                        changeTrip((trip) => ({
                          ...trip,
                          entries: trip.entries.filter(
                            (item) => item.id !== entry.id,
                          ),
                        }));
                        setRemoving(null);
                        if (editing === entry.id) resetForm();
                      }}
                    >
                      Remove item
                    </button>
                    <button
                      onClick={() => setRemoving(null)}
                      className="text-sm"
                    >
                      Keep item
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!entries.length && (
            <p className="mt-4 text-sm text-neutral-500">
              {hidePacked
                ? "No unpacked items in this view."
                : "Add your first item above. You can decide who brings it later."}
            </p>
          )}
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() =>
              download(
                packingCsv(trip),
                "gearpack-packing.csv",
                "text/csv;charset=utf-8",
              )
            }
            className="secondary-button"
          >
            <Download size={16} />
            Download packing list
          </button>
          <button
            onClick={() => setShowInvite(!showInvite)}
            className="text-sm font-medium text-emerald-700 dark:text-emerald-400"
          >
            Invite your crew
          </button>
        </div>
        {showInvite && (
          <div className="surface p-4">
            <p className="text-sm">
              Sign in to organize an online crew trip and message people. This
              browser plan stays on this device; it is not uploaded when you
              sign in. You can download the list and share it now.
            </p>
            <Link href="/login?view=signup" className="primary-button mt-3">
              Create account for collaboration
            </Link>
          </div>
        )}
        <details className="surface p-4">
          <summary className="cursor-pointer text-sm font-medium">
            Backup and restore
          </summary>
          <p className="mt-3 text-sm text-neutral-500">
            Browser plans stay on this device. Download a backup to move them to
            another browser or keep a copy before clearing browser data.
          </p>
          <button
            onClick={() =>
              download(
                JSON.stringify(plan, null, 2),
                "gearpack-plans.json",
                "application/json",
              )
            }
            className="secondary-button mt-3"
          >
            Download backup
          </button>
          <label className="mt-4 block text-sm">
            Restore a GearPack backup
            <input
              ref={restoreRef}
              type="file"
              accept="application/json,.json"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                if (file.size > 2000000) {
                  setError("This backup is too large.");
                  return;
                }
                try {
                  setBackup(await file.text());
                } catch {
                  setError("Could not read this backup.");
                }
                event.target.value = "";
              }}
              className="mt-2 block max-w-full"
            />
          </label>
          {backup && (
            <div className="mt-3">
              <p className="text-sm">
                Restoring replaces the plans currently in this browser. Download
                your current backup first.
              </p>
              <button className="primary-button mt-2" onClick={restore}>
                Replace with backup
              </button>
              <button
                className="secondary-button ml-2"
                onClick={() => setBackup("")}
              >
                Cancel restore
              </button>
            </div>
          )}
        </details>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-neutral-500"
        >
          <ArrowLeft size={14} />
          GearPack home
        </Link>
      </main>
    </div>
  );
}
