import { getActionUserId } from "@/lib/action-auth";
import { getTripPlanContext } from "@/lib/services/tripPlans";
import { TripPlanReview } from "@/components/trips/TripPlanReview";
import { redirect } from "next/navigation";
import Link from "next/link";
export default async function TripImportPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; kit?: string }>;
}) {
  const query = await searchParams;
  const userId = await getActionUserId();
  if (!userId) {
    const next = `/dashboard/trips/import${query.source ? `?source=${encodeURIComponent(query.source)}` : query.kit ? `?kit=${encodeURIComponent(query.kit)}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  const context = await getTripPlanContext(userId, query.source, query.kit);
  if (!context.success && context.code === "UNAVAILABLE")
    throw new Error("Could not load your trip review.");
  if (!context.success)
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="font-heading text-2xl font-semibold">
          Trip review unavailable
        </h1>
        <p role="alert" className="text-sm">
          {context.error}
        </p>
        <Link href="/dashboard/trips" className="secondary-button">
          Back to trips
        </Link>
      </div>
    );
  return <TripPlanReview context={context} />;
}
