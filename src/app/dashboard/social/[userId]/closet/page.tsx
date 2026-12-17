import { createClient } from "@/lib/supabase/server";
import { redirect, notFound } from "next/navigation";
import { getPublicProfile, areFriends } from "@/lib/services/social";
import { getGearItems } from "@/app/actions/gear";
import { FriendClosetView } from "@/components/social/FriendClosetView";
import { FriendConnection } from "@/components/social/FriendConnection";
import { SocialAvatar } from "@/components/social/SocialAvatar";
import Link from "next/link";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";
import { prisma } from "@/lib/prisma";

export default async function FriendClosetPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const result = await getPublicProfile(user.id, userId);
  if (!result.success || !result.data) notFound();
  const profile = result.data;
  const name = profile.fullName || profile.username;
  const canView = await areFriends(user.id, userId);
  if (!canView)
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-4 text-center">
        <SocialAvatar
          src={profile.avatarUrl}
          name={name}
          className="mb-5 h-20 w-20"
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
  const gear = await getGearItems(userId);
  if (!gear.success) throw new Error("Could not load this gear closet");
  const gearIds = (gear.data || []).map((item) => item.id);
  const listings = gearIds.length
    ? await prisma.marketplaceListing.findMany({
        where: { sellerId: userId, gearId: { in: gearIds } },
        select: { gearId: true, status: true },
      })
    : [];
  const availability = new Map(
    listings.map((listing) => [listing.gearId, listing.status]),
  );
  const items = (gear.data || []).map((item) => ({
    id: item.id,
    name: item.name,
    brand: item.brand,
    weightGrams: item.weightGrams,
    imageUrl: item.imageUrl,
    condition: item.condition,
    category: item.category
      ? { id: item.category.id, name: item.category.name }
      : null,
    marketplaceStatus: availability.get(item.id) || null,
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
    />
  );
}
