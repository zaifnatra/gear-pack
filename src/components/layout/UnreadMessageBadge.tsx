"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { getUnreadMessageCount } from "@/app/actions/messages";
import {
  INBOX_CHANGED,
  useVisiblePolling,
} from "@/lib/hooks/use-visible-polling";

export function UnreadMessageBadge({ userId }: { userId: string }) {
  return <UnreadMessageSession key={userId} userId={userId} />;
}

function UnreadMessageSession({ userId }: { userId: string }) {
  const version = useRef(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const pathname = usePathname();
  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const result = await getUnreadMessageCount(userId);
      if (request !== version.current) return;
      if (result.success) setUnreadCount(result.count || 0);
      else if (
        "code" in result &&
        (result.code === "UNAUTHENTICATED" || result.code === "FORBIDDEN")
      )
        setUnreadCount(0);
    } catch {
      /* Keep the last confirmed count while offline. */
    }
  }, [userId]);
  useEffect(() => {
    const requests = version;
    return () => {
      requests.current++;
    };
  }, []);
  useVisiblePolling(
    refresh,
    pathname === "/dashboard/messages" ? 10000 : 30000,
    INBOX_CHANGED,
  );
  return (
    <Link
      href="/dashboard/messages"
      aria-label={`Messages${unreadCount ? `, ${unreadCount} unread conversations` : ""}`}
      className="relative flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
    >
      <MessageCircle size={20} />
      {unreadCount > 0 && (
        <span className="absolute -right-1 -top-1 rounded-full bg-emerald-700 px-1 text-[10px] text-white">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      )}
    </Link>
  );
}
