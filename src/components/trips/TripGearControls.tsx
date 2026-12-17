"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { updateTripGear, setGearCommitment } from "@/app/actions/tripGear";
import type { CrewMember } from "@/lib/crew-check";

type Commitment = "PENDING" | "ACCEPTED" | "DECLINED";
export type GearCommitment = {
  ownerApproval?: Commitment;
  carrierAcceptance?: Commitment;
  handedOverAt?: Date | string | null;
  returnRequestedAt?: Date | string | null;
  returnedAt?: Date | string | null;
};
type AssignmentItem = GearCommitment & {
  id: string;
  quantity: number;
  carriedById: string | null;
  gear: { name: string; userId: string };
};

export function packingBlocker(item: AssignmentItem) {
  if (item.returnedAt) return "This gear has been returned.";
  if (item.returnRequestedAt) return "This gear is ready to return.";
  if (!item.carriedById) return "Choose a carrier first.";
  if (
    item.ownerApproval !== "ACCEPTED" ||
    item.carrierAcceptance !== "ACCEPTED"
  )
    return "The owner and carrier need to confirm first.";
  if (item.carriedById !== item.gear.userId && !item.handedOverAt)
    return "The owner needs to confirm pickup first.";
  return null;
}

export function TripGearControls(props: Parameters<typeof TripGearSession>[0]) {
  const sessionKey = JSON.stringify([
    props.currentUserId,
    props.organizerId,
    props.item.id,
    props.item.quantity,
    props.item.carriedById,
    props.item.gear.userId,
    props.item.ownerApproval,
    props.item.carrierAcceptance,
    props.item.handedOverAt,
    props.item.returnRequestedAt,
    props.item.returnedAt,
    props.members.map((member) => member.id).sort(),
  ]);
  return <TripGearSession key={sessionKey} {...props} />;
}

