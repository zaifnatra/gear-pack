"use client";

import Link from "next/link";
import { useState } from "react";
import type { Friend } from "@/types/entities";
import { SocialAvatar } from "./SocialAvatar";

export function FriendList({
  friends,
  onFindFriends,
}: {
  friends: Friend[];
  onFindFriends?: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const visible = friends.filter((friend) =>
    `${friend.fullName || ""} ${friend.username}`
      .toLowerCase()
      .includes(search),
  );

  if (!friends.length)
    return (
      <div className="rounded-2xl bg-[#f1f3ed] px-6 py-12 dark:bg-neutral-900">
        <h2 className="font-heading text-2xl font-medium">
          Your crew starts here.
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-6 text-neutral-500">
          Add a friend to see their gear and plan a trip together.
        </p>
        {onFindFriends && (
          <button
            type="button"
            onClick={onFindFriends}
            className="primary-button mt-5"
          >
            Find a friend
          </button>
        )}
      </div>
    );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="sr-only">Search friends</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search friends"
            className="field"
          />
        </label>
        <p aria-live="polite" className="text-xs text-neutral-500">
          {visible.length} {visible.length === 1 ? "closet" : "closets"}
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((friend) => (
          <li key={friend.id}>
            <Link
              href={`/dashboard/social/${friend.id}/closet`}
              aria-label={`Open ${friend.fullName || friend.username}’s closet`}
              className="group flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-5 transition-colors hover:border-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 dark:border-neutral-800 dark:bg-neutral-900"
            >
              <div className="mb-5 flex items-center gap-4 rounded-xl bg-[#f1f3ed] p-5 dark:bg-neutral-800">
                <SocialAvatar
                  src={friend.avatarUrl}
                  name={friend.fullName || friend.username}
                  size="lg"
                  className="h-16 w-16 text-lg"
                />
                <span className="text-xs text-neutral-500">
                  Friend’s closet
                </span>
              </div>
              <h2 className="truncate font-heading text-xl font-medium">
                {friend.fullName || friend.username}
              </h2>
              <p className="mt-1 truncate text-xs text-neutral-500">
                @{friend.username}
              </p>
              <span className="mt-5 border-t border-neutral-100 pt-4 text-sm font-medium text-emerald-800 dark:border-neutral-800 dark:text-emerald-400">
                Open closet
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!visible.length && (
        <div className="py-8">
          <p className="text-sm text-neutral-500">No matching friends.</p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="mt-2 min-h-11 text-sm font-medium text-emerald-800 dark:text-emerald-400"
          >
            Clear search
          </button>
        </div>
      )}
    </div>
  );
}
