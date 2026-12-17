"use client";

import { useTransition, useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { deleteTrip } from "@/app/actions/trips";
import { TripChatButton } from "./TripChatButton";
import { Modal } from "@/components/ui/Modal";
import { InviteFriendModal } from "./InviteFriendModal";

interface TripActionsProps {
  tripId: string;
  currentUserId: string;
  organizerId: string;
}

export function TripActions(props: TripActionsProps) {
  return <TripActionsSession key={JSON.stringify([props.tripId, props.currentUserId, props.organizerId])} {...props} />;
}

function TripActionsSession({
  tripId,
  currentUserId,
  organizerId,
}: TripActionsProps) {
  const router = useRouter();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [isPending, startTransition] = useTransition();
  const isOrganizer = currentUserId === organizerId;

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleting = useRef(false);

  const confirmDelete = () => {
    if (deleting.current) return;
    deleting.current = true;
    setDeleteError("");

    startTransition(async () => {
      try {
        const res = await deleteTrip(tripId, currentUserId);
        if (!mounted.current) return;
        if (res.success) {
          setShowDeleteModal(false);
          router.push("/dashboard/trips");
          router.refresh();
        } else {
          setDeleteError(res.error || "Failed to delete trip");
        }
      } catch {
        if (mounted.current) setDeleteError("Could not delete this trip. Please try again.");
      } finally { deleting.current = false; }
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => setShowInviteModal(true)}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <line x1="19" x2="19" y1="8" y2="14" />
          <line x1="22" x2="16" y1="11" y2="11" />
        </svg>
        Invite Friends
      </button>

      <TripChatButton tripId={tripId} currentUserId={currentUserId} />

      {isOrganizer && (
        <>
          <details className="pt-2">
            <summary className="cursor-pointer text-sm text-neutral-500">
              Trip options
            </summary>
            <button
              onClick={() => { setDeleteError(""); setShowDeleteModal(true); }}
              disabled={isPending}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50/50 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/30 dark:bg-red-900/10 dark:text-red-400 dark:hover:bg-red-900/20"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              </svg>
              {isPending ? "Deleting..." : "Delete Trip"}
            </button>
          </details>

          <Modal
            isOpen={showDeleteModal}
            onClose={() => { if (!deleting.current) setShowDeleteModal(false); }}
            title="Delete Trip"
          >
            <div className="space-y-4">
              <p className="text-neutral-600 dark:text-neutral-400">
                Are you sure you want to delete this trip? This action cannot be
                undone and all data associated with this trip will be lost.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  disabled={isPending}
                  onClick={() => setShowDeleteModal(false)}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDelete}
                  disabled={isPending}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                >
                  Delete Trip
                </button>
              </div>
              {deleteError && <p role="alert" className="text-sm text-red-700">{deleteError}</p>}
            </div>
          </Modal>
        </>
      )}

      <InviteFriendModal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        tripId={tripId}
        currentUserId={currentUserId}
      />
    </div>
  );
}
