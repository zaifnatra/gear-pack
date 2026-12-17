"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  getNotificationInbox,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from "@/app/actions/notifications";
import {
  useVisiblePolling,
  INBOX_CHANGED,
  refreshInbox,
} from "@/lib/hooks/use-visible-polling";
import { toast } from "sonner";
import Link from "next/link";
import { Bell, Check, RefreshCw } from "lucide-react";
import type { Notification } from "@prisma/client";
import { usePathname } from "next/navigation";

function notificationDestination(value: string | null) {
  if (!value?.startsWith("/") || /[\\\u0000-\u0020]/.test(value)) return null;
  try {
    const url = new URL(value, "https://gearpack.invalid");
    if (url.origin !== "https://gearpack.invalid") return null;
    // Reject normalized traversal and restrict notifications to app destinations.
    if (url.pathname !== value.split(/[?#]/)[0]) return null;
    return url.pathname === "/dashboard" ||
      url.pathname.startsWith("/dashboard/") ||
      /^\/marketplace(?:\/[a-zA-Z0-9_-]+)?$/.test(url.pathname)
      ? `${url.pathname}${url.search}${url.hash}`
      : null;
  } catch {
    return null;
  }
}

export function NotificationDropdown({ userId }: { userId: string }) {
  return <NotificationInbox key={userId} userId={userId} />;
}

function NotificationInbox({ userId }: { userId: string }) {
  const [error, setError] = useState("");
  const [countError, setCountError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState(false);
  const [marking, setMarking] = useState(false);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState("");
  const pageBusy = useRef(false);
  const browsingHistory = useRef(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const markAllRef = useRef<HTMLButtonElement>(null);
  const revision = useRef(0);
  const pending = useRef(new Set<string>());
  const mutationBusy = useRef(false);
  const identity = useRef(0);
  const pathname = usePathname();
  const isOpen = openPath === pathname;
  const clearPrivateInbox = () => {
    setNotifications([]);
    setUnreadCount(0);
    setNextCursor(null);
    setPageError("");
    setCountError("");
    browsingHistory.current = false;
    setError("Could not load notifications.");
  };

  const fetchData = useCallback(async (preserveHistory = false) => {
    if (mutationBusy.current || (preserveHistory && pageBusy.current)) return false;
    const bodies = isOpen && !(preserveHistory && browsingHistory.current);
    const version = ++revision.current;
    if (bodies) setLoading(true);
    try {
      if (bodies) {
        const result = await getNotificationInbox(userId);
        if (version !== revision.current) return false;
        if (!result.success) {
          if (
            "code" in result &&
            (result.code === "UNAUTHENTICATED" || result.code === "FORBIDDEN")
          ) {
            setNotifications([]);
            setUnreadCount(0);
            setNextCursor(null);
            browsingHistory.current = false;
          }
          setError("Could not load notifications.");
          return false;
        }
        browsingHistory.current = false;
        setNotifications(result.data);
        setNextCursor(result.nextCursor || null);
        setPageError("");
        setUnreadCount(result.count);
        setError("");
        setCountError("");
      } else {
        const result = await getUnreadCount(userId);
        if (version !== revision.current) return false;
        if (result.success) {
          setUnreadCount(result.count || 0);
          setCountError("");
        } else if (
          "code" in result &&
          (result.code === "UNAUTHENTICATED" || result.code === "FORBIDDEN")
        ) {
          setNotifications([]);
          setUnreadCount(0);
          setNextCursor(null);
          setPageError("");
          browsingHistory.current = false;
          setError("Could not load notifications.");
          setCountError("");
          return false;
        } else {
          setCountError("Could not update the unread count.");
          return false;
        }
      }
      return true;
    } catch {
      if (version === revision.current) {
        if (bodies) setError("Could not load notifications.");
        else setCountError("Could not update the unread count.");
      }
      return false;
    } finally {
      if (version === revision.current) setLoading(false);
    }
  }, [userId, isOpen]);
  useEffect(() => {
    identity.current++;
    revision.current++;
    const owner = identity;
    const request = revision;
    return () => {
      owner.current++;
      request.current++;
    };
  }, []);

  const poll = useCallback(() => fetchData(true), [fetchData]);
  useVisiblePolling(poll, isOpen ? 10000 : 30000);
  useEffect(() => {
    const refresh = () => { void fetchData(); };
    window.addEventListener(INBOX_CHANGED, refresh);
    return () => window.removeEventListener(INBOX_CHANGED, refresh);
  }, [fetchData]);

  const loadMore = async () => {
    if (!nextCursor || pageBusy.current || mutationBusy.current) return;
    pageBusy.current = true;
    const owner = identity.current;
    const version = revision.current;
    setLoadingMore(true);
    setPageError("");
    try {
      const result = await getNotificationInbox(userId, { cursor: nextCursor });
      if (owner !== identity.current || version !== revision.current) return;
      if (!result.success) {
        if ("code" in result && (result.code === "FORBIDDEN" || result.code === "UNAUTHENTICATED")) clearPrivateInbox();
        else if ("code" in result && result.code === "CONFLICT") {
          setNextCursor(null);
          const refreshed = await fetchData();
          if (owner === identity.current) setPageError(refreshed
            ? "Notifications changed. Showing the latest page."
            : "Notifications changed. Try again to load the latest page.");
        } else setPageError("Could not load older notifications. Try again.");
        return;
      }
      browsingHistory.current = true;
      setNotifications(previous => {
        const ids = new Set(previous.map(note => note.id));
        return [...previous, ...result.data.filter(note => !ids.has(note.id))];
      });
      setNextCursor(result.nextCursor || null);
      setUnreadCount(result.count);
    } catch {
      if (owner === identity.current && version === revision.current) setPageError("Could not load older notifications. Try again.");
    } finally {
      pageBusy.current = false;
      if (owner === identity.current) setLoadingMore(false);
    }
  };

  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (!dropdownRef.current?.contains(event.target as Node))
        setOpenPath(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isOpen) {
        setOpenPath(null);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    const requestRevision = revision;
    return () => {
      requestRevision.current++;
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [isOpen]);

  const read = async (notification: Notification) => {
    if (mutationBusy.current || pending.current.has(notification.id)) return;
    if (!notification.isRead) {
      pending.current.add(notification.id);
      mutationBusy.current = true;
      setReading(true);
      const owner = identity.current;
      revision.current++;
      try {
        const result = await markAsRead(notification.id);
        if (owner !== identity.current) return;
        if (!result.success) {
          if ("code" in result && (result.code === "UNAUTHENTICATED" || result.code === "FORBIDDEN")) clearPrivateInbox();
          toast.error(result.error || "Could not mark notification read.");
          return;
        }
        setNotifications((previous) =>
          previous.map((note) =>
            note.id === notification.id ? { ...note, isRead: true } : note,
          ),
        );
        setUnreadCount((previous) => Math.max(0, previous - 1));
        setNextCursor(null);
        browsingHistory.current = false;
      } catch {
        if (owner === identity.current) toast.error("Could not mark notification read.");
      } finally {
        pending.current.delete(notification.id);
        mutationBusy.current = false;
        revision.current++;
        if (owner === identity.current) {
          setReading(false);
          setLoading(false);
          refreshInbox();
        }
      }
    }
  };
  const readAll = async () => {
    if (mutationBusy.current) return;
    const control = markAllRef.current;
    let ownsFocus = !!control && document.activeElement === control;
    const revokeFocus = (event: Event) => {
      if (event.target !== control && event.target !== document.body)
        ownsFocus = false;
    };
    const revokePointer = (event: Event) => {
      if (!control?.contains(event.target as Node)) ownsFocus = false;
    };
    document.addEventListener("focusin", revokeFocus);
    document.addEventListener("pointerdown", revokePointer);
    mutationBusy.current = true;
    const owner = identity.current;
    setMarking(true);
    revision.current++;
    try {
      const result = await markAllAsRead(userId);
      if (owner !== identity.current) return;
      if (!result.success) {
        if ("code" in result && (result.code === "UNAUTHENTICATED" || result.code === "FORBIDDEN")) clearPrivateInbox();
        toast.error(result.error || "Could not mark notifications read.");
        return;
      }
      if (ownsFocus && control?.isConnected &&
        (document.activeElement === control || document.activeElement === document.body))
        triggerRef.current?.focus();
      setNotifications((previous) =>
        previous.map((note) => ({ ...note, isRead: true })),
      );
      setUnreadCount(0);
      setNextCursor(null);
      browsingHistory.current = false;
    } catch {
      if (owner === identity.current) toast.error("Could not mark notifications read.");
    } finally {
      document.removeEventListener("focusin", revokeFocus);
      document.removeEventListener("pointerdown", revokePointer);
      mutationBusy.current = false;
      revision.current++;
      if (owner === identity.current) {
        setMarking(false);
        setLoading(false);
        refreshInbox();
      }
    }
  };
  return (
    <div className="relative" ref={dropdownRef}>
      <button
        ref={triggerRef}
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={isOpen}
        aria-controls="notification-inbox"
        onClick={() => {
          if (!isOpen) browsingHistory.current = false;
          setOpenPath(isOpen ? null : pathname);
        }}
        className="relative flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 rounded-full bg-emerald-700 px-1 text-[10px] text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
            <span className="sr-only"> unread notifications</span>
          </span>
        )}
      </button>
      {isOpen && (
        <section
          id="notification-inbox"
          aria-label="Notification inbox"
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center justify-between border-b border-neutral-100 p-4 dark:border-neutral-800">
            <h2 className="font-heading font-semibold">Notifications</h2>
            {unreadCount > 0 && (
              <button
                ref={markAllRef}
                disabled={marking || reading}
                onClick={readAll}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400"
              >
                {marking ? "Marking…" : "Mark all read"}
              </button>
            )}
          </div>
          {(error || countError) && (
            <div className="p-4">
              <p role="alert" className="text-sm text-red-700">
                {error || countError}
              </p>
              <button
                onClick={() => void fetchData()}
                className="mt-2 inline-flex items-center gap-2 text-sm text-emerald-700"
              >
                <RefreshCw size={14} />
                Try again
              </button>
            </div>
          )}
          {reading && <p role="status" className="px-4 py-2 text-sm text-neutral-500">Marking notification read…</p>}
          <div className="max-h-[60vh] overflow-y-auto p-2" aria-busy={loading || reading || marking}>
            {!notifications.length && !error && (
              <p
                role="status"
                className="p-6 text-center text-sm text-neutral-500"
              >
                {loading ? "Loading notifications…" : "You’re all caught up."}
              </p>
            )}
            <ul className="space-y-1">
              {notifications.map((note) => {
                const destination = notificationDestination(note.link);
                const content = (
                  <>
                    <span className="block text-sm leading-6">
                      {note.message}
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      {new Date(note.createdAt).toLocaleDateString([], {
                        month: "short",
                        day: "numeric",
                      })}
                      {note.isRead ? " · Read" : " · Unread"}
                    </span>
                    {destination && <span className="sr-only">View</span>}
                  </>
                );
                const classes = `block w-full rounded-lg p-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 ${note.isRead ? "" : "bg-emerald-50 dark:bg-emerald-950"}`;
                return (
                  <li key={note.id}>
                    {destination ? (
                      <Link
                        href={destination}
                        onClick={() => {
                          void read(note);
                          setOpenPath(null);
                        }}
                        className={classes}
                      >
                        {content}
                      </Link>
                    ) : (
                      <button
                        disabled={reading || marking}
                        onClick={() => void read(note)}
                        className={classes}
                      >
                        {content}
                        <Check className="sr-only" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {pageError && <p role="status" className="p-3 text-sm text-neutral-500">{pageError}</p>}
            {nextCursor && (
              <button
                type="button"
                disabled={loadingMore || marking || reading || loading}
                onClick={() => void loadMore()}
                className="secondary-button mt-2 w-full"
              >
                {loadingMore ? "Loading…" : "Load older notifications"}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
