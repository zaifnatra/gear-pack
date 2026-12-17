import { getTripPage, getTripInvitePage } from "@/app/actions/trips";
import { TripDashboardView } from "@/components/trips/TripDashboardView";
import { getCurrentUser } from "@/lib/server-session";
import { redirect } from "next/navigation";

export default async function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string; friend?: string; filter?: string; q?: string }>;
}) {
  const query = await searchParams;
  const user = await getCurrentUser();
  const filter = query.filter === "all" || query.filter === "past" ? query.filter : "upcoming";
  const search = (query.q || "").trim().slice(0, 120);

  if (!user) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) next.set(key, value);
    redirect(`/login?next=${encodeURIComponent(`/dashboard/trips${next.size ? `?${next}` : ""}`)}`);
  }

  // Fetch trips and invites server-side
  const [tripsResult, invitesResult] = await Promise.all([
    getTripPage(user.id, { filter, query: search, limit: 30 }),
    getTripInvitePage(user.id, { limit: 30 }),
  ]);
  if (!tripsResult.success || !invitesResult.success)
    throw new Error("Trips could not be loaded");
  const trips = tripsResult.data;
  const invites = invitesResult.data;

  return (
    <div className="h-full">
      <TripDashboardView
        initialTrips={trips || []}
        invites={invites || []}
        userId={user.id}
        initialFilter={filter}
        initialQuery={search}
        counts={tripsResult.counts}
        nextCursor={tripsResult.nextCursor}
        inviteCursor={invitesResult.nextCursor}
        inviteTotal={invitesResult.total}
        initialCreateOpen={query.create === "true"}
        initialFriendId={query.friend}
      />
    </div>
  );
}
