"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, Users } from "lucide-react";
import {
  Sidebar as SidebarPrimitive,
  SidebarBody,
  SidebarLink,
} from "@/components/ui/sidebar";
import { navigation, settingsLink, isNavigationActive } from "./navigation";

export function Sidebar({ preview = false }: { preview?: boolean }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const destination = (href: string) =>
    !preview
      ? href
      : href === "/dashboard"
        ? "#basecamp"
        : href === "/dashboard/gear"
          ? "#gear-preview"
          : href === "/dashboard/trips"
            ? "#upcoming-trips"
            : "#crew-check";
  return (
    <aside className="h-dvh">
      <SidebarPrimitive open={open} setOpen={setOpen}>
        <SidebarBody
          className="justify-between border-r border-emerald-100/60 bg-gradient-to-b from-emerald-50/90 via-white/90 to-emerald-50/50 backdrop-blur-xl dark:border-neutral-800 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-900"
          onFocusCapture={() => setOpen(true)}
          onBlurCapture={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setOpen(false);
          }}
        >
          <div>
            <Link
              href={destination("/dashboard")}
              aria-label="GearPack home"
              className="mb-9 mt-2 flex h-10 items-center gap-3 overflow-hidden px-1.5"
            >
              <Image
                src="/logo-light.svg"
                alt=""
                width={30}
                height={30}
                className="shrink-0 dark:hidden"
              />
              <Image
                src="/logo-dark.svg"
                alt=""
                width={30}
                height={30}
                className="hidden shrink-0 dark:block"
              />
              {open && (
                <span className="whitespace-nowrap font-heading text-xl font-bold text-neutral-900 dark:text-white">
                  GearPack
                </span>
              )}
            </Link>
            <nav aria-label="Dashboard navigation" className="space-y-2">
              {navigation
                .filter(
                  (item) =>
                    !preview || !["Messages", "Friends"].includes(item.label),
                )
                .map(({ label, href, icon: Icon }) => {
                  const active = preview
                    ? href === "/dashboard"
                    : isNavigationActive(pathname, href);
                  return (
                    <SidebarLink
                      key={href}
                      title={label}
                      aria-label={label}
                      aria-current={active ? "page" : undefined}
                      link={{
                        label,
                        href: destination(href),
                        icon: (
                          <Icon
                            size={21}
                            className={`shrink-0 ${active ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-600 dark:text-neutral-300"}`}
                          />
                        ),
                      }}
                      className={
                        active
                          ? "bg-emerald-100/70 dark:bg-emerald-900/30"
                          : "hover:bg-emerald-50 dark:hover:bg-neutral-800"
                      }
                    />
                  );
                })}
              {preview && (
                <SidebarLink
                  aria-label="Crew check"
                  title="Crew check"
                  link={{
                    label: "Crew check",
                    href: "#crew-check",
                    icon: (
                      <Users
                        size={21}
                        className="shrink-0 text-neutral-600 dark:text-neutral-300"
                      />
                    ),
                  }}
                />
              )}
              {!preview && (
                <SidebarLink
                  aria-label="AI Assistant"
                  link={{
                    label: "AI Assistant",
                    href: "?chat=open",
                    icon: (
                      <Bot
                        size={21}
                        className="shrink-0 text-neutral-600 dark:text-neutral-300"
                      />
                    ),
                  }}
                  className="hover:bg-emerald-50 dark:hover:bg-neutral-800"
                />
              )}
            </nav>
          </div>
          <SidebarLink
            aria-label={preview ? "Sign in" : "Settings"}
            aria-current={
              isNavigationActive(pathname, settingsLink.href)
                ? "page"
                : undefined
            }
            link={{
              label: preview ? "Sign in" : "Settings",
              href: preview ? "/login" : settingsLink.href,
              icon: (
                <settingsLink.icon
                  size={21}
                  className="shrink-0 text-neutral-500"
                />
              ),
            }}
            className="hover:bg-emerald-50 dark:hover:bg-neutral-800"
          />
        </SidebarBody>
      </SidebarPrimitive>
    </aside>
  );
}
