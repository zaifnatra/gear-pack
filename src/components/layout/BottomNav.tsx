"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { mobileNavigation, isNavigationActive } from "./navigation";

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Mobile dashboard navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white pb-safe dark:border-neutral-800 dark:bg-neutral-900 md:hidden"
    >
      <div className="flex h-16 items-center justify-around">
        {mobileNavigation.map(({ label, href, icon: Icon }) => {
          const active = isNavigationActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium ${active ? "text-emerald-800 dark:text-emerald-400" : "text-neutral-500 dark:text-neutral-400"}`}
            >
              <span
                className={`rounded-xl px-3 py-1 ${active ? "bg-emerald-50 dark:bg-emerald-950" : ""}`}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.7} />
              </span>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
