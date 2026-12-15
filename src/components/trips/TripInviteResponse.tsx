"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { respondToTripInvite } from "@/app/actions/trips";
import { refreshInbox } from "@/lib/hooks/use-visible-polling";

export function TripInviteResponse({
  tripId,
  userId,
}: {
  tripId: string;
  userId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const respond = async (status: "ACCEPTED" | "DECLINED") => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await respondToTripInvite(tripId, userId, status);
      if (!result.success) {
        setError(result.error || "Could not respond to this invitation.");
        return;
      }
      refreshInbox();
      if (status === "DECLINED") router.push("/dashboard/trips");
      router.refresh();
    } catch {
      setError("Could not respond to this invitation. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="surface p-5" aria-label="Trip invitation">
      <h2 className="font-heading text-lg font-semibold">You’re invited</h2>
      <p className="mt-2 text-sm text-neutral-500">
        Join the crew to open its packing list and chat.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          disabled={busy}
          onClick={() => void respond("ACCEPTED")}
          className="primary-button"
        >
          Join trip
        </button>
        <button
          disabled={busy}
          onClick={() => void respond("DECLINED")}
          className="secondary-button"
        >
          Decline invitation
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
