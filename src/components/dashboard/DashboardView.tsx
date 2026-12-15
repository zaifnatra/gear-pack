import { publicAsset } from "@/lib/public-assets";
import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";
import { safeRedirectPath } from "@/lib/urls";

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
  friends?: { id: string; fullName: string | null; username: string }[];
  activity?: {
    id: string;
    message: string;
    link: string | null;
    createdAt: Date;
  }[];
};
export function DashboardView({
  name,
  gearCount,
  upcomingTrips,
  inviteCount,
  preview = false,
  activity = [],
  friends = [],
}: DashboardViewProps) {
  const next = upcomingTrips[0];
  const date = (value: Date) =>
    value.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const destination = (path: string) => (preview ? "/try" : path);
  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="mb-1 text-xs text-neutral-500">Your basecamp</p>
          <h1 className="font-heading text-3xl font-medium tracking-tight">
            See you outside, {name}.
          </h1>
        </div>
        <Link
          href={destination("/dashboard/trips?create=true")}
          className="secondary-button"
        >
          <Plus size={16} />
          New trip
        </Link>
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">Your friends’ closets</h2>
          <Link
            href="/dashboard/social"
            className="text-xs text-emerald-800 dark:text-emerald-400"
          >
            All friends
          </Link>
        </div>
        {friends.length ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {friends.slice(0, 4).map((friend) => (
              <Link
                key={friend.id}
                href={`/dashboard/social/${friend.id}/closet`}
                className="flex items-center gap-3 rounded-md border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#e8ede4] text-xs font-medium text-[#36523b]">
                  {(friend.fullName || friend.username)[0]}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {friend.fullName || friend.username}
                  </span>
                  <span className="mt-1 block text-xs text-neutral-500">
                    Open closet
                  </span>
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <Link
            href="/dashboard/social"
            className="inline-block text-sm text-neutral-500"
          >
            Add a friend to see their gear.
          </Link>
        )}
      </section>
      {inviteCount > 0 && (
        <Link
          href={destination("/dashboard/trips")}
          className="flex items-center justify-between gap-3 border-b border-neutral-200 pb-4 text-sm text-emerald-800 dark:border-neutral-800 dark:text-emerald-400"
        >
          <span>
            {inviteCount} trip invitation{inviteCount === 1 ? "" : "s"} to
            review
          </span>
        </Link>
      )}
      <div className="grid gap-8 xl:grid-cols-[1fr_280px]">
        <div>
          {next ? (
            <Link
              href={destination(`/dashboard/trips/${next.id}`)}
              aria-label="Open packing plan"
              className="group relative block h-[300px] overflow-hidden rounded-lg bg-neutral-800 text-white sm:h-[360px]"
            >
              <Image
                src={publicAsset("/header2.jpg")}
                alt=""
                fill
                priority
                sizes="(min-width:1280px) 60vw, 100vw"
                className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/10" />
              <div className="absolute inset-x-6 top-6 flex items-center justify-between text-xs">
                <span className="rounded bg-black/20 px-2.5 py-1.5">
                  Next up · {date(next.startDate)}
                </span>
                <span>
                  {next._count.participants} joined · {next._count.gearList}{" "}
                  gear entries
                </span>
              </div>
              <div className="absolute inset-x-6 bottom-6">
                <h2 className="break-words font-[Georgia,serif] text-4xl tracking-tight sm:text-5xl">
                  {next.name}
                </h2>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-sm text-white/85">
                    {next.location || "Location to be decided"}
                  </span>
                </div>
              </div>
            </Link>
          ) : (
            <div className="relative flex min-h-72 items-end overflow-hidden rounded-lg bg-neutral-800 p-6 text-white">
              <Image
                src={publicAsset("/header2.jpg")}
                alt=""
                fill
                priority
                sizes="70vw"
                className="object-cover opacity-55"
              />
              <div className="relative">
                <h2 className="font-[Georgia,serif] text-4xl tracking-tight">
                  Where to next?
                </h2>
                <Link
                  href={destination("/dashboard/trips?create=true")}
                  className="mt-5 inline-flex items-center gap-6 rounded-md bg-white px-5 py-3 text-sm font-medium text-neutral-900"
                >
                  Create a trip
                </Link>
              </div>
            </div>
          )}
          {upcomingTrips.length > 1 && (
            <section className="mt-7">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium">Also on the calendar</h2>
                <Link
                  href={destination("/dashboard/trips")}
                  className="text-xs text-neutral-500"
                >
                  All trips
                </Link>
              </div>
              {upcomingTrips.slice(1).map((trip) => (
                <Link
                  key={trip.id}
                  href={destination(`/dashboard/trips/${trip.id}`)}
                  className="flex items-center justify-between gap-4 border-b border-neutral-200 py-4 dark:border-neutral-800"
                >
                  <span>
                    <span className="block text-sm font-medium">
                      {trip.name}
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      {date(trip.startDate)} ·{" "}
                      {trip.location || "Location to be decided"}
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          )}
          <Link
            href={destination("/dashboard/gear")}
            className="mt-6 flex items-center justify-between border-t border-neutral-200 pt-5 text-sm dark:border-neutral-800"
          >
            <span className="text-neutral-500">
              {gearCount} items in your closet
            </span>
            <span className="text-emerald-800 dark:text-emerald-400">
              Open gear closet
            </span>
          </Link>
        </div>
        <aside>
          <h2 className="mb-5 text-sm font-medium">Recent activity</h2>
          {activity.length ? (
            <ul className="space-y-5">
              {activity.map((item) => (
                <li key={item.id}>
                  <Link
                    href={safeRedirectPath(item.link, "/dashboard")}
                    className="block text-sm leading-6 hover:text-emerald-700"
                  >
                    {item.message}
                  </Link>
                  <p className="mt-1 text-xs text-neutral-400">
                    {date(item.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm leading-6 text-neutral-500">
              Trip invites and crew updates will appear here.
            </p>
          )}
          <Link
            href={destination("/dashboard/messages")}
            className="mt-7 flex items-center justify-between border-t border-neutral-200 pt-5 text-sm text-emerald-800 dark:border-neutral-800 dark:text-emerald-400"
          >
            Open messages
          </Link>
        </aside>
      </div>
    </div>
  );
}
