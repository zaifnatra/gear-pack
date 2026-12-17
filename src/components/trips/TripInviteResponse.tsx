"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { respondToTripInvite } from "@/app/actions/trips";
import { refreshInbox } from "@/lib/hooks/use-visible-polling";

export function TripInviteResponse(
  props: Parameters<typeof TripInviteSession>[0],
) {
  return (
    <TripInviteSession key={`${props.userId}:${props.tripId}`} {...props} />
  );
}

function TripInviteSession({
  tripId,
  userId,
}: {
  tripId: string;
  userId: string;
}) {
  const operation = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<"ACCEPTED" | "DECLINED" | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [error, setError] = useState("");
  const router = useRouter();
  const respond = async (status: "ACCEPTED" | "DECLINED") => {
    if (operation.current || answer) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await respondToTripInvite(tripId, userId, status);
      if (!mounted.current) return;
      if (!result.success) {
        setError(result.error || "Could not respond to this invitation.");
        return;
      }
      setAnswer(status);
      refreshInbox();
      if (status === "DECLINED") router.push("/dashboard/trips");
      router.refresh();
    } catch {
      if (mounted.current)
        setError("Could not respond to this invitation. Try again.");
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <section className="surface p-5" aria-label="Trip invitation">
      <h2 className="font-heading text-lg font-semibold">You’re invited</h2>
      <p className="mt-2 text-sm text-neutral-500">
        Join the crew to open its packing list and chat.
      </p>
      {answer ? (
        <p role="status" className="mt-4 text-sm text-neutral-500">
          {answer === "ACCEPTED" ? "You’re in." : "Invitation declined."}
        </p>
      ) : (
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
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