function TripGearSession({
  item,
  currentUserId,
  organizerId,
  members,
  onAccessDenied,
}: {
  item: AssignmentItem;
  currentUserId: string;
  organizerId?: string;
  members: CrewMember[];
  onAccessDenied?: (message: string) => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [carrier, setCarrier] = useState(item.carriedById || "");
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const isOwner = item.gear.userId === currentUserId;
  const isCarrier = item.carriedById === currentUserId;
  const ownCarry = item.carriedById === item.gear.userId;
  const accepted =
    item.ownerApproval === "ACCEPTED" && item.carrierAcceptance === "ACCEPTED";
  const returned = !!item.returnedAt;
  const inHandoff = !!item.handedOverAt && !returned;
  const canEdit =
    (isOwner || isCarrier || currentUserId === organizerId) &&
    !inHandoff &&
    !returned;
  const ownerName =
    members.find((member) => member.id === item.gear.userId)?.name || "Owner";
  const carrierName =
    members.find((member) => member.id === item.carriedById)?.name ||
    "the carrier";
  const status = returned
    ? "Returned"
    : item.returnRequestedAt
      ? "Ready to return"
      : item.ownerApproval === "DECLINED"
        ? "Owner declined"
        : item.ownerApproval !== "ACCEPTED"
          ? "Awaiting owner confirmation"
          : !item.carriedById
            ? "No carrier assigned"
            : item.carrierAcceptance === "DECLINED"
              ? "Carrier declined"
              : item.carrierAcceptance !== "ACCEPTED"
                ? "Awaiting carrier confirmation"
                : !ownCarry && !item.handedOverAt
                  ? "Awaiting pickup"
                  : ownCarry
                    ? "Assignment confirmed"
                    : `With ${carrierName}`;

  async function run(
    operation: () => Promise<{ success: boolean; error?: string; code?: string }>,
    close = false,
  ) {
    if (denied || busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const result = await operation();
      if (!mounted.current) return;
      if (!result.success) {
        setError(result.error || "Could not update this assignment.");
        if (["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || "")) {
          setDenied(true);
          setEditing(false);
          setQuantity("");
          setCarrier("");
          if (onAccessDenied) onAccessDenied(result.error || "This gear is unavailable.");
          else router.refresh();
        }
        return;
      }
      if (close) setEditing(false);
      router.refresh();
    } catch {
      if (mounted.current)
        setError("Could not update this assignment. Please try again.");
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  const decide = (action: Parameters<typeof setGearCommitment>[1]) =>
    run(() => setGearCommitment(item.id, action));

  if (denied) return <p role="alert">{error}</p>;

  return (
    <div className="mt-2">
      <p id={`gear-${item.id}-status`} className="text-xs text-neutral-500">
        {ownerName}’s gear · {status}
      </p>
      {error && !editing && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {!returned &&
          !inHandoff &&
          isOwner &&
          (item.ownerApproval !== "ACCEPTED" || (ownCarry && !accepted)) && (
            <>
              <button
                disabled={pending}
                onClick={() => decide("OWNER_ACCEPT")}
                className="min-h-9 font-medium text-emerald-800 dark:text-emerald-400"
                aria-label={`Confirm owner approval for ${item.gear.name}`}
              >
                {ownCarry ? "Confirm assignment" : "Approve gear"}
              </button>
              {item.ownerApproval !== "DECLINED" && (
                <button
                  disabled={pending}
                  onClick={() => decide("OWNER_DECLINE")}
                  className="min-h-9 text-neutral-500"
                  aria-label={`Decline owner approval for ${item.gear.name}`}
                >
                  Decline
                </button>
              )}
            </>
          )}
        {!returned &&
          !inHandoff &&
          isCarrier &&
          !ownCarry &&
          item.carrierAcceptance !== "ACCEPTED" && (
            <>
              <button
                disabled={pending}
                onClick={() => decide("CARRIER_ACCEPT")}
                className="min-h-9 font-medium text-emerald-800 dark:text-emerald-400"
                aria-label={`Accept carrying ${item.gear.name}`}
              >
                I’ll carry it
              </button>
              {item.carrierAcceptance !== "DECLINED" && (
                <button
                  disabled={pending}
                  onClick={() => decide("CARRIER_DECLINE")}
                  className="min-h-9 text-neutral-500"
                  aria-label={`Decline carrying ${item.gear.name}`}
                >
                  Decline
                </button>
              )}
            </>
          )}
        {!returned && !inHandoff && isOwner && !ownCarry && accepted && (
          <button
            disabled={pending}
            onClick={() => decide("OWNER_HANDOFF")}
            className="min-h-9 font-medium text-emerald-800 dark:text-emerald-400"
            aria-label={`Confirm pickup of ${item.gear.name}`}
          >
            Confirm pickup
          </button>
        )}
        {inHandoff && isCarrier && !item.returnRequestedAt && (
          <button
            disabled={pending}
            onClick={() => decide("REQUEST_RETURN")}
            className="min-h-9 text-emerald-800 dark:text-emerald-400"
            aria-label={`Request return of ${item.gear.name}`}
          >
            Ready to return
          </button>
        )}
        {inHandoff && isOwner && item.returnRequestedAt && (
          <button
            disabled={pending}
            onClick={() => decide("CONFIRM_RETURN")}
            className="min-h-9 font-medium text-emerald-800 dark:text-emerald-400"
            aria-label={`Confirm return of ${item.gear.name}`}
          >
            Confirm return
          </button>
        )}
        {canEdit && (
          <button
            disabled={pending}
            onClick={() => {
              setQuantity(String(item.quantity));
              setCarrier(item.carriedById || "");
              setError("");
              setEditing(true);
            }}
            className="min-h-9 text-neutral-500"
            aria-label={`Edit assignment for ${item.gear.name}`}
          >
            Edit assignment
          </button>
        )}
      </div>
      <Modal
        isOpen={editing && canEdit}
        onClose={() => {
          if (!busy.current) setEditing(false);
        }}
        title={`Assign ${item.gear.name}`}
      >
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canEdit || busy.current) return;
            const count = Number(quantity);
            if (!Number.isInteger(count) || count < 1 || count > 100) {
              setError("Choose a quantity between 1 and 100.");
              return;
            }
            if (!members.some((member) => member.id === carrier)) {
              setError("Choose someone who has joined this trip.");
              return;
            }
            void run(
              () =>
                updateTripGear(item.id, {
                  quantity: count,
                  carriedById: carrier,
                }),
              true,
            );
          }}
        >
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <fieldset disabled={pending} className="space-y-4">
            <label className="block text-sm font-medium">
              Quantity
              <input
                type="number"
                required
                min={1}
                max={100}
                step={1}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                className="field mt-2"
              />
            </label>
            <label className="block text-sm font-medium">
              Carrier
              <select
                required
                value={carrier}
                onChange={(event) => setCarrier(event.target.value)}
                className="field mt-2"
              >
                <option value="" disabled>
                  Choose a carrier
                </option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs leading-5 text-neutral-500">
              Changes need the owner and carrier to confirm again. Gear stays in
              its owner’s closet.
            </p>
            <button disabled={pending} className="primary-button">
              {pending ? "Saving…" : "Save assignment"}
            </button>
          </fieldset>
        </form>
      </Modal>
    </div>
  );
}
