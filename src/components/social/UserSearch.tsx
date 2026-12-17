"use client";

import type { UserSearchResult } from "@/types/entities";
import { useState, useTransition, useRef, useEffect } from "react";
import { searchUsers, sendFriendRequest } from "@/app/actions/social";
import { useRouter } from "next/navigation";
import { refreshInbox } from "@/lib/hooks/use-visible-polling";
import { SocialAvatar } from "./SocialAvatar";

interface UserSearchProps {
  currentUserId: string;
}

export function UserSearch({ currentUserId }: UserSearchProps) {
  return <UserSearchSession key={currentUserId} currentUserId={currentUserId} />;
}

function UserSearchSession({ currentUserId }: UserSearchProps) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latestSearch = useRef(0);
  const router = useRouter();
  const sending = useRef(new Set<string>());
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [isSearching, startTransition] = useTransition();
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [searchError, setSearchError] = useState("");
  const [searched, setSearched] = useState(false);
  const [addErrors, setAddErrors] = useState<Record<string, string>>({});

  const handleSearch = (val: string) => {
    const request = ++latestSearch.current;
    setQuery(val);
    setResults([]);
    setSearchError("");
    setSearched(false);
    if (val.trim().length < 2) {
      return;
    }

    startTransition(async () => {
      try {
        const res = await searchUsers(val.trim(), currentUserId);
        if (!mounted.current || request !== latestSearch.current) return;
        if (res.success && res.data) setResults(res.data);
        else setSearchError(res.error || "Could not search users. Try again.");
        setSearched(true);
      } catch {
        if (mounted.current && request === latestSearch.current) {
          setSearchError("Could not search users. Try again.");
          setSearched(true);
        }
      }
    });
  };

  const handleAdd = async (userId: string) => {
    if (sending.current.has(userId) || sentIds.has(userId)) return;
    sending.current.add(userId);
    setPendingIds((prev) => new Set(prev).add(userId));
    setAddErrors((previous) => ({ ...previous, [userId]: "" }));
    try {
      const res = await sendFriendRequest(currentUserId, userId);
      if (!mounted.current) return;
      if (!res.success) throw new Error(res.error || "Could not send request.");
      setSentIds((prev) => new Set(prev).add(userId));
      refreshInbox();
      router.refresh();
    } catch (error) {
      if (!mounted.current) return;
      setAddErrors((previous) => ({
        ...previous,
        [userId]:
          error instanceof Error ? error.message : "Could not send request.",
      }));
    } finally {
      sending.current.delete(userId);
      if (mounted.current) {
        setPendingIds((prev) => {
          const next = new Set(prev);
          next.delete(userId);
          return next;
        });
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <input
          aria-label="Search people"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder="Search by name or username..."
          className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
        {isSearching && (
          <div role="status" className="absolute right-3 top-2.5">
            <span className="sr-only">Searching people…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-600" />
          </div>
        )}
      </div>
      {searchError && (
        <div>
          <p role="alert" className="text-sm text-red-700">
            {searchError}
          </p>
          <button
            className="secondary-button mt-3"
            type="button"
            onClick={() => handleSearch(query)}
          >
            Try again
          </button>
        </div>
      )}
      {searched && !isSearching && !searchError && !results.length && (
        <p role="status" className="text-sm text-neutral-500">
          No people found. Try another name or username.
        </p>
      )}

      {results.length > 0 && (
        <div className="rounded-md border border-neutral-200 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-900">
          {results.map((user) => (
            <div
              key={user.id}
              className="flex items-center justify-between p-2 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-md"
            >
              <div className="flex items-center gap-3">
                <SocialAvatar
                  src={user.avatarUrl}
                  name={user.fullName || user.username}
                  size="sm"
                />
                <div>
                  <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    {user.fullName || user.username}
                  </p>
                  <p className="text-xs text-neutral-500">@{user.username}</p>
                </div>
              </div>
              <button
                onClick={() => handleAdd(user.id)}
                disabled={pendingIds.has(user.id) || sentIds.has(user.id)}
                className="rounded-md bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-600 hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-900/20 dark:text-emerald-400"
              >
                {pendingIds.has(user.id)
                  ? "Sending…"
                  : sentIds.has(user.id)
                    ? "Sent"
                    : "Add Friend"}
              </button>
              {addErrors[user.id] && (
                <p role="alert" className="text-sm text-red-700">
                  {addErrors[user.id]}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
