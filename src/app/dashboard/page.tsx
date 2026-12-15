import { DashboardView } from "@/components/dashboard/DashboardView";
import { redirect } from "next/navigation";
import { getCurrentUser, getAccountProfile } from "@/lib/server-session";
import { prisma } from "@/lib/prisma";
import { getFriends } from "@/lib/services/social";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const now = new Date();
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const tripWhere = {
    participants: { some: { userId: user.id, status: "ACCEPTED" as const } },
  };
  const upcomingWhere = {
    ...tripWhere,
    OR: [
      { endDate: { gte: today } },
      { endDate: null, startDate: { gte: today } },
    ],
  };
  const [profile, gearCount, upcomingTrips, inviteCount, activity, friends] =
    await Promise.all([
      getAccountProfile(user.id),
      prisma.gearItem.count({ where: { userId: user.id } }),
      prisma.trip.findMany({
        where: upcomingWhere,
        include: {
          _count: {
            select: {
              gearList: true,
              participants: { where: { status: "ACCEPTED" } },
            },
          },
        },
        orderBy: { startDate: "asc" },
        take: 3,
      }),
      prisma.participant.count({
        where: { userId: user.id, status: "INVITED" },
      }),
      prisma.notification.findMany({
        where: { userId: user.id },
        select: { id: true, message: true, link: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      getFriends(user.id),
    ]);
  if (!friends.success) throw new Error("Could not load friends");
  return (
    <DashboardView
      name={profile?.fullName?.split(" ")[0] || profile?.username || "explorer"}
      gearCount={gearCount}
      upcomingTrips={upcomingTrips}
      inviteCount={inviteCount}
      activity={activity}
      friends={friends.success ? friends.data : []}
    />
  );
}
