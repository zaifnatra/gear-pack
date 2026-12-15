import { getCurrentUser, getAccountProfile } from "@/lib/server-session";
import Image from "next/image";
import Link from "next/link";
import { ProfileDropdown } from "./ProfileDropdown";
import { NotificationDropdown } from "./NotificationDropdown";
import { UnreadMessageBadge } from "./UnreadMessageBadge";
import { GlobalSearchTrigger } from "./GlobalSearchTrigger";

export async function AppHeader() {
  const user = await getCurrentUser();
  const userProfile = user ? await getAccountProfile(user.id) : null;

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 border-b border-neutral-200/80 bg-white dark:bg-neutral-900 dark:border-neutral-800">
      <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Logo & Mobile Profile */}
        <div className="flex shrink-0 items-center md:hidden">
          <Link
            href="/dashboard"
            aria-label="GearPack home"
            className="flex items-center gap-2 font-bold text-xl tracking-tight text-emerald-900 dark:text-emerald-400 font-heading"
          >
            <Image
              width={32}
              height={32}
              src="/logo-light.svg"
              alt=""
              className="h-8 w-auto dark:hidden"
            />
            <Image
              width={32}
              height={32}
              src="/logo-dark.svg"
              alt=""
              className="hidden h-8 w-auto dark:block"
            />
          </Link>
        </div>

        {/* Center: Search (Hidden on small mobile, visible on larger screens) */}
        <div className="flex min-w-0 flex-1 items-center justify-end md:justify-start">
          {userProfile && (
            <GlobalSearchTrigger currentUserId={userProfile.id} />
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {userProfile && (
            <NotificationDropdown
              key={userProfile.id}
              userId={userProfile.id}
            />
          )}

          {userProfile && (
            <UnreadMessageBadge key={userProfile.id} userId={userProfile.id} />
          )}
          {!userProfile && (
            <Link
              href="/dashboard/messages"
              className="rounded-full p-2 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 transition-colors dark:hover:bg-neutral-800"
            >
              <span className="sr-only">Messages</span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
              </svg>
            </Link>
          )}

          <ProfileDropdown user={userProfile} />
        </div>
      </div>
    </header>
  );
}
