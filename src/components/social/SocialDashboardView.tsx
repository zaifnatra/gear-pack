"use client";

import type { Friend, FriendRequest, SentRequest } from "@/types/entities";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserSearch } from "./UserSearch";
import { FriendRequests } from "./FriendRequests";
import { FriendList } from "./FriendList";
import { SentRequests } from "./SentRequests";

interface SocialDashboardViewProps {
  friends: Friend[];
  requests: FriendRequest[];
  sentRequests: SentRequest[];
  userId: string;
  initialView?: "friends" | "requests" | "search";
}

export function SocialDashboardView({
  friends,
  requests,
  sentRequests,
  userId,
  initialView = "friends",
}: SocialDashboardViewProps) {
  const router = useRouter();
  const changeTab = (view: "friends" | "requests" | "search") => {
    setActiveTab(view);
    router.replace(
      view === "friends"
        ? "/dashboard/social"
        : `/dashboard/social?view=${view}`,
      { scroll: false },
    );
  };
  const [activeTab, setActiveTab] = useState<"friends" | "requests" | "search">(
    initialView,
  );
  const views = [
    { id: "friends" as const, label: "Closets", count: friends.length },
    {
      id: "requests" as const,
      label: "Requests",
      count: requests.length + sentRequests.length,
    },
    { id: "search" as const, label: "Find people", count: 0 },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <div>
        <h1 className="font-heading text-3xl font-medium tracking-tight">
          Friends’ closets
        </h1>
        <p className="mt-2 text-sm text-neutral-500">
          Plan with what your crew already owns.
        </p>
      </div>
      <nav
        aria-label="Friends views"
        className="flex gap-5 border-b border-neutral-200 dark:border-neutral-800"
      >
        {views.map((view) => (
          <button
            type="button"
            key={view.id}
            aria-pressed={activeTab === view.id}
            onClick={() => changeTab(view.id)}
            className={`min-h-11 border-b-2 pb-3 text-sm font-medium ${activeTab === view.id ? "border-emerald-700 text-emerald-700 dark:text-emerald-400" : "border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"}`}
          >
            {view.label}
            {view.count > 0 && (
              <span className="ml-2 text-xs font-normal text-neutral-500">
                {view.count}
              </span>
            )}
          </button>
        ))}
      </nav>
      {activeTab === "friends" && (
        <FriendList
          friends={friends}
          onFindFriends={() => changeTab("search")}
        />
      )}
      {activeTab === "requests" && (
        <div className="space-y-8">
          <section aria-labelledby="received-heading">
            <h2 id="received-heading" className="mb-4 text-sm font-medium">
              Received
            </h2>
            <FriendRequests requests={requests} currentUserId={userId} />
          </section>
          <section aria-labelledby="sent-heading">
            <h2 id="sent-heading" className="mb-4 text-sm font-medium">
              Sent
            </h2>
            <SentRequests requests={sentRequests} currentUserId={userId} />
          </section>
        </div>
      )}
      {activeTab === "search" && <UserSearch currentUserId={userId} />}
    </div>
  );
}
