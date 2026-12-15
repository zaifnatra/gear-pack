"use client";

import { publicAsset } from "@/lib/public-assets";
import { refreshInbox } from "@/lib/hooks/use-visible-polling";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PageBanner } from "@/components/layout/PageBanner";
import { TripCard } from "@/components/trips/TripCard";
import { Map, Plus, Search } from "lucide-react";
import { TripSummary, TripFilter, filterTrips, isPastTrip } from "@/lib/trips";
import { Modal } from "@/components/ui/Modal";
import { CreateTripModal } from "@/components/trips/CreateTripModal";
import { respondToTripInvite } from "@/app/actions/trips";
import { toast } from "sonner";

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
}

export function TripDashboardView({
  initialTrips,
  invites,
  userId,
  initialCreateOpen = false,
}: TripDashboardViewProps) {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(initialCreateOpen);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TripFilter>("upcoming");
  const trips = filterTrips(initialTrips, query, filter);
  const upcomingCount = initialTrips.filter((trip) => !isPastTrip(trip)).length;

  const handleSuccess = () => {
    setIsCreateModalOpen(false);
    router.refresh();
  };

  const handleInviteResponse = (
    tripId: string,
    status: "ACCEPTED" | "DECLINED",
  ) => {
    startTransition(async () => {
      try {
        const res = await respondToTripInvite(tripId, userId, status);
        if (res.success) {
          refreshInbox();
          toast.success(
            status === "ACCEPTED" ? "Joined trip!" : "Declined invitation",
          );
          router.refresh();
        } else {
          toast.error(res.error || "Failed to respond");
        }
      } catch {
        toast.error("Could not complete this request. Please try again.");
      }
    });
  };

  return (
    <div className="space-y-7">
      <PageBanner
        title="Trips"
        description="Create a packing plan and decide who brings what."
        image={publicAsset("/header2.jpg")}
      >
        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100"
        >
          <Plus size={17} />
          Create a trip
        </button>
      </PageBanner>
      <div className="surface flex flex-wrap items-center justify-between gap-4 p-4">
        <div aria-label="Filter trips" className="flex flex-wrap gap-1">
          {(["upcoming", "past", "all"] as const).map((value) => (
            <button
              key={value}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-lg px-4 py-2.5 text-sm font-medium capitalize ${filter === value ? "bg-emerald-900 text-white dark:bg-emerald-800" : "text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}
            >
              {value}{" "}
              <span className="ml-1 text-xs opacity-70">
                {value === "all"
                  ? initialTrips.length
                  : value === "upcoming"
                    ? upcomingCount
                    : initialTrips.length - upcomingCount}
              </span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search
            size={17}
            className="absolute left-3 top-3 text-neutral-400"
          />
          <input
            aria-label="Search trips"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search trips or locations"
            className="field pl-10"
          />
        </div>
      </div>

      {/* Invites Section */}
      {invites.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            Pending Invitations
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {invites.map((trip) => (
              <div
                key={trip.id}
                className="overflow-hidden rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/50 dark:bg-blue-900/20"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {trip.name}
                    </h3>
                    <div className="mt-1 flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                      <div className="h-5 w-5 overflow-hidden rounded-full bg-neutral-200">
                        {trip.organizer.avatarUrl ? (
                          <img
                            src={trip.organizer.avatarUrl}
                            alt={trip.organizer.username}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[10px] font-medium">
                            {trip.organizer.username.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <span>
                        Invited by{" "}
                        {trip.organizer.fullName || trip.organizer.username}
                      </span>
                    </div>
                  </div>
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                    Invited
                  </span>
                </div>

                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => handleInviteResponse(trip.id, "ACCEPTED")}
                    disabled={isPending}
                    className="flex-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => handleInviteResponse(trip.id, "DECLINED")}
                    disabled={isPending}
                    className="flex-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-transparent dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-xs text-neutral-500" aria-live="polite">
        {trips.length} {filter === "all" ? "" : filter + " "}trip
        {trips.length === 1 ? "" : "s"}
        {query.trim() ? " matching your search" : ""}
      </p>
      {trips.length === 0 ? (
        <div className="surface flex flex-col items-center px-6 py-16 text-center">
          <Map size={40} strokeWidth={1.3} className="mb-5 text-emerald-700" />
          <h2 className="font-heading text-2xl font-semibold">
            {query.trim()
              ? "No matching trips"
              : filter === "past"
                ? "Your stories are still ahead."
                : "Your next adventure starts here."}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-neutral-500">
            {query.trim()
              ? "Try another trip name or location."
              : filter === "past"
                ? "Completed trips will appear here, ready to revisit."
                : "Pick a destination, invite your crew, and build your packing list."}
          </p>
          {query.trim() ? (
            <button
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              className="secondary-button mt-6"
            >
              Clear filters
            </button>
          ) : (
            filter !== "past" && (
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="primary-button mt-6"
              >
                <Plus size={16} />
                Plan your first trip
              </button>
            )
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {trips.map((trip) => (
            <TripCard key={trip.id} trip={trip} currentUserId={userId} />
          ))}
        </div>
      )}

      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Plan New Trip"
      >
        <CreateTripModal userId={userId} onSuccess={handleSuccess} />
      </Modal>
    </div>
  );
}
