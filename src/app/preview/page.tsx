import Image from "next/image";
import Link from "next/link";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { Sidebar } from "@/components/layout/Sidebar";
import { CrewCheck } from "@/components/trips/CrewCheck";

export const metadata = {
  title: "Basecamp preview",
  robots: { index: false, follow: false },
};

export default function PreviewPage() {
  const departure = new Date();
  departure.setUTCDate(departure.getUTCDate() + 14);
  const later = new Date(departure);
  later.setUTCDate(later.getUTCDate() + 21);
  const trips = [
    {
      id: "sample-1",
      name: "A weekend in Algonquin",
      location: "Algonquin Provincial Park, Ontario",
      startDate: departure,
      _count: { gearList: 12, participants: 3 },
    },
    {
      id: "sample-2",
      name: "Bruce Trail escape",
      location: "Niagara Escarpment, Ontario",
      startDate: later,
      _count: { gearList: 8, participants: 2 },
    },
  ];
  return (
    <div className="relative flex min-h-dvh bg-neutral-50/50 font-sans dark:bg-neutral-950 md:h-dvh md:overflow-hidden">
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden dark:opacity-10"
        aria-hidden="true"
      >
        <div className="absolute -left-[10%] -top-[10%] h-[40%] w-[40%] rounded-full bg-emerald-100/50 blur-[100px]" />
        <div className="absolute -bottom-[10%] -right-[10%] h-[40%] w-[40%] rounded-full bg-teal-100/40 blur-[100px]" />
      </div>
      <div className="z-20 hidden md:flex">
        <Sidebar preview />
      </div>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-neutral-200/50 bg-white/60 px-5 py-3 backdrop-blur-xl dark:border-neutral-800 dark:bg-neutral-900/60">
          <Link
            href="/"
            className="flex items-center gap-2 font-heading text-xl font-bold"
          >
            <Image
              src="/logo-light.svg"
              alt=""
              width={28}
              height={28}
              className="dark:hidden"
            />
            <Image
              src="/logo-dark.svg"
              alt=""
              width={28}
              height={28}
              className="hidden dark:block"
            />
            GearPack
          </Link>
          <div className="flex items-center gap-4">
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
              Preview · sample data
            </span>
            <Link
              href="/login"
              className="text-sm font-semibold text-emerald-700 dark:text-emerald-400"
            >
              Sign in →
            </Link>
          </div>
        </header>
        <nav
          aria-label="Preview navigation"
          className="flex flex-wrap gap-4 border-b border-neutral-200 bg-white px-5 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-900 md:hidden"
        >
          <a href="#basecamp">Basecamp</a>
          <a href="#upcoming-trips">Trips</a>
          <a href="#gear-preview">Gear closet</a>
          <a href="#crew-check">Crew check</a>
        </nav>
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-7xl space-y-8">
            <DashboardView
              preview
              name="explorer"
              gearCount={12}
              upcomingTrips={trips}
              inviteCount={0}
            />
            <div id="crew-check" className="scroll-mt-6">
              <p className="mb-3 text-xs font-medium text-neutral-500">
                Algonquin crew · sample packing plan
              </p>
              <CrewCheck
                members={[
                  { id: "alex", name: "Alex" },
                  { id: "sam", name: "Sam" },
                  { id: "you", name: "You" },
                ]}
                gear={[
                  {
                    id: "tent",
                    name: "Group tent",
                    weightGrams: 1800,
                    quantity: 1,
                    carriedById: "alex",
                    isShared: true,
                    isPacked: true,
                  },
                  {
                    id: "stove",
                    name: "Stove",
                    weightGrams: 350,
                    quantity: 1,
                    carriedById: "sam",
                    isShared: true,
                    isPacked: false,
                  },
                  {
                    id: "filter",
                    name: "Water filter",
                    ownerId: "former-member",
                    weightGrams: null,
                    quantity: 1,
                    carriedById: null,
                    isShared: true,
                    isPacked: false,
                  },
                  {
                    id: "sleep",
                    name: "Sleeping bag",
                    weightGrams: 850,
                    quantity: 1,
                    carriedById: "you",
                    isShared: false,
                    isPacked: true,
                  },
                ]}
              />
            </div>
            <section id="gear-preview" className="scroll-mt-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading text-xl font-semibold">
                  A look inside your gear closet
                </h2>
                <span className="text-xs text-neutral-500">
                  Sample inventory · read-only
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  {
                    name: "Trail backpack",
                    category: "Packs",
                    weight: "1.2 kg",
                  },
                  {
                    name: "Two-person tent",
                    category: "Shelter",
                    weight: "1.8 kg",
                  },
                  {
                    name: "Down sleeping bag",
                    category: "Sleep system",
                    weight: "850 g",
                  },
                ].map((item) => (
                  <div key={item.name} className="surface p-5">
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {item.category}
                    </p>
                    <h3 className="mt-2 font-heading text-lg font-semibold">
                      {item.name}
                    </h3>
                    <p className="mt-3 text-sm text-neutral-500">
                      {item.weight}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
