"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot } from "lucide-react";
import { navigation, settingsLink, isNavigationActive } from "./navigation";

export function Sidebar({ preview = false }: { preview?: boolean }) {
  const pathname = usePathname();
  return (
    <aside className="flex h-dvh w-56 flex-col border-r border-neutral-200/80 bg-[#f4f6f0] p-5 dark:border-neutral-800 dark:bg-neutral-900">
      <Link
        href={preview ? "/try" : "/dashboard"}
        aria-label="GearPack home"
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
      <nav aria-label="Dashboard navigation" className="space-y-1">
        {navigation.map(({ label, href, icon: Icon }) => {
          const active = isNavigationActive(pathname, href);
          return (
            <Link
              key={href}
              href={preview && href !== "/marketplace" ? "/try" : href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm ${active ? "bg-[#e8ede4] font-medium text-[#294332] dark:bg-emerald-950 dark:text-emerald-300" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"}`}
            >
              <Icon size={18} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto space-y-1 border-t border-neutral-200 pt-4 dark:border-neutral-800">
        {!preview && (
          <Link
            href="?chat=open"
            aria-label="AI Assistant"
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            <Bot size={18} />
            PackBot
          </Link>
        )}
        <Link
          href={preview ? "/login" : settingsLink.href}
          aria-label={preview ? "Sign in" : "Settings"}
          aria-current={
            isNavigationActive(pathname, settingsLink.href) ? "page" : undefined
          }
          className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <settingsLink.icon size={18} />
          {preview ? "Sign in" : "Settings"}
        </Link>
      </div>
    </aside>
  );
}
