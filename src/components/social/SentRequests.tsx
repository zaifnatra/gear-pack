"use client";

import { useFriendAction } from "./use-friend-action";

import { SocialAvatar } from "./SocialAvatar";

import type { SentRequest } from "@/types/entities";
import { cancelFriendRequest } from "@/app/actions/social";

interface SentRequestsProps {
  requests: SentRequest[];
  currentUserId: string;
}

export function SentRequests(props: SentRequestsProps) {
  return <SentRequestsSession key={JSON.stringify([props.currentUserId, props.requests])} {...props} />;
}
function SentRequestsSession({ requests, currentUserId }: SentRequestsProps) {
  const { pending, run } = useFriendAction();

  if (!requests || requests.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-50 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/50">
        No sent requests pending.
      </div>
    );
  }

  const handleCancel = (requestId: string, username: string) => {
    void run(`Cancelling request to @${username}…`, () => cancelFriendRequest(requestId, currentUserId));
  };

  return (
    <div aria-busy={!!pending} className="space-y-4">
      {pending && <p role="status">{pending}</p>}
      {requests.map((req) => (
        <div
          key={req.id}
          role="group"
          aria-label={`Friend request to @${req.friend.username}`}
          className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center gap-3">
            <SocialAvatar
              src={req.friend.avatarUrl}
              name={req.friend.username}
              size="lg"
            />
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">
                {req.friend.fullName || req.friend.username}
              </p>
              <p className="text-xs text-neutral-500">@{req.friend.username}</p>
            </div>
          </div>
          <div>
            <button
              aria-label={`Cancel request to @${req.friend.username}`}
              onClick={() => handleCancel(req.id, req.friend.username)}
              disabled={!!pending}
              className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
              Cancel Request
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
