"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cancelReservation,
  markSold,
  openListingConversation,
  reserveListing,
  withdrawListing,
} from "@/app/actions/marketplace";
import type {
  PublicListing,
  SaleConfirmation,
} from "@/lib/services/marketplace";
import { ReservationDeadline } from "./ReservationDeadline";
type ListingControlsProps = {
  listing: PublicListing;
  viewerId: string | null;
  saleConfirmation?: SaleConfirmation | null;
  reservation?: {
    conversationId: string | null;
    reservedUntil: Date | null;
  } | null;
};

export function ListingControls(props: ListingControlsProps) {
  // Refreshing the server page must also replace stale local reservation controls.
  const snapshot = JSON.stringify([
    props.listing.id,
    props.listing.seller.id,
    props.viewerId,
    props.listing.status,
    props.listing.reservedUntil,
    props.reservation?.conversationId,
    props.reservation?.reservedUntil,
    props.saleConfirmation,
  ]);
  return <ListingControlsSession key={snapshot} {...props} />;
}

function ListingControlsSession({
  listing,
  viewerId,
  reservation,
  saleConfirmation,
}: ListingControlsProps) {
  const router = useRouter();
  const busy = useRef(false);
  const pickupRevision = useRef(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [privateDenial, setPrivateDenial] = useState<"UNAUTHENTICATED" | "FORBIDDEN" | null>(null);
  const [reservationStale, setReservationStale] = useState(false);
  const [saleSnapshotStale, setSaleSnapshotStale] = useState(false);
  const [confirmation, setConfirmation] = useState<"sold" | "withdraw" | null>(
    null,
  );
  const [ownsReservation, setOwnsReservation] = useState(!!reservation);
  const [currentStatus, setCurrentStatus] = useState(listing.status);
  const [reservedUntil, setReservedUntil] = useState(
    reservation?.reservedUntil || listing.reservedUntil,
  );
  useEffect(() => {
    if (currentStatus !== "RESERVED" || !reservedUntil) return;
    const expiresIn = new Date(reservedUntil).getTime() - Date.now();
    const timer = window.setTimeout(
      () => {
        pickupRevision.current++;
        setCurrentStatus("ACTIVE");
        setOwnsReservation(false);
        setReservedUntil(null);
        setConfirmation(null);
        router.refresh();
      },
      Math.max(0, Math.min(expiresIn, 2_147_483_647)),
    );
    return () => window.clearTimeout(timer);
  }, [currentStatus, reservedUntil, router]);
  const isSeller = viewerId === listing.seller.id;
  const clearPrivateContext = (result: { success: boolean; code?: string; error?: string }) => {
    if (result.code !== "UNAUTHENTICATED" && result.code !== "FORBIDDEN") return false;
    pickupRevision.current++;
    setPrivateDenial(result.code);
    setConfirmation(null);
    setOwnsReservation(false);
    setReservedUntil(null);
    setError(result.error || "Pickup controls are unavailable.");
    router.refresh();
    return true;
  };
  async function run(
    action: "reserve" | "cancel" | "sold" | "withdraw" | "chat",
  ) {
    if (privateDenial || busy.current || !viewerId) return;
    const revision = pickupRevision.current;
    const current = () =>
      active.current &&
      (action === "withdraw" || revision === pickupRevision.current);
    busy.current = true;
    setPending(true);
    setError("");
    try {
      if (action === "reserve") {
        const result = await reserveListing(listing.id, viewerId);
        if (!active.current) return;
        if (!result.success && clearPrivateContext(result)) return;
        if (!current()) return;
        if (!result.success || !result.data) {
          if (clearPrivateContext(result)) return;
          setError(
            ("error" in result && result.error) ||
              "Could not reserve this item.",
          );
          return;
        }
        setOwnsReservation(true);
        setCurrentStatus(result.data.listing.status);
        setReservedUntil(result.data.listing.reservedUntil);
      } else if (action === "chat") {
        const result = await openListingConversation(listing.id, viewerId);
        if (!active.current) return;
        if (!result.success && clearPrivateContext(result)) return;
        if (!current()) return;
        if (
          !result.success ||
          !("conversationId" in result) ||
          !result.conversationId
        ) {
          if (clearPrivateContext(result)) return;
          setError(
            ("error" in result && result.error) ||
              "Could not open the conversation.",
          );
          return;
        }
        router.push(
          `/dashboard/messages?id=${encodeURIComponent(result.conversationId)}`,
        );
      } else {
        const result =
          action === "sold"
            ? await markSold(listing.id, saleConfirmation, viewerId)
            : await { cancel: cancelReservation, withdraw: withdrawListing }[
                action
              ](listing.id, viewerId);
        if (!active.current) return;
        if (!result.success && clearPrivateContext(result)) return;
        if (!current()) return;
        if (!result.success) {
          if (clearPrivateContext(result)) return;
          if (action === "cancel" && "code" in result && result.code === "CONFLICT") {
            setReservationStale(true);
            setOwnsReservation(false);
            setReservedUntil(null);
            router.refresh();
          }
          if (action === "sold" && "code" in result && result.code === "CONFLICT") {
            setSaleSnapshotStale(true);
            setConfirmation(null);
            router.refresh();
          }
          setError(
            ("error" in result && result.error) ||
              "Could not update this listing.",
          );
          return;
        }
        setCurrentStatus(
          action === "cancel"
            ? "ACTIVE"
            : action === "sold"
              ? "SOLD"
              : "WITHDRAWN",
        );
        setOwnsReservation(false);
        setReservedUntil(null);
        setConfirmation(null);
      }
      if (action === "withdraw") router.push("/dashboard/marketplace");
      router.refresh();
    } catch {
      if (current()) setError("Connection interrupted. Please try again.");
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }
  const available = !reservationStale && currentStatus === "ACTIVE";
  const reserved = !reservationStale && currentStatus === "RESERVED";
  const statusTitle = {
    ACTIVE: isSeller ? "Your listing is live" : "Available for pickup",
    RESERVED: isSeller || ownsReservation ? "Arrange pickup" : "Reserved",
    SOLD: "Sale complete",
    WITHDRAWN: "Listing withdrawn",
  }[currentStatus];
  if (privateDenial) return <div className="space-y-3">
    <p role="alert" className="text-sm text-red-700">{error}</p>
    {privateDenial === "UNAUTHENTICATED"
      ? <Link href={`/login?next=${encodeURIComponent(`/marketplace/${listing.id}`)}`} className="primary-button">Sign in to continue</Link>
      : <button type="button" onClick={() => router.refresh()} className="secondary-button">Refresh pickup status</button>}
  </div>;
  return (
    <div className="space-y-3">
      <section
        aria-label="Pickup status"
        className="space-y-2 rounded-lg bg-neutral-50 p-4 dark:bg-neutral-900"
      >
        <h2 className="text-sm font-semibold">{reservationStale ? "Pickup status changed" : statusTitle}</h2>
        {reservationStale && <>
          <p role="status" className="text-sm text-neutral-500">Refresh pickup status to check availability.</p>
          <button type="button" disabled={pending} onClick={() => router.refresh()} className="secondary-button">Refresh pickup status</button>
        </>}
        {available && (
          <p className="text-sm text-neutral-500">
            {isSeller
              ? "We’ll notify you when someone reserves it."
              : `Local pickup in ${listing.pickupArea}.`}
          </p>
        )}
        {reserved && (isSeller || ownsReservation) && (
          <p className="text-sm text-neutral-500">
            {isSeller
              ? "Confirm a time and place in chat. Mark sold after the handoff."
              : "Confirm a time and place with the seller. Payment is arranged directly."}
          </p>
        )}
        {reserved && reservedUntil && (
          <ReservationDeadline until={reservedUntil} refreshOnExpire={false} />
        )}
        {isSeller && reserved && (!saleConfirmation || saleSnapshotStale) && (
          <>
            <p role="status" className="text-sm text-neutral-500">
              Refresh pickup status before marking this item sold.
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() => router.refresh()}
              className="secondary-button"
            >
              Refresh pickup status
            </button>
          </>
        )}
      </section>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {!viewerId && available && (
        <>
          <Link
            href={`/login?next=${encodeURIComponent(`/marketplace/${listing.id}`)}`}
            className="primary-button w-full"
          >
            Sign in to reserve
          </Link>
        </>
      )}
      {viewerId && !isSeller && available && (
        <>
          <button
            disabled={pending}
            onClick={() => run("reserve")}
            className="primary-button w-full"
          >
            {pending ? "Reserving…" : "Reserve for 24 hours"}
          </button>
          <p className="text-sm text-neutral-500">
            No payment now. Arrange pickup in chat.
          </p>
        </>
      )}
      {!isSeller && reserved && ownsReservation && (
        <>
          <p className="text-sm text-emerald-700">Reserved for you.</p>
          <button
            disabled={pending}
            onClick={() => run("chat")}
            className="primary-button w-full"
          >
            Message seller
          </button>
          <button
            disabled={pending}
            onClick={() => run("cancel")}
            className="min-h-10 text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Cancel reservation
          </button>
        </>
      )}
      {!isSeller && reserved && !ownsReservation && (
        <p className="text-sm text-neutral-500">
          Someone has reserved this item.
        </p>
      )}
      {isSeller && (available || reserved) && !confirmation && (
        <>
          {reserved && (
            <>
              <button
                disabled={pending}
                onClick={() => run("chat")}
                className="primary-button w-full"
              >
                Message buyer
              </button>
              <button
                disabled={pending || !saleConfirmation || saleSnapshotStale}
                onClick={() => setConfirmation("sold")}
                className="min-h-10 text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
              >
                Mark as sold
              </button>
            </>
          )}
          <button
            disabled={pending}
            onClick={() => setConfirmation("withdraw")}
            className="min-h-10 text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Withdraw listing
          </button>
        </>
      )}
      {confirmation && (
        <div
          role="group"
          aria-label="Confirm listing change"
          className="border-t border-neutral-200 pt-4 dark:border-neutral-800"
        >
          <p className="text-sm">
            {confirmation === "sold"
              ? "Handoff complete? Marking sold is permanent."
              : "Withdraw this listing and cancel its reservation?"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={pending}
              onClick={() => run(confirmation)}
              className="primary-button"
            >
              {pending
                ? "Saving…"
                : confirmation === "sold"
                  ? "Confirm sold"
                  : "Confirm withdrawal"}
            </button>
            <button
              disabled={pending}
              onClick={() => setConfirmation(null)}
              className="secondary-button"
            >
              Keep listing
            </button>
          </div>
        </div>
      )}
      {(currentStatus === "SOLD" || currentStatus === "WITHDRAWN") && (
        <p className="text-sm text-neutral-500">
          This item is {currentStatus.toLowerCase()} and cannot be reserved.
        </p>
      )}
      <details className="pt-2 text-xs text-neutral-500">
        <summary className="cursor-pointer py-2">Pickup tips</summary>
        <p className="max-w-sm py-2 leading-5">
          Meet in public, inspect the item, and share an exact pickup location
          only in private chat.
        </p>
      </details>
    </div>
  );
}
