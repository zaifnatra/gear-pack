"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Search, Map, User, Backpack, LoaderCircle } from "lucide-react";
import { searchGlobal, type SearchResult } from "@/app/actions/search";
import { useDebounce } from "use-debounce";
import { Modal } from "@/components/ui/Modal";

export function SearchDialog({
  isOpen,
  onClose,
  currentUserId,
}: {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
}) {
  return isOpen ? (
    <SearchDialogSession
      key={currentUserId}
      onClose={onClose}
      currentUserId={currentUserId}
    />
  ) : null;
}

function SearchDialogSession({
  onClose,
  currentUserId,
}: {
  onClose: () => void;
  currentUserId: string;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery] = useDebounce(query.trim(), 300);
  const [response, setResponse] = useState<{
    query: string;
    results: SearchResult[];
    error?: string;
  }>({ query: "", results: [] });
  const router = useRouter();
  useEffect(() => {
    if (debouncedQuery.length < 2) return;
    let active = true;
    searchGlobal(debouncedQuery, currentUserId)
      .then((result) => {
        if (active)
          setResponse({
            query: debouncedQuery,
            results: result.success ? result.results || [] : [],
            error: result.success
              ? undefined
              : "Search is unavailable. Please try again.",
          });
      })
      .catch(() => {
        if (active)
          setResponse({
            query: debouncedQuery,
            results: [],
            error: "Search is unavailable. Please try again.",
          });
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery, currentUserId]);
  const searching =
    query.trim().length >= 2 &&
    (query.trim() !== debouncedQuery || response.query !== debouncedQuery);
  const results =
    query.trim().length >= 2 && !searching ? response.results : [];
  return (
    <Modal isOpen onClose={onClose} title="Search your basecamp">
      <div className="relative">
        <Search size={18} className="absolute left-3 top-3 text-neutral-400" />
        <input
          autoFocus
          aria-label="Search gear, trips, and people"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search gear, trips, and people…"
          className="field pl-10"
        />
      </div>
      <div className="mt-4 space-y-1" aria-live="polite">
        {searching ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-neutral-500">
            <LoaderCircle size={16} className="animate-spin" />
            Searching…
          </p>
        ) : query.trim().length < 2 ? (
          <p className="py-8 text-center text-sm text-neutral-500">
            Type at least 2 characters to explore your basecamp.
          </p>
        ) : response.error ? (
          <p role="alert" className="py-8 text-center text-sm text-red-600">
            {response.error}
          </p>
        ) : results.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-500">
            No results for “{query}”. Try another search.
          </p>
        ) : (
          results.map((result) => (
            <button
              key={`${result.type}-${result.id}`}
              onClick={() => {
                onClose();
                router.push(result.url);
              }}
              className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700 dark:bg-emerald-950">
                {result.type === "user" ? (
                  <User size={18} />
                ) : result.type === "gear" ? (
                  <Backpack size={18} />
                ) : (
                  <Map size={18} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {result.title}
                </span>
                <span className="block truncate text-xs text-neutral-500">
                  {result.subtitle}
                </span>
              </span>
              <span className="text-[10px] uppercase text-neutral-400">
                {result.type}
              </span>
            </button>
          ))
        )}
      </div>
    </Modal>
  );
}
