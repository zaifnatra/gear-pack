"use client";

import Image from "next/image";
import { publicAsset } from "@/lib/public-assets";
import { closetGear } from "@/lib/demo-closets";

type Trip = {
  id: string;
  name: string;
  location: string;
  date: string;
  image: string;
  crew: string;
};
type Gear = { id: string; name: string; carrier: string; packed: boolean };

export function DemoBasecamp({
  gear,
  customTrip,
  customGear,
  trips,
  activity,
  openTrip,
  openCloset,
  openChat,
  claimFilter,
}: {
  gear: Gear[];
  customTrip: Trip | null;
  customGear: Gear[];
  trips: Trip[];
  activity: { person: string; text: string; time: string }[];
  openTrip: (id?: string) => void;
  openCloset: (name: string) => void;
  openChat: () => void;
  claimFilter: () => void;
}) {
  const featured = customTrip || trips[0];
  const featuredGear = customTrip ? customGear : gear;
  const packed = featuredGear.filter((item) => item.packed).length;
  const filter = gear.find((item) => item.id === "filter");
  const mineToPack = gear.filter(
    (item) => item.carrier === "You" && !item.packed,
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="demo-closets-title">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="demo-closets-title" className="text-sm font-medium">
            Your friends’ closets
          </h2>
          <span className="text-xs text-neutral-500">
            Start with what your crew owns
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {["Alex", "Sam"].map((name) => (
            <button
              key={name}
              onClick={() => openCloset(name)}
              aria-label={`Open ${name}'s closet`}
              className="group rounded-xl border border-neutral-200 bg-white p-3 text-left transition-colors hover:border-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 dark:border-neutral-800 dark:bg-neutral-900 sm:p-4"
            >
              <span className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#e8ede4] text-sm font-medium text-[#36523b]">
                  {name[0]}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{name}</span>
                  <span className="text-xs text-neutral-500">
                    {closetGear.filter((item) => item.owner === name).length}{" "}
                    items
                  </span>
                </span>
                <span className="ml-auto hidden text-xs text-emerald-800 dark:text-emerald-400 sm:block">
                  Open closet
                </span>
              </span>
              <span className="mt-4 grid grid-cols-3 gap-2" aria-hidden="true">
                {closetGear
                  .filter((item) => item.owner === name)
                  .map((item) => (
                    <span
                      key={item.id}
                      className="relative block aspect-[1.3] overflow-hidden rounded-lg bg-[#f5f6f2] dark:bg-neutral-800"
                    >
                      <Image
                        src={publicAsset(item.image)}
                        alt=""
                        fill
                        sizes="(min-width:768px) 120px, 60px"
                        className="object-contain p-2 mix-blend-multiply dark:mix-blend-normal"
                      />
                    </span>
                  ))}
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0" aria-label="Your next trip">
          <button
            onClick={() => openTrip(featured.id)}
            aria-label={`Open ${featured.name}`}
            className="group relative block h-72 w-full overflow-hidden rounded-xl bg-neutral-800 text-left text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 sm:h-[350px]"
          >
            <Image
              src={publicAsset(featured.image)}
              alt="Mountains and an open trail"
              fill
              priority
              sizes="(min-width:1280px) 55vw, 100vw"
              className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.02]"
            />
            <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/20" />
            <span className="absolute inset-x-5 top-5 flex flex-wrap items-center justify-between gap-2 text-xs sm:inset-x-7 sm:top-7">
              <span className="rounded-full bg-black/30 px-3 py-1.5">
                {customTrip ? "Your demo trip" : "Next up"} · {featured.date}
              </span>
              <span>{featured.crew}</span>
            </span>
            <span className="absolute inset-x-5 bottom-6 sm:inset-x-7 sm:bottom-7">
              <span className="block text-xs text-white/80">
                {featured.location}
              </span>
              <span className="mt-3 block break-words font-[Georgia,serif] text-4xl leading-tight tracking-tight sm:text-5xl">
                {featured.name}
              </span>
              <span className="mt-5 inline-block border-b border-white/60 pb-1 text-sm">
                Open trip
              </span>
            </span>
          </button>
          <div className="mt-4 flex items-center justify-between gap-4 text-xs text-neutral-500">
            <span>
              {packed} of {featuredGear.length} listed items packed
            </span>
            <span>Demo plan</span>
          </div>
          <div
            role="progressbar"
            aria-label="Listed gear packed"
            aria-valuemin={0}
            aria-valuemax={featuredGear.length || 1}
            aria-valuenow={packed}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
          >
            <div
              className="h-full rounded-full bg-[#45664c] transition-all"
              style={{
                width: `${featuredGear.length ? (packed / featuredGear.length) * 100 : 0}%`,
              }}
            />
          </div>
        </section>

        <aside className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 sm:p-6">
          <p className="text-xs text-neutral-500">Alpine weekend</p>
          <h2 className="mt-2 font-heading text-xl font-medium">
            Your next move
          </h2>
          {!filter?.carrier ? (
            <>
              <p className="mt-5 text-sm leading-6">
                Who’s bringing the water filter?
              </p>
              <p className="mt-2 text-xs leading-5 text-neutral-500">
                Sam has one in their closet. Try taking it on the demo trip.
              </p>
              <button
                onClick={claimFilter}
                className="primary-button mt-5 w-full"
              >
                I’ll bring it
              </button>
            </>
          ) : mineToPack.length ? (
            <>
              <p className="mt-5 text-sm leading-6">
                {mineToPack.length} {mineToPack.length === 1 ? "item" : "items"}{" "}
                in your share still to pack.
              </p>
              <p className="mt-2 text-xs leading-5 text-neutral-500">
                {mineToPack.map((item) => item.name).join(" · ")}
              </p>
              <button
                onClick={() => openTrip("algonquin")}
                className="primary-button mt-5 w-full"
              >
                Pack my gear
              </button>
            </>
          ) : (
            <>
              <p className="mt-5 text-sm leading-6">
                Your listed gear is packed.
              </p>
              <p className="mt-2 text-xs leading-5 text-neutral-500">
                Check in with the crew before heading out.
              </p>
              <button
                onClick={openChat}
                className="secondary-button mt-5 w-full"
              >
                Open crew chat
              </button>
            </>
          )}
          <div className="mt-6 border-t border-neutral-100 pt-5 dark:border-neutral-800">
            <p className="text-xs leading-5 text-neutral-500">
              This is a sample crew. Explore freely, then bring your own
              friends.
            </p>
          </div>
          {customTrip && (
            <button
              onClick={() => openTrip("custom")}
              className="mt-4 min-h-11 text-left text-sm font-medium text-emerald-800 dark:text-emerald-400"
            >
              Continue your demo trip
            </button>
          )}
        </aside>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-sm font-medium">Also on the calendar</h2>
          {trips
            .filter((trip) => trip.id !== featured.id)
            .map((trip) => (
              <button
                key={trip.id}
                onClick={() => openTrip(trip.id)}
                className="flex min-h-24 w-full items-center gap-4 border-b border-neutral-200 py-4 text-left dark:border-neutral-800"
              >
                <span className="relative size-16 shrink-0 overflow-hidden rounded-lg">
                  <Image
                    src={publicAsset(trip.image)}
                    alt=""
                    fill
                    sizes="64px"
                    className="object-cover"
                  />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{trip.name}</span>
                  <span className="mt-1 block text-xs text-neutral-500">
                    {trip.date} · {trip.crew}
                  </span>
                </span>
              </button>
            ))}
        </section>
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium">Crew activity</h2>
            <span className="text-xs text-neutral-500">Sample</span>
          </div>
          <ul className="space-y-4">
            {activity.slice(0, 3).map((item, index) => (
              <li key={`${item.person}-${index}`} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#e8ede4] text-xs text-[#36523b]"
                >
                  {item.person[0]}
                </span>
                <div>
                  <p className="text-sm leading-6">
                    <span className="font-medium">{item.person}</span>{" "}
                    {item.text}
                  </p>
                  <p className="text-xs text-neutral-500">{item.time}</p>
                </div>
              </li>
            ))}
          </ul>
          {(!filter?.carrier || mineToPack.length > 0) && (
            <button
              onClick={openChat}
              className="mt-4 min-h-11 text-sm font-medium text-emerald-800 dark:text-emerald-400"
            >
              Open crew chat
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
