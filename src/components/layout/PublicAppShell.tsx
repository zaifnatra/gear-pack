import Image from "next/image";
import Link from "next/link";
import {
  Backpack,
  Compass,
  Map,
  MessageCircle,
  Store,
  Users,
} from "lucide-react";
const sections = [
  { name: "Basecamp", href: "/try", icon: Compass },
  { name: "Friends", href: "/try?view=friends", icon: Users },
  { name: "Trips", href: "/try?view=trips", icon: Map },
  { name: "Gear closet", href: "/try?view=gear", icon: Backpack },
  { name: "Messages", href: "/try?view=messages", icon: MessageCircle },
  { name: "Used gear", href: "/marketplace", icon: Store },
];
export function PublicAppShell({
  children,
  active,
  context,
  signedIn = false,
}: {
  children: React.ReactNode;
  active: string;
  context: string;
  signedIn?: boolean | null;
}) {
  const destination = (name: string, href: string) =>
    signedIn && name !== "Used gear"
      ? {
          Basecamp: "/dashboard",
          Trips: "/dashboard/trips",
          "Gear closet": "/dashboard/gear",
          Messages: "/dashboard/messages",
          Friends: "/dashboard/social",
        }[name] || href
      : href;
  return (
    <div className="flex min-h-dvh bg-[#fafbf8] text-neutral-800 dark:bg-neutral-950 dark:text-neutral-200 md:h-dvh md:overflow-hidden">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-neutral-200/80 bg-[#f4f6f0] p-5 dark:border-neutral-800 dark:bg-neutral-900 md:flex">
        <Link
          href={signedIn ? "/dashboard" : "/try"}
          className="mb-12 mt-1 flex items-center gap-2.5 font-heading text-xl font-semibold"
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
        <nav aria-label="App navigation" className="space-y-1">
          {sections.map(({ name, href, icon: Icon }) => (
            <Link
              key={name}
              href={destination(name, href)}
              aria-current={active === name ? "page" : undefined}
              className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm ${active === name ? "bg-[#e8ede4] font-medium text-[#294332] dark:bg-emerald-950 dark:text-emerald-300" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"}`}
            >
              <Icon size={18} />
              {name}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t border-neutral-200 pt-5 dark:border-neutral-800">
          <Link
            href={signedIn ? "/dashboard/marketplace" : "/try?view=friends"}
            className="text-sm text-[#36523b] dark:text-emerald-400"
          >
            {signedIn ? "My listings" : "Browse friends’ closets"}
          </Link>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/80 bg-white px-5 dark:border-neutral-800 dark:bg-neutral-900 lg:px-9">
          <div className="flex items-center gap-3 text-sm">
            <Link
              href={signedIn ? "/dashboard" : "/try"}
              className="font-heading text-lg font-semibold md:hidden"
            >
              GearPack
            </Link>
            <span className="text-neutral-500">{context}</span>
          </div>
          <Link
            href={signedIn !== false ? "/dashboard" : "/login"}
            className="text-sm font-medium text-[#36523b] dark:text-emerald-400"
          >
            {signedIn === null ? "Account" : signedIn ? "Basecamp" : "Sign in"}
          </Link>
        </header>
        <main className="flex-1 overflow-y-auto px-5 pb-24 pt-7 md:pb-10 lg:px-9 lg:pt-9">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
        <nav
          aria-label="Mobile app navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-neutral-200 bg-white pb-safe dark:border-neutral-800 dark:bg-neutral-900 md:hidden"
        >
          {sections
            .filter((item) => item.name !== "Used gear")
            .map(({ name, href, icon: Icon }) => (
              <Link
                key={name}
                href={destination(name, href)}
                aria-current={active === name ? "page" : undefined}
                className={`flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] ${active === name ? "text-emerald-800 dark:text-emerald-400" : "text-neutral-500"}`}
              >
                <Icon size={18} />
                {name}
              </Link>
            ))}
        </nav>
      </div>
    </div>
  );
}
