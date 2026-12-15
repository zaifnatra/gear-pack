"use client";

import Link from "next/link";
import { useState } from "react";
import type { Friend } from "@/types/entities";
import { SocialAvatar } from "./SocialAvatar";

export function FriendList({ friends, onFindFriends }: {
  friends: Friend[];
  onFindFriends?: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const visible = friends.filter(friend => `${friend.fullName || ''} ${friend.username}`.toLowerCase().includes(search));

  if (!friends.length) return <div className="py-10"><p className="text-sm text-neutral-500">No friends yet.</p>{onFindFriends && <button type="button" onClick={onFindFriends} className="primary-button mt-4">Find a friend</button>}</div>;

  return <div>
    <label className="mb-5 block max-w-sm"><span className="sr-only">Search friends</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search friends" className="field" /></label>
    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
      {visible.map(friend => <li key={friend.id} className="flex items-center gap-4 py-5">
        <SocialAvatar src={friend.avatarUrl} name={friend.fullName || friend.username} size="lg" className="h-12 w-12" />
        <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-medium">{friend.fullName || friend.username}</h2><p className="mt-1 truncate text-xs text-neutral-500">@{friend.username}</p></div>
        <Link href={`/dashboard/social/${friend.id}/closet`} aria-label={`Open ${friend.fullName || friend.username}’s closet`} className="primary-button shrink-0 px-4">Open closet</Link>
      </li>)}
    </ul>
    {!visible.length && <p className="py-8 text-sm text-neutral-500">No matching friends.</p>}
  </div>;
}
