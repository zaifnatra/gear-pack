"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cancelReservation,
  markSold,
  openListingConversation,
  reserveListing,
  withdrawListing,
} from "@/app/actions/marketplace";
import type { PublicListing } from "@/lib/services/marketplace";
export function ListingControls({
  listing,
  viewerId,
  reservation,
}: {
  listing: PublicListing;
  viewerId: string | null;
  reservation?: {
    conversationId: string | null;
    reservedUntil: Date | null;
  } | null;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<"sold" | "withdraw" | null>(
    null,
  );
  const [reservedChat, setReservedChat] = useState(
    reservation?.conversationId || null,
  );
  const [currentStatus, setCurrentStatus] = useState(listing.status);
  const isSeller = viewerId === listing.seller.id;
  async function run(
    action: "reserve" | "cancel" | "sold" | "withdraw" | "chat",
  ) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      if (action === "reserve") {
        const result = await reserveListing(listing.id);
        if (!result.success || !result.data) {
          setError(
            ("error" in result && result.error) ||
              "Could not reserve this item.",
          );
          return;
        }
        setReservedChat(result.data.conversationId);
        setCurrentStatus(result.data.listing.status);
      } else if (action === "chat") {
        const result = await openListingConversation(listing.id);
        if (
          !result.success ||
          !("conversationId" in result) ||
          !result.conversationId
        ) {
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
        const result = await {
          cancel: cancelReservation,
          sold: markSold,
          withdraw: withdrawListing,
        }[action](listing.id);
        if (!result.success) {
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
        if (action === "cancel") setReservedChat(null);
        setConfirmation(null);
      }
      if (action === "withdraw") router.push("/dashboard/marketplace");
      router.refresh();
    } catch {
      setError("Connection interrupted. Please try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const available = currentStatus === "ACTIVE";
  const reserved = currentStatus === "RESERVED";
  return (
    <div className="space-y-4">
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
          <p className="text-sm text-neutral-500">
            An account keeps your reservation and conversation safe.
          </p>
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
            No payment now. Reserve this item, then arrange pickup in a private
            chat.
          </p>
        </>
      )}
      {!isSeller && reserved && reservedChat && (
        <>
          <p className="text-sm text-emerald-700">
            Reserved for you. Arrange pickup before the reservation expires.
          </p>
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
            className="secondary-button w-full"
          >
            Cancel reservation
          </button>
        </>
      )}
      {!isSeller && reserved && !reservedChat && (
        <p className="text-sm text-neutral-500">
          Someone has reserved this item. Check back if it becomes available.
        </p>
      )}
      {isSeller && (available || reserved) && (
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
                disabled={pending}
                onClick={() => setConfirmation("sold")}
                className="secondary-button w-full"
              >
                Mark as sold
              </button>
            </>
          )}
          <button
            disabled={pending}
            onClick={() => setConfirmation("withdraw")}
            className="secondary-button w-full"
          >
            Withdraw listing
          </button>
          <p className="text-xs text-neutral-500">
            Your closet item stays in your inventory. Sold gear cannot be listed
            again.
          </p>
        </>
      )}
      {confirmation && (
        <div
          role="group"
          aria-label="Confirm listing change"
          className="rounded-lg border border-neutral-200 p-4"
        >
          <p className="text-sm">
            {confirmation === "sold"
              ? "Have you completed the handoff? This permanently marks the listing sold."
              : "Remove this listing from browsing and release any reservation?"}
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
      <p className="text-xs leading-5 text-neutral-500">
        Meet in a public place and inspect the item. Share an exact pickup
        location only in your private conversation.
      </p>
    </div>
  );
}
