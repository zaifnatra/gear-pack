import { getCurrentUser } from "@/lib/server-session";
import { redirect, notFound } from "next/navigation";
import { getPublicProfile } from "@/lib/services/social";
import { getFriendClosetPage } from "@/lib/services/friendCloset";
import { FriendClosetView } from "@/components/social/FriendClosetView";
import { FriendConnection } from "@/components/social/FriendConnection";
import { SocialAvatar } from "@/components/social/SocialAvatar";
import Link from "next/link";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";

export default async function FriendClosetPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams?: Promise<{ q?: string; category?: string }>;
}) {
  const { userId } = await params;
  const user = await getCurrentUser();
  if (!user)
    redirect(
      `/login?next=${encodeURIComponent(`/dashboard/social/${encodeURIComponent(userId)}/closet`)}`,
    );
  const result = await getPublicProfile(user.id, userId);
  if (!result.success && "code" in result && result.code === "UNAVAILABLE")
    throw new Error("Could not load this profile.");
  if (!result.success || !result.data) notFound();
  const profile = result.data;
  const name = profile.fullName || profile.username;
  const filters = await searchParams || {};
  const gear = await getFriendClosetPage(userId, user.id, undefined, { query: filters.q, category: filters.category });
  if (
    !gear.success &&
    "code" in gear &&
    !["FORBIDDEN", "NOT_FOUND"].includes(String(gear.code))
  )
    throw new Error("Could not load this gear closet");
  if (!gear.success)
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-4 text-center">
        <SocialAvatar
          src={profile.avatarUrl}
          name={name}
          size="2xl"
          className="mb-5"
        />
        <h1 className="font-heading text-3xl font-semibold">{name}</h1>
        <p className="mt-2 text-sm text-neutral-500">@{profile.username}</p>
        {profile.bio && (
          <p className="mt-5 text-sm leading-6 text-neutral-600 dark:text-neutral-300">
            {profile.bio}
          </p>
        )}
        <div className="my-7 w-full">
          <p className="mb-5 text-sm leading-6 text-neutral-500">
            Add {name} as a friend to open their closet.
          </p>
          <FriendConnection
            currentUserId={user.id}
            targetUserId={userId}
            requestId={profile.friendshipId}
            status={profile.friendshipStatus}
          />
        </div>
        {user.id !== userId && (
          <UserSafetyControls key={userId} userId={userId} name={name} />
        )}
        <Link href="/dashboard/social" className="secondary-button">
          Back to friends
        </Link>
      </div>
    );
  const items = gear.data.map((item) => ({
    id: item.id,
    name: item.name,
    brand: item.brand,
    weightGrams: item.weightGrams,
    imageUrl: item.imageUrl,
    condition: item.condition,
    category: item.category
      ? { id: item.category.id, name: item.category.name }
      : null,
    marketplaceStatus: item.marketplaceStatus,
  }));
  return (
    <FriendClosetView
      key={userId}
      viewerId={user.id}
      profile={{
        id: userId,
        username: profile.username,
        fullName: profile.fullName,
        avatarUrl: profile.avatarUrl,
      }}
      items={items}
      nextCursor={gear.nextCursor}
      total={gear.total}
      categoryCounts={gear.categoryCounts}
      initialQuery={filters.q || ''}
      initialCategory={filters.category || ''}
    />
  );
}
