import Image from "next/image";
import Link from "next/link";
import { publicAsset } from "@/lib/public-assets";
import { canOptimizeImage } from "@/lib/images";
import type { BasecampAction, BasecampData } from "@/lib/services/basecamp";

type DashboardViewProps = BasecampData & { name: string };
const labels: Record<BasecampAction["kind"], string> = {
  return_confirmation: "Gear return",
  return_request: "Borrowed gear",
  trip_invite: "Trip invitation",
  owner_approval: "Your gear",
  carrier_acceptance: "Carrying request",
  pickup: "Pickup",
  packing: "Packing",
};
const date = (value: Date) =>
  value.toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function InboxAction({
  action,
  primary = false,
}: {
  action: BasecampAction;
  primary?: boolean;
}) {
  return (
    <Link
      href={action.href}
      className={`block rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 ${primary ? "py-1" : "border-t border-neutral-200 py-4 dark:border-neutral-800"}`}
    >
      <p className="text-xs text-neutral-500">{labels[action.kind]}</p>
      <h3
        className={`${primary ? "mt-2 font-heading text-xl" : "mt-1 text-sm"} break-words font-semibold text-emerald-900 dark:text-emerald-300`}
      >
        {action.title}
      </h3>
      <p className="mt-1 break-words text-sm text-neutral-500">
        {action.detail}
      </p>
    </Link>
  );
}

