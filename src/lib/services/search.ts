import { visibleTripsWhere } from "./tripAccess";
import { prisma } from "@/lib/prisma";

export type SearchResult = {
  type: "user" | "trip" | "gear";
  id: string;
  title: string;
  subtitle: string | null;
  image: string | null;
  url: string;
};

export async function searchGlobal(
  query: string,
  currentUserId: string,
): Promise<{
  success: boolean;
  results?: SearchResult[];
  error?: string;
  code?: "FORBIDDEN";
}> {
  query = query.trim();
  if (!query || query.length < 2) {
    return { success: true, results: [] };
  }

  try {
    if (
      await prisma.accountDeletionJob.findUnique({
        where: { userId: currentUserId },
        select: { id: true },
      })
    )
      return {
        success: false,
        error: "This account is being removed.",
        code: "FORBIDDEN" as const,
      };
    const visibleTrips = visibleTripsWhere(currentUserId);
    const [users, trips, gear] = await Promise.all([
      // Search Users
      prisma.user.findMany({
        where: {
          OR: [
            { username: { contains: query, mode: "insensitive" } },
            { fullName: { contains: query, mode: "insensitive" } },
          ],
          NOT: { id: currentUserId },
          AND: [
            {
              NOT: {
                sentRequests: {
                  some: { friendId: currentUserId, status: "BLOCKED" },
                },
              },
            },
            {
              NOT: {
                receivedRequests: {
                  some: { userId: currentUserId, status: "BLOCKED" },
                },
              },
            },
          ],
        },
        take: 5,
        orderBy: [{ username: "asc" }, { id: "asc" }],
        select: { id: true, username: true, fullName: true, avatarUrl: true },
      }),
      // Search Trips (Public or Friend's)
      prisma.trip.findMany({
        where: {
          name: { contains: query, mode: "insensitive" },
          AND: [visibleTrips],
        },
        take: 5,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          location: true,
          type: true,
          organizerId: true,
        },
      }),
      prisma.gearItem.findMany({
        where: {
          userId: currentUserId,
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { brand: { contains: query, mode: "insensitive" } },
          ],
        },
        take: 5,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, brand: true, imageUrl: true },
      }),
    ]);

    const candidateIds = [
      ...new Set([
        ...users.map((user) => user.id),
        ...trips.map((trip) => trip.organizerId),
      ]),
    ];
    const deleting = candidateIds.length
      ? await prisma.accountDeletionJob.findMany({
          where: { userId: { in: candidateIds } },
          select: { userId: true },
        })
      : [];
    const hidden = new Set(deleting.map((job) => job.userId));

    const results: SearchResult[] = [
      ...gear.map((item) => ({
        type: "gear" as const,
        id: item.id,
        title: item.name,
        subtitle: item.brand,
        image: item.imageUrl,
        url: "/dashboard/gear",
      })),
      ...users
        .filter((user) => !hidden.has(user.id))
        .map((u) => ({
          type: "user" as const,
          id: u.id,
          title: u.fullName || u.username,
          subtitle: `@${u.username}`,
          image: u.avatarUrl,
          url: `/dashboard/social/${u.id}/closet`,
        })),
      ...trips
        .filter((trip) => !hidden.has(trip.organizerId))
        .map((t) => ({
          type: "trip" as const,
          id: t.id,
          title: t.name,
          subtitle: t.location,
          image: null,
          url: `/dashboard/trips/${t.id}`,
        })),
    ];

    return { success: true, results };
  } catch (error) {
    console.error("Search failed:", error);
    return { success: false, error: "Search failed" };
  }
}
