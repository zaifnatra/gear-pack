"use client";

import type { Friend } from "@/types/entities";
import { useState, useEffect, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { inviteUserToTrip } from "@/app/actions/trips";
import { getFriends } from "@/app/actions/social";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SocialAvatar } from "@/components/social/SocialAvatar";

interface InviteFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
  tripId: string;
  currentUserId: string;
}

export function InviteFriendModal(props: InviteFriendModalProps) {
  return (
    <InviteFriendSession
      key={JSON.stringify([props.tripId, props.currentUserId])}
      {...props}
    />
  );
}

function InviteFriendSession({
  isOpen,
  onClose,
  tripId,
  currentUserId,
}: InviteFriendModalProps) {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviting, setInviting] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [sentInvitations, setSentInvitations] = useState<string[]>([]);
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [deniedInvitations, setDeniedInvitations] = useState<string[]>([]);
  const [accessError, setAccessError] = useState("");
  const [unavailable, setUnavailable] = useState<{ code: string; error: string } | null>(null);
  const router = useRouter();
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [previousOpen, setPreviousOpen] = useState(isOpen);
  if (previousOpen !== isOpen) {
    setPreviousOpen(isOpen);
    if (isOpen) {
      setLoading(true);
      setLoadError("");
    }
  }
  const invitationKey = (friendId: string) => `${tripId}:${friendId}`;

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getFriends(currentUserId)
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setFriends(res.data);
          setLoadError("");
          setUnavailable((previous) => previous?.code === "UNAUTHENTICATED" ? null : previous);
        } else setLoadError(res.error || "Could not load your friends.");
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setLoadError("Could not load your friends. Please try again.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, currentUserId, retry]);

  async function handleInvite(friendId: string) {
    if (busy.current || loading || loadError || unavailable ||
      deniedInvitations.includes(invitationKey(friendId)) ||
      !friends.some((friend) => friend.id === friendId) ||
      sentInvitations.includes(invitationKey(friendId)))
      return;
    busy.current = true;
    setInviting(friendId);
    setInviteErrors((errors) => ({ ...errors, [invitationKey(friendId)]: "" }));
    try {
      const res = await inviteUserToTrip(tripId, friendId, currentUserId);
      if (!mounted.current) return;
      if (res.success) {
        setSentInvitations((ids) => [...ids, invitationKey(friendId)]);
        toast.success("Invitation sent");
        router.refresh();
      } else {
        const message = res.error || "Could not send this invitation.";
        const code = "code" in res ? String(res.code) : "";
        if (["UNAUTHENTICATED", "NOT_FOUND"].includes(code)) {
          setUnavailable({ code, error: message });
          setFriends([]);
          return;
        } else if (["FORBIDDEN", "CONFLICT"].includes(code)) {
          setDeniedInvitations((ids) => [...ids, invitationKey(friendId)]);
          setAccessError(message);
          setLoading(true);
          setLoadError("");
          setRetry((value) => value + 1);
        }
        setInviteErrors((errors) => ({
          ...errors,
          [invitationKey(friendId)]:
            message,
        }));
      }
    } catch {
      if (mounted.current)
        setInviteErrors((errors) => ({
          ...errors,
          [invitationKey(friendId)]:
            "Could not send this invitation. Please try again.",
        }));
    } finally {
      busy.current = false;
      if (mounted.current) setInviting(null);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!busy.current) onClose();
      }}
      title="Invite friends"
    >
      <div className="space-y-4">
        <p className="text-sm leading-6 text-neutral-500">
          Invite friends to plan the trip together. They can accept from their
          trips or notifications.
        </p>
        {(unavailable || (accessError && (loading || loadError || !friends.some((friend) => inviteErrors[invitationKey(friend.id)] === accessError)))) &&
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{unavailable?.error || accessError}</p>}
        {unavailable && (
          <Link
            href={unavailable.code === "UNAUTHENTICATED"
              ? `/login?next=${encodeURIComponent(`/dashboard/trips/${encodeURIComponent(tripId)}`)}`
              : "/dashboard/trips"}
            className="secondary-button inline-block"
          >
            {unavailable.code === "UNAUTHENTICATED" ? "Sign in" : "Back to trips"}
          </Link>
        )}
        {unavailable ? null : loading ? (
          <div role="status" className="text-center text-sm text-neutral-500">
            Loading friends…
          </div>
        ) : loadError ? (
          <div>
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {loadError}
            </p>
            <button
              type="button"
              className="secondary-button mt-3"
              onClick={() => {
                setLoading(true);
                setRetry((value) => value + 1);
              }}
            >
              Retry loading friends
            </button>
          </div>
        ) : friends.length === 0 ? (
          <div className="text-center text-sm text-neutral-500">
            No friends to invite yet.{" "}
            <Link
              href="/dashboard/social"
              className="font-medium text-emerald-800 underline dark:text-emerald-400"
              onClick={onClose}
            >
              Add friends
            </Link>{" "}
            to plan together.
          </div>
        ) : (
          <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {friends.map((friend) => (
              <div
                key={friend.id}
                className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <SocialAvatar
                      src={friend.avatarUrl}
                      name={friend.username}
                      size="sm"
                    />
                    <div className="flex flex-col">
                      <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {friend.fullName || friend.username}
                      </span>
                      <span className="text-xs text-neutral-500">
                        @{friend.username}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`${sentInvitations.includes(invitationKey(friend.id)) ? "Invited" : "Invite"} ${friend.fullName || friend.username}`}
                    onClick={() => handleInvite(friend.id)}
                    disabled={
                      !!inviting ||
                      deniedInvitations.includes(invitationKey(friend.id)) ||
                      sentInvitations.includes(invitationKey(friend.id))
                    }
                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {inviting === friend.id
                      ? "Sending…"
                      : sentInvitations.includes(invitationKey(friend.id))
                        ? "Invited"
                        : "Invite"}
                  </button>
                </div>
                {inviteErrors[invitationKey(friend.id)] && (
                  <p
                    role="alert"
                    className="text-sm text-red-700 dark:text-red-300"
                  >
                    {inviteErrors[invitationKey(friend.id)]}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