export function DashboardView({
  name,
  gearCount,
  upcomingTrips,
  friends,
  actions,
  hasMoreActions,
}: DashboardViewProps) {
  const next = upcomingTrips[0];
  const nextImage = next?.imageUrl || publicAsset("/header2.jpg");
  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mb-1 text-xs text-neutral-500">Basecamp</p>
          <h1 className="font-heading text-3xl font-medium tracking-tight">
            See you outside, {name}.
          </h1>
        </div>
        <Link href="/dashboard/trips?create=true" className="secondary-button">
          New trip
        </Link>
      </header>

      <section aria-labelledby="basecamp-closets">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="basecamp-closets" className="text-sm font-medium">
            Your friends’ closets
          </h2>
          <Link
            href="/dashboard/social"
            className="text-xs font-medium text-emerald-800 dark:text-emerald-400"
          >
            All friends
          </Link>
        </div>
        {friends.length ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {friends.map((friend) => (
              <Link
                key={friend.id}
                href={`/dashboard/social/${encodeURIComponent(friend.id)}/closet`}
                className="min-w-0 rounded-lg border border-neutral-200 bg-white p-3 transition-colors hover:border-emerald-700 dark:border-neutral-800 dark:bg-neutral-900"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e8ede4] text-xs font-medium text-[#36523b]"
                  >
                    {friend.avatarUrl ? (
                      <Image
                        src={friend.avatarUrl}
                        alt=""
                        width={32}
                        height={32}
                        unoptimized={!canOptimizeImage(friend.avatarUrl)}
                        className="size-8 object-cover"
                      />
                    ) : (
                      (friend.fullName || friend.username).slice(0, 1)
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {friend.fullName || friend.username}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {friend._count.gearCloset}{" "}
                      {friend._count.gearCloset === 1 ? "item" : "items"}
                    </p>
                  </div>
                </div>
                {friend.gearCloset.length ? (
                  <div className="mt-3 flex gap-1.5" aria-hidden="true">
                    {friend.gearCloset.map((gear) => (
                      <div
                        key={gear.id}
                        className="relative flex h-12 min-w-0 flex-1 items-center justify-center overflow-hidden rounded bg-[#f4f6f0] dark:bg-neutral-800"
                      >
                        {gear.imageUrl ? (
                          <Image
                            src={gear.imageUrl}
                            alt=""
                            fill
                            sizes="70px"
                            unoptimized={!canOptimizeImage(gear.imageUrl)}
                            className="object-contain p-1"
                          />
                        ) : (
                          <span className="truncate px-2 text-[10px] text-neutral-500">
                            {gear.name}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-neutral-500">
                    Nothing listed yet
                  </p>
                )}
              </Link>
            ))}
          </div>
        ) : (
          <Link
            href="/dashboard/social"
            className="block rounded-lg border border-dashed border-neutral-300 p-4 text-sm text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
          >
            Find a friend to see what’s in their closet.
          </Link>
        )}
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,1fr)]">
        <section
          aria-labelledby="basecamp-next-move"
          className="rounded-lg border border-neutral-200 bg-[#f4f6f0] p-5 dark:border-neutral-800 dark:bg-neutral-900 xl:order-2"
        >
          <h2 id="basecamp-next-move" className="mb-5 text-sm font-medium">
            Your next move
          </h2>
          {actions.length ? (
            <>
              <InboxAction action={actions[0]} primary />
              <div className="mt-5">
                {actions.slice(1, 3).map((action) => (
                  <InboxAction key={action.id} action={action} />
                ))}
              </div>
              {actions.length > 3 && (
                <details className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
                  <summary className="cursor-pointer text-sm font-medium">
                    {actions.length - 3} more{" "}
                    {actions.length - 3 === 1 ? "task" : "tasks"}
                  </summary>
                  <div className="mt-3">
                    {actions.slice(3).map((action) => (
                      <InboxAction key={action.id} action={action} />
                    ))}
                  </div>
                </details>
              )}
            </>
          ) : next ? (
            <>
              <h3 className="font-heading text-xl font-semibold">
                Continue your packing plan
              </h3>
              <p className="mt-2 text-sm leading-6 text-neutral-500">
                Open {next.name} to check your crew and listed gear.
              </p>
              <Link
                href={`/dashboard/trips/${encodeURIComponent(next.id)}#trip-packing-list`}
                className="primary-button mt-4"
              >
                Open packing plan
              </Link>
            </>
          ) : (
            <>
              <h3 className="font-heading text-xl font-semibold">
                Start with your crew
              </h3>
              <p className="mt-2 text-sm leading-6 text-neutral-500">
                Find friends and see the gear you could share on your next trip.
              </p>
              <Link href="/dashboard/social" className="primary-button mt-4">
                Browse friends
              </Link>
            </>
          )}
          {hasMoreActions && (
            <p className="mt-4 text-xs leading-5 text-neutral-500">
              More trip tasks may be available.{" "}
              <Link
                href="/dashboard/trips"
                className="font-medium text-emerald-800 underline dark:text-emerald-400"
              >
                Open all trips
              </Link>
            </p>
          )}
        </section>

        <div className="min-w-0 xl:order-1">
          {next ? (
            <Link
              href={`/dashboard/trips/${encodeURIComponent(next.id)}`}
              aria-label={`Open ${next.name}`}
              className="group relative block min-h-[320px] overflow-hidden rounded-lg bg-neutral-800 text-white sm:min-h-[360px]"
            >
              <Image
                src={nextImage}
                alt=""
                fill
                priority
                sizes="(min-width:1280px) 55vw, 100vw"
                unoptimized={!canOptimizeImage(nextImage)}
                className="object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/15" />
              <div className="relative flex min-h-[320px] flex-col justify-between p-5 sm:min-h-[360px] sm:p-6">
                <p className="w-fit rounded bg-black/30 px-2.5 py-1.5 text-xs">
                  Next up · {date(next.startDate)}
                </p>
                <div className="mt-12">
                  <h2 className="break-words font-[Georgia,serif] text-4xl leading-tight tracking-tight sm:text-5xl">
                    {next.name}
                  </h2>
                  <p className="mt-3 text-sm text-white/85">
                    {next.location || "Location to be decided"}
                  </p>
                  <p className="mt-3 text-xs text-white/75">
                    {next._count.participants} joined · {next._count.gearList}{" "}
                    gear entries
                  </p>
                </div>
              </div>
            </Link>
          ) : (
            <div className="relative flex min-h-[320px] items-end overflow-hidden rounded-lg bg-neutral-800 p-6 text-white">
              <Image
                src={nextImage}
                alt=""
                fill
                priority
                sizes="(min-width:1280px) 55vw, 100vw"
                unoptimized={!canOptimizeImage(nextImage)}
                className="object-cover opacity-55"
              />
              <div className="relative">
                <h2 className="font-[Georgia,serif] text-4xl tracking-tight">
                  Where to next?
                </h2>
                <Link
                  href="/dashboard/trips?create=true"
                  className="mt-5 inline-flex rounded-md bg-white px-5 py-3 text-sm font-medium text-neutral-900"
                >
                  Create a trip
                </Link>
              </div>
            </div>
          )}
          {upcomingTrips.length > 1 && (
            <section className="mt-5">
              <h2 className="mb-1 text-sm font-medium">Also on the calendar</h2>
              {upcomingTrips.slice(1).map((trip) => (
                <Link
                  key={trip.id}
                  href={`/dashboard/trips/${encodeURIComponent(trip.id)}`}
                  className="flex items-center justify-between gap-4 border-b border-neutral-200 py-4 dark:border-neutral-800"
                >
                  <div className="min-w-0">
                    <h3 className="break-words text-sm font-medium">
                      {trip.name}
                    </h3>
                    <p className="mt-1 text-xs text-neutral-500">
                      {date(trip.startDate)} ·{" "}
                      {trip.location || "Location to be decided"}
                    </p>
                  </div>
                </Link>
              ))}
            </section>
          )}
        </div>
      </div>
      <Link
        href="/dashboard/gear"
        className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-5 text-sm dark:border-neutral-800"
      >
        <span className="text-neutral-500">
          {gearCount} {gearCount === 1 ? "item" : "items"} in your closet
        </span>
        <span className="font-medium text-emerald-800 dark:text-emerald-400">
          Open your closet
        </span>
      </Link>
    </div>
  );
}
