import { Prisma } from "@prisma/client";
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
    return await prisma.$transaction(async (tx) => {
      const [deletion, actor] = await Promise.all([
        tx.accountDeletionJob.findUnique({ where: { userId: currentUserId }, select: { id: true } }),
        tx.user.findUnique({ where: { id: currentUserId }, select: { id: true } }),
      ]);
      if (deletion || !actor)
        return { success: false, error: "This account is unavailable.", code: "FORBIDDEN" as const };
      const [users, trips, gear] = await Promise.all([
        tx.$queryRaw<{ id: string; username: string; fullName: string | null; avatarUrl: string | null }[]>(Prisma.sql`
          SELECT u.id, u.username, u."fullName", u."avatarUrl" FROM "User" u
          WHERE u.id <> ${currentUserId}
            AND (position(lower(${query}) in lower(u.username)) > 0
              OR position(lower(${query}) in lower(coalesce(u."fullName", ''))) > 0)
            AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = u.id)
            AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
              AND ((f."userId" = u.id AND f."friendId" = ${currentUserId})
                OR (f."friendId" = u.id AND f."userId" = ${currentUserId})))
          ORDER BY u.username ASC, u.id ASC LIMIT 5`),
        tx.$queryRaw<{ id: string; name: string; location: string | null }[]>(Prisma.sql`
          SELECT t.id, t.name, t.location FROM "Trip" t
          WHERE position(lower(${query}) in lower(t.name)) > 0
            AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")
            AND (t."organizerId" = ${currentUserId}
              OR EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = t.id
                AND p."userId" = ${currentUserId} AND p.status IN ('ACCEPTED', 'INVITED'))
              OR (NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
                AND ((f."userId" = t."organizerId" AND f."friendId" = ${currentUserId})
                  OR (f."friendId" = t."organizerId" AND f."userId" = ${currentUserId})))
                AND (t.visibility = 'PUBLIC' OR (t.visibility = 'FRIENDS_ONLY'
                  AND EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'ACCEPTED'
                    AND ((f."userId" = t."organizerId" AND f."friendId" = ${currentUserId})
                      OR (f."friendId" = t."organizerId" AND f."userId" = ${currentUserId})))))))
          ORDER BY t.name ASC, t.id ASC LIMIT 5`),
        tx.gearItem.findMany({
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

      const results: SearchResult[] = [
        ...gear.map((item) => ({
          type: "gear" as const,
          id: item.id,
          title: item.name,
          subtitle: item.brand,
          image: item.imageUrl,
          url: "/dashboard/gear",
        })),
        ...users.map((u) => ({
          type: "user" as const,
          id: u.id,
          title: u.fullName || u.username,
          subtitle: `@${u.username}`,
          image: u.avatarUrl,
          url: `/dashboard/social/${u.id}/closet`,
        })),
        ...trips.map((t) => ({
          type: "trip" as const,
          id: t.id,
          title: t.name,
          subtitle: t.location,
          image: null,
          url: `/dashboard/trips/${t.id}`,
        })),
      ];

      return { success: true, results };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  } catch (error) {
    console.error("Search failed:", error);
    return { success: false, error: "Search failed" };
  }
}
