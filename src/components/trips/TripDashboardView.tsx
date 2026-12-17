"use client";

import { refreshInbox } from "@/lib/hooks/use-visible-polling";

import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { TripCard } from "@/components/trips/TripCard";
import { Map as MapIcon, Plus } from "lucide-react";
import { TripSummary, TripFilter, filterTrips, isPastTrip } from "@/lib/trips";
import { Modal } from "@/components/ui/Modal";
import { SocialAvatar } from "@/components/social/SocialAvatar";
import { CreateTripModal } from "@/components/trips/CreateTripModal";
import { getTripPage, getTripInvitePage, respondToTripInvite } from "@/app/actions/trips";
import { toast } from "sonner";
import Link from "next/link";

interface TripDashboardViewProps {
  initialTrips: TripSummary[];
  invites: {
    id: string;
    name: string;
    organizer: {
      username: string;
      fullName: string | null;
      avatarUrl: string | null;
    };
  }[];
  userId: string;
  initialCreateOpen?: boolean;
  initialFriendId?: string;
  initialFilter?: TripFilter;
  initialQuery?: string;
  counts?: Record<TripFilter, number>;
  nextCursor?: string | null;
  inviteCursor?: string | null;
  inviteTotal?: number;
}

function TripInvitation({
  trip,
  userId,
}: {
  trip: TripDashboardViewProps["invites"][number];
  userId: string;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const mounted = useRef(true);
  const [pending, setPending] = useState<"ACCEPTED" | "DECLINED" | null>(null);
  const [answer, setAnswer] = useState<"ACCEPTED" | "DECLINED" | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const respond = async (status: "ACCEPTED" | "DECLINED") => {
    if (busy.current || answer) return;
    busy.current = true;
    setPending(status);
    setError("");
    try {
      const result = await respondToTripInvite(trip.id, userId, status);
      if (!mounted.current) return;
      if (!result.success) {
        setError(result.error || "Could not respond. Try again.");
        return;
      }
      setAnswer(status);
      refreshInbox();
      toast.success(
        status === "ACCEPTED" ? "Joined trip" : "Invitation declined",
      );
      router.refresh();
      if (status === "ACCEPTED") router.push(`/dashboard/trips/${trip.id}`);
    } catch {
      if (mounted.current)
        setError("Could not respond. Check your connection and try again.");
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };

  return (
    <article aria-label={`Invitation to ${trip.name}`} className="surface p-4">
      <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">
        {trip.name}
      </h3>
      <div className="mt-2 flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
        <span aria-hidden="true">
          <SocialAvatar
            src={trip.organizer.avatarUrl}
            name={trip.organizer.fullName || trip.organizer.username}
            size="sm"
          />
        </span>
        <span>
          {trip.organizer.fullName || trip.organizer.username} invited you
        </span>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {answer ? (
        <div className="mt-4">
          <p
            role="status"
            className="text-sm text-neutral-600 dark:text-neutral-400"
          >
            {answer === "ACCEPTED" ? "You’re in." : "Invitation declined."}
          </p>
          {answer === "ACCEPTED" && (
            <Link
              href={`/dashboard/trips/${trip.id}`}
              className="primary-button mt-3 min-h-10 text-sm"
            >
              Open trip
            </Link>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!!pending}
            onClick={() => respond("ACCEPTED")}
            className="primary-button min-h-10 flex-1 text-sm"
          >
            {pending === "ACCEPTED" ? "Joining…" : "Join trip"}
          </button>
          <button
            type="button"
            disabled={!!pending}
            onClick={() => respond("DECLINED")}
            className="secondary-button min-h-10 text-sm"
          >
            {pending === "DECLINED" ? "Declining…" : "Decline"}
          </button>
        </div>
      )}
    </article>
  );
}

export function TripDashboardView(props: TripDashboardViewProps) {
  return <TripDashboardSession key={props.userId} {...props} />;
}

function TripDashboardSession({
  initialTrips, invites: initialInvites, userId, initialCreateOpen = false,
  initialFriendId, initialFilter = "upcoming", initialQuery = "", counts,
  nextCursor = null, inviteCursor = null, inviteTotal,
}: TripDashboardViewProps) {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(initialCreateOpen);
  const router = useRouter();
  const creationBusy = useRef(false);
  const [creationPending, setCreationPending] = useState(false);
  const [creationFriend, setCreationFriend] = useState(initialFriendId);
  const [creationRoute, setCreationRoute] = useState({
    open: initialCreateOpen,
    friend: initialFriendId,
  });
  if (creationRoute.open !== initialCreateOpen || creationRoute.friend !== initialFriendId) {
    setCreationRoute({ open: initialCreateOpen, friend: initialFriendId });
    if (!creationPending) {
      setIsCreateModalOpen(initialCreateOpen);
      setCreationFriend(initialFriendId);
    }
  }
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<TripFilter>(initialFilter);
  const serverSearch = !!counts;
  const [rows, setRows] = useState(initialTrips);
  const [invites, setInvites] = useState(initialInvites);
  const [cursor, setCursor] = useState(nextCursor);
  const [invitationCursor, setInvitationCursor] = useState(inviteCursor);
  const [pageError, setPageError] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [loading, setLoading] = useState({ trips: false, invites: false });
  const active = useRef(true);
  const generation = useRef(0);
  const busy = useRef({ trips: false, invites: false });
  const [searchFocused, setSearchFocused] = useState(false);
  const [requestedQueries, setRequestedQueries] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState({ initialTrips, initialInvites, initialFilter, initialQuery });
  if (source.initialTrips !== initialTrips || source.initialInvites !== initialInvites || source.initialFilter !== initialFilter || source.initialQuery !== initialQuery) {
    setSource({ initialTrips, initialInvites, initialFilter, initialQuery });
    setRevision(revision + 1);
    setRows(initialTrips); setInvites(initialInvites);
    setCursor(nextCursor); setInvitationCursor(inviteCursor);
    setPageError(""); setInviteError(""); setLoading({ trips: false, invites: false });
    setFilter(initialFilter);
    const requested = requestedQueries.includes(initialQuery);
    if (!searchFocused || !requested) setQuery(initialQuery);
    if (initialQuery === query.trim() || !requested) setRequestedQueries([]);
  }
  useEffect(() => {
    generation.current++;
    busy.current = { trips: false, invites: false };
  }, [revision]);
  useEffect(() => {
    active.current = true;
    const version = generation;
    return () => { active.current = false; version.current++; };
  }, []);
  const navigate = useCallback((nextFilter: TripFilter, nextQuery: string) => {
    generation.current++;
    setRequestedQueries(previous => [...new Set([...previous, nextQuery.trim()])]);
    const params = new URLSearchParams(window.location.search);
    params.set("filter", nextFilter);
    if (nextQuery.trim()) params.set("q", nextQuery.trim().slice(0, 120)); else params.delete("q");
    router.push(`/dashboard/trips?${params}`, { scroll: false });
  }, [router]);
  useEffect(() => {
    if (!serverSearch || query.trim() === initialQuery) return;
    const timer = window.setTimeout(() => navigate(filter, query), 300);
    return () => window.clearTimeout(timer);
  }, [query, initialQuery, filter, serverSearch, navigate]);
  async function load(kind: "trips" | "invites") {
    const after = kind === "trips" ? cursor : invitationCursor;
    if (!after || busy.current[kind] || (serverSearch && (filter !== initialFilter || query.trim() !== initialQuery))) return;
    busy.current[kind] = true;
    const version = generation.current;
    setLoading(previous => ({ ...previous, [kind]: true }));
    if (kind === "trips") setPageError(""); else setInviteError("");
    try {
      const accept = (result: { success: boolean; code?: string }) => {
        if (!active.current || version !== generation.current) return false;
        if (result.success) return true;
        if (result.code === "CONFLICT") {
          if (kind === "trips") {
            setCursor(null);
            setPageError("Trip results changed. Refreshing the first page.");
          } else {
            setInvitationCursor(null);
            setInviteError("Invitations changed. Refreshing the first page.");
          }
          router.refresh();
          return false;
        }
        if (["FORBIDDEN", "UNAUTHENTICATED"].includes(String(result.code))) {
          generation.current++;
          busy.current = { trips: false, invites: false };
          setLoading({ trips: false, invites: false });
          setRows([]); setInvites([]); setCursor(null); setInvitationCursor(null);
          setPageError("Trips are unavailable for this account. Sign in again.");
          return false;
        }
        throw new Error("Could not load more");
      };
      if (kind === "trips") {
        const result = await getTripPage(userId, { filter: initialFilter, query: initialQuery, cursor: after, limit: 30 });
        if (!accept(result) || !result.success) return;
        setRows(previous => [...new Map<string, TripSummary>([...previous, ...(result.data || [])].map(row => [row.id, row])).values()]);
        setCursor(result.nextCursor);
      } else {
        const result = await getTripInvitePage(userId, { cursor: after, limit: 30 });
        if (!accept(result) || !result.success) return;
        setInvites(previous => [...new Map<string, TripDashboardViewProps["invites"][number]>([...previous, ...(result.data || [])].map(row => [row.id, row])).values()]);
        setInvitationCursor(result.nextCursor);
      }
    } catch {
      if (active.current && version === generation.current) {
        if (kind === "trips") setPageError("Could not load more trips. Please try again.");
        else setInviteError("Could not load more invitations. Please try again.");
      }
    } finally {
      if (active.current && version === generation.current) {
        busy.current[kind] = false;
        setLoading(previous => ({ ...previous, [kind]: false }));
      }
    }
  }
  const trips = serverSearch ? rows : filterTrips(initialTrips, query, filter);
  const upcomingCount = initialTrips.filter((trip) => !isPastTrip(trip)).length;
  const totals = counts || { all: initialTrips.length, upcoming: upcomingCount, past: initialTrips.length - upcomingCount };
  const changing = serverSearch && (filter !== initialFilter || query.trim() !== initialQuery);

  const handleSuccess = () => {
    creationBusy.current = false;
    setCreationPending(false);
    setIsCreateModalOpen(false);
    router.refresh();
  };

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">
          Trips
        </h1>
        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-emerald-800 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600"
        >
          <Plus size={17} />
          Create a trip
        </button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <div aria-label="Filter trips" className="flex flex-wrap gap-1">
          {(["upcoming", "past", "all"] as const).map((value) => (
            <button
              key={value}
              aria-pressed={filter === value}
              onClick={() => { setFilter(value); if (serverSearch) navigate(value, query); }}
              className={`min-h-10 rounded-md px-3 py-2 text-sm font-medium capitalize ${filter === value ? "bg-emerald-900 text-white dark:bg-emerald-800" : "text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}
            >
              {value}{" "}
              <span className="ml-1 text-xs opacity-70">
                {totals[value]}
              </span>
            </button>
          ))}
        </div>
        <div className="w-full sm:w-64 sm:shrink-0">
          <input
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            maxLength={120}
            aria-label="Search trips"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search trips or locations"
            className="field"
          />
        </div>
      </div>

      {/* Invites Section */}
      {invites.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            Invitations{inviteTotal !== undefined ? ` (${inviteTotal})` : ""}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {invites.map((trip) => (
              <TripInvitation
                key={`${userId}:${trip.id}`}
                trip={trip}
                userId={userId}
              />
            ))}
          </div>
          {inviteError && <p role="alert">{inviteError}</p>}
          {invitationCursor && <button className="secondary-button" disabled={loading.invites || changing} onClick={() => void load("invites")}>{loading.invites ? "Loading invitations…" : inviteError ? "Retry loading invitations" : "Load more invitations"}</button>}
        </div>
      )}

      <p className="text-xs text-neutral-500" aria-live="polite">
        {changing ? "Updating trips… " : ""}{trips.length}{serverSearch ? ` of ${totals[initialFilter]}` : ""} {filter === "all" ? "" : filter + " "}trip
        {trips.length === 1 ? "" : "s"}
        {query.trim() ? " matching your search" : ""}
      </p>
      {trips.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-16 text-center">
          <MapIcon size={40} strokeWidth={1.3} className="mb-5 text-emerald-700" />
          <h2 className="font-heading text-2xl font-semibold">
            {query.trim()
              ? "No matching trips"
              : filter === "past"
                ? "No past trips"
                : filter === "upcoming"
                  ? "No upcoming trips"
                  : "No trips yet"}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-neutral-500">
            {query.trim()
              ? "Try another trip name or location."
              : filter === "past"
                ? "Completed trips will appear here."
                : "Create a trip to start a packing plan."}
          </p>
          {query.trim() ? (
            <button
              onClick={() => {
                setQuery("");
                setFilter("all");
                if (serverSearch) navigate("all", "");
              }}
              className="secondary-button mt-6"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {trips.map((trip) => (
            <TripCard key={trip.id} trip={trip} currentUserId={userId} />
          ))}
        </div>
      )}

      {pageError && <p role="alert">{pageError}</p>}
      {cursor && <button className="secondary-button" disabled={loading.trips || changing} onClick={() => void load("trips")}>{loading.trips ? "Loading trips…" : pageError ? "Retry loading trips" : "Load more trips"}</button>}

      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => {
          if (!creationBusy.current) setIsCreateModalOpen(false);
        }}
        title="Create a trip"
      >
        <CreateTripModal
          userId={userId}
          onSuccess={handleSuccess}
          initialFriendId={creationFriend}
          onBusyChange={(busy) => {
            creationBusy.current = busy;
            setCreationPending(busy);
          }}
        />
      </Modal>
    </div>
  );
}
