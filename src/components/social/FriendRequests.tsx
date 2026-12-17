"use client";

import { useFriendAction } from "./use-friend-action";

import { SocialAvatar } from "./SocialAvatar";

import type { FriendRequest } from "@/types/entities";
import { respondToFriendRequest } from "@/app/actions/social";

interface FriendRequestsProps {
  requests: FriendRequest[];
  currentUserId: string;
}

export function FriendRequests(props: FriendRequestsProps) {
  return <FriendRequestsSession key={JSON.stringify([props.currentUserId, props.requests])} {...props} />;
}
function FriendRequestsSession({ requests, currentUserId }: FriendRequestsProps) {
  const { pending, run } = useFriendAction();

  if (!requests || requests.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-50 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/50">
        No pending requests.
      </div>
    );
  }

  const handleRespond = (requestId: string, status: "ACCEPTED" | "DECLINED", username: string) => {
    void run(`${status === "ACCEPTED" ? "Accepting" : "Declining"} @${username}’s request…`, () => respondToFriendRequest(requestId, status, currentUserId));
  };

  return (
    <div aria-busy={!!pending} className="space-y-4">
      {pending && <p role="status">{pending}</p>}
      {requests.map((req) => (
        <div
          key={req.id}
          role="group"
          aria-label={`Friend request from @${req.user.username}`}
          className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center gap-3">
            <SocialAvatar
              src={req.user.avatarUrl}
              name={req.user.username}
              size="lg"
            />
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">
                {req.user.fullName || req.user.username}
              </p>
              <p className="text-xs text-neutral-500">@{req.user.username}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              aria-label={`Decline request from @${req.user.username}`}
              onClick={() => handleRespond(req.id, "DECLINED", req.user.username)}
              disabled={!!pending}
              className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
              Decline
            </button>
            <button
              aria-label={`Accept request from @${req.user.username}`}
              onClick={() => handleRespond(req.id, "ACCEPTED", req.user.username)}
              disabled={!!pending}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Accept
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
