import { publicAsset } from "@/lib/public-assets";
import { PageBanner } from "@/components/layout/PageBanner";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";

type UpcomingTrip = {
  id: string;
  name: string;
  location: string | null;
  startDate: Date;
  _count: { gearList: number; participants: number };
};
type DashboardViewProps = {
  name: string;
  gearCount: number;
  upcomingTrips: UpcomingTrip[];
  inviteCount: number;
  preview?: boolean;
};

export function DashboardView({
  name,
  gearCount,
  upcomingTrips,
  inviteCount,
  preview = false,
}: DashboardViewProps) {
  const NavigationLink = preview ? "a" : Link;
  const nextTrip = upcomingTrips[0];
  const destination = (href: string) =>
    !preview
      ? href
      : href.startsWith("/dashboard/trips/")
        ? "#crew-check"
        : href.startsWith("/dashboard/trips")
          ? "#upcoming-trips"
          : "#gear-preview";
  const date = (value: Date) =>
    value.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <div
      id={preview ? "basecamp" : undefined}
      className="space-y-6 scroll-mt-6"
    >
      <PageBanner
        title={`Welcome back, ${name}.`}
        description={
          nextTrip
            ? `Next trip: ${nextTrip.name} · ${date(nextTrip.startDate)}`
            : "Start with a trip. Add your gear and invite your crew."
        }
        image={publicAsset("/header1.jpg")}
      >
        <NavigationLink
          href={destination(
            nextTrip
              ? `/dashboard/trips/${nextTrip.id}`
              : "/dashboard/trips?create=true",
          )}
          className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-100"
        >
          {nextTrip ? "Open packing plan" : "Create a trip"}
          <ArrowRight size={16} />
        </NavigationLink>
      </PageBanner>
      {inviteCount > 0 && (
        <NavigationLink
          href={destination("/dashboard/trips")}
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          <span>
            {inviteCount} trip invitation{inviteCount === 1 ? "" : "s"} to
            review
          </span>
          <ArrowRight size={18} />
        </NavigationLink>
      )}
      <section id="upcoming-trips" className="scroll-mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-xl font-semibold">
            Your next trips
          </h2>
          <NavigationLink
            href={destination("/dashboard/trips")}
            className="text-sm font-medium text-emerald-700 dark:text-emerald-400"
          >
            View all trips →
          </NavigationLink>
        </div>
        {upcomingTrips.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {upcomingTrips.map((trip) => (
              <NavigationLink
                key={trip.id}
                href={destination(`/dashboard/trips/${trip.id}`)}
                className="surface p-5 hover:border-emerald-300"
              >
                <p className="flex items-center gap-2 text-xs text-neutral-500">
                  <CalendarDays size={14} />
                  {date(trip.startDate)}
                </p>
                <h3 className="mt-3 break-words font-heading text-lg font-semibold">
                  {trip.name}
                </h3>
                <p className="mt-2 flex items-start gap-1.5 text-sm text-neutral-500">
                  <MapPin size={14} className="mt-0.5 shrink-0" />
                  {trip.location || "Location to be decided"}
                </p>
                <p className="mt-4 text-xs text-neutral-500">
                  {trip._count.participants} joined · {trip._count.gearList}{" "}
                  gear entries
                </p>
              </NavigationLink>
            ))}
          </div>
        ) : (
          <p className="surface p-6 text-sm text-neutral-500">
            No upcoming trips. You can start a packing plan before your whole
            crew joins.
          </p>
        )}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-5 text-sm dark:border-neutral-800">
        <p className="text-neutral-500">
          {gearCount
            ? `${gearCount} items in your closet, ready to use in a trip.`
            : "Add only the gear you need for your next trip."}
        </p>
        <NavigationLink
          href={destination("/dashboard/gear")}
          className="font-medium text-emerald-700 dark:text-emerald-400"
        >
          Open gear closet →
        </NavigationLink>
      </div>
    </div>
  );
}
