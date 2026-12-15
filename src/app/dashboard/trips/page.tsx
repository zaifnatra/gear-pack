import { getTrips, getTripInvites } from "@/app/actions/trips";
import { TripDashboardView } from "@/components/trips/TripDashboardView";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string; friend?: string }>;
}) {
  const query = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Fetch trips and invites server-side
  const [tripsResult, invitesResult] = await Promise.all([
    getTrips(user.id),
    getTripInvites(user.id),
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
        initialCreateOpen={query.create === "true"}
        initialFriendId={query.friend}
      />
    </div>
  );
}
