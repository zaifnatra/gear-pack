"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { SearchDialog } from "./SearchDialog";

export function GlobalSearchTrigger({
  currentUserId,
}: {
  currentUserId: string;
}) {
  return (
    <SearchTriggerSession key={currentUserId} currentUserId={currentUserId} />
  );
}

function SearchTriggerSession({ currentUserId }: { currentUserId: string }) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-label="Search gear, trips, and people"
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        className="flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-transparent text-sm text-neutral-500 hover:bg-neutral-50 dark:hover:bg-neutral-800 lg:w-full lg:max-w-sm lg:justify-start lg:border-neutral-200 lg:bg-neutral-50 lg:px-3 lg:hover:border-emerald-300 dark:lg:border-neutral-800 dark:lg:bg-neutral-900"
      >
        <Search size={17} aria-hidden="true" className="shrink-0" />
        <span className="hidden min-w-0 flex-1 truncate text-left lg:block">
          Search your basecamp
        </span>
        <kbd className="hidden shrink-0 rounded border border-neutral-200 px-1.5 py-0.5 text-[10px] dark:border-neutral-700 xl:block">
          ⌘ / Ctrl K
        </kbd>
      </button>
      {isOpen && (
        <SearchDialog
          isOpen
          onClose={() => setIsOpen(false)}
          currentUserId={currentUserId}
        />
      )}
    </>
  );
}
