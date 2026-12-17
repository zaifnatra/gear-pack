import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const CANDIDATE_LIMIT = 16;
const ACTION_LIMIT = 6;
const tripFields = {
  id: true,
  name: true,
  organizerId: true,
  startDate: true,
  endDate: true,
} satisfies Prisma.TripSelect;
const gearFields = {
  id: true,
  tripId: true,
  carriedById: true,
  ownerApproval: true,
  carrierAcceptance: true,
  handedOverAt: true,
  returnRequestedAt: true,
  returnedAt: true,
  isPacked: true,
  updatedAt: true,
  gear: {
    select: {
      name: true,
      userId: true,
      condition: true,
      marketplaceListing: { select: { status: true } },
    },
  },
  trip: { select: tripFields },
} satisfies Prisma.TripGearSelect;
const inviteFields = {
  id: true,
  userId: true,
  status: true,
  joinedAt: true,
  trip: { select: tripFields },
} satisfies Prisma.ParticipantSelect;
type GearCandidate = Prisma.TripGearGetPayload<{ select: typeof gearFields }>;
type InviteCandidate = Prisma.ParticipantGetPayload<{
  select: typeof inviteFields;
}>;

export type BasecampAction = {
  id: string;
  kind:
    | "trip_invite"
    | "owner_approval"
    | "carrier_acceptance"
    | "pickup"
    | "return_request"
    | "return_confirmation"
    | "packing";
  title: string;
  detail: string;
  href: string;
  tripId: string;
  tripName: string;
};
const day = (value: Date) =>
  new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
const upcoming = (today: Date): Prisma.TripWhereInput => ({
  OR: [
    { endDate: { gte: today } },
    { endDate: null, startDate: { gte: today } },
  ],
});
const past = (today: Date): Prisma.TripWhereInput => ({
  OR: [{ endDate: { lt: today } }, { endDate: null, startDate: { lt: today } }],
});
const priority: Record<BasecampAction["kind"], number> = {
  return_confirmation: 0,
  return_request: 1,
  trip_invite: 2,
  owner_approval: 3,
  carrier_acceptance: 4,
  pickup: 5,
  packing: 6,
};

/** Project only decisions the current user can review; mutations recheck current access. */
export function projectBasecampActions(
  userId: string,
  input: {
    invites: InviteCandidate[];
    gear: GearCandidate[];
    memberships: { tripId: string; userId: string; status: string }[];
    blockedUserIds: string[];
    inactiveUserIds: string[];
  },
  now = new Date(),
): BasecampAction[] {
  const today = day(now).getTime();
  const joined = new Set(
    input.memberships
      .filter((member) => member.status === "ACCEPTED")
      .map((member) => `${member.tripId}:${member.userId}`),
  );
  const blocked = new Set(input.blockedUserIds);
  const inactive = new Set(input.inactiveUserIds);
  if (inactive.has(userId)) return [];
  const result: (BasecampAction & { sortDate: number })[] = [];
  const ended = (trip: GearCandidate["trip"]) =>
    day(trip.endDate ?? trip.startDate).getTime() < today;
  for (const invite of input.invites) {
    if (
      invite.userId !== userId ||
      invite.status !== "INVITED" ||
      ended(invite.trip) ||
      blocked.has(invite.trip.organizerId) ||
      inactive.has(invite.trip.organizerId)
    )
      continue;
    result.push({
      id: `invite:${invite.id}`,
      kind: "trip_invite",
      title: "Review trip invitation",
      detail: invite.trip.name,
      tripId: invite.trip.id,
      tripName: invite.trip.name,
      href: `/dashboard/trips/${encodeURIComponent(invite.trip.id)}`,
      sortDate: invite.trip.startDate.getTime(),
    });
  }
  for (const row of input.gear) {
    const owner = row.gear.userId,
      carrier = row.carriedById;
    if (
      row.returnedAt ||
      !joined.has(`${row.tripId}:${userId}`) ||
      ![owner, carrier].includes(userId) ||
      [owner, carrier, row.trip.organizerId].some(
        (id) => id && inactive.has(id),
      )
    )
      continue;
    let kind: BasecampAction["kind"] | undefined;
    let title = "";
    // A block cannot prevent the actual parties from settling a recorded physical loan.
    if (row.handedOverAt) {
      if (owner === userId && row.returnRequestedAt) {
        kind = "return_confirmation";
        title = `Confirm ${row.gear.name} is back`;
      } else if (
        carrier === userId &&
        owner !== carrier &&
        !row.returnRequestedAt &&
        ended(row.trip)
      ) {
        kind = "return_request";
        title = `Return ${row.gear.name}`;
      }
    }
    if (!kind) {
      if (
        ended(row.trip) ||
        row.returnRequestedAt ||
        blocked.has(owner) ||
        (!!carrier && blocked.has(carrier)) ||
        !carrier ||
        !joined.has(`${row.tripId}:${owner}`) ||
        !joined.has(`${row.tripId}:${carrier}`) ||
        row.gear.condition === "RETIRED" ||
        row.ownerApproval === "DECLINED" ||
        row.carrierAcceptance === "DECLINED" ||
        (row.gear.marketplaceListing &&
          row.gear.marketplaceListing.status !== "WITHDRAWN")
      )
        continue;
      if (
        !row.handedOverAt &&
        owner === userId &&
        (row.ownerApproval === "PENDING" ||
          (owner === carrier && row.carrierAcceptance === "PENDING"))
      ) {
        kind = "owner_approval";
        title = `Review ${row.gear.name}`;
      } else if (
        !row.handedOverAt &&
        carrier === userId &&
        owner !== carrier &&
        row.carrierAcceptance === "PENDING"
      ) {
        kind = "carrier_acceptance";
        title = `Confirm you’ll carry ${row.gear.name}`;
      } else if (
        row.ownerApproval === "ACCEPTED" &&
        row.carrierAcceptance === "ACCEPTED"
      ) {
        if (!row.handedOverAt && owner === userId && owner !== carrier) {
          kind = "pickup";
          title = `Confirm pickup of ${row.gear.name}`;
        } else if (
          !row.isPacked &&
          carrier === userId &&
          (owner === carrier || !!row.handedOverAt)
        ) {
          kind = "packing";
          title = `Pack ${row.gear.name}`;
        }
      }
    }
    if (kind)
      result.push({
        id: `gear:${row.id}`,
        kind,
        title,
        detail: row.trip.name,
        tripId: row.trip.id,
        tripName: row.trip.name,
        href: `/dashboard/trips/${encodeURIComponent(row.trip.id)}?gear=${encodeURIComponent(row.id)}#trip-gear-${encodeURIComponent(row.id)}`,
        sortDate: row.trip.startDate.getTime(),
      });
  }
  return result
    .sort(
      (a, b) =>
        priority[a.kind] - priority[b.kind] ||
        a.sortDate - b.sortDate ||
        a.id.localeCompare(b.id),
    )
    .map(({ id, kind, title, detail, href, tripId, tripName }) => ({
      id,
      kind,
      title,
      detail,
      href,
      tripId,
      tripName,
    }));
}

export async function getBasecamp(userId: string, now = new Date()) {
  if (!userId) throw new Error("Sign in to open your basecamp.");
  return prisma.$transaction(
    async (tx) => {
      const [caller, deletingCaller] = await Promise.all([
        tx.user.findUnique({ where: { id: userId }, select: { id: true } }),
        tx.accountDeletionJob.findUnique({ where: { userId }, select: { id: true } }),
      ]);
      if (!caller || deletingCaller)
        throw new Error("This account is unavailable.");
      const today = day(now);
      const participant = {
        participants: { some: { userId, status: "ACCEPTED" as const } },
      };
      const [tripIds, friendIds] = await Promise.all([
        tx.$queryRaw<{ id: string }[]>`
          SELECT t.id FROM "Trip" t
          WHERE EXISTS (SELECT 1 FROM "Participant" p
            WHERE p."tripId" = t.id AND p."userId" = ${userId} AND p.status = 'ACCEPTED')
            AND (t."endDate" >= ${today} OR (t."endDate" IS NULL AND t."startDate" >= ${today}))
            AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = t."organizerId")
          ORDER BY t."startDate" ASC, t.id ASC LIMIT 3
        `,
        tx.$queryRaw<{ id: string }[]>`
          SELECT u.id FROM "User" u
          WHERE u.id <> ${userId}
            AND NOT EXISTS (SELECT 1 FROM "AccountDeletionJob" d WHERE d."userId" = u.id)
            AND EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'ACCEPTED'
              AND ((f."userId" = ${userId} AND f."friendId" = u.id)
                OR (f."friendId" = ${userId} AND f."userId" = u.id)))
            AND NOT EXISTS (SELECT 1 FROM "Friendship" f WHERE f.status = 'BLOCKED'
              AND ((f."userId" = ${userId} AND f."friendId" = u.id)
                OR (f."friendId" = ${userId} AND f."userId" = u.id)))
          ORDER BY u."fullName" ASC NULLS LAST, u.username ASC, u.id ASC LIMIT 4
        `,
      ]);
      const [gearCount, upcomingTrips, friends, invites, returns, preparations] =
        await Promise.all([
          tx.gearItem.count({ where: { userId } }),
          tx.trip.findMany({
            where: { id: { in: tripIds.map((row) => row.id) } },
            select: {
              id: true,
              name: true,
              location: true,
              startDate: true,
              imageUrl: true,
              _count: {
                select: {
                  gearList: true,
                  participants: { where: { status: "ACCEPTED" } },
                },
              },
            },
            orderBy: [{ startDate: "asc" }, { id: "asc" }],
            take: 3,
          }),
          tx.user.findMany({
            where: { id: { in: friendIds.map((row) => row.id) } },
            select: {
              id: true,
              fullName: true,
              username: true,
              avatarUrl: true,
              _count: { select: { gearCloset: true } },
              gearCloset: {
                select: { id: true, name: true, imageUrl: true },
                orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
                take: 3,
              },
            },
            orderBy: [{ fullName: "asc" }, { username: "asc" }, { id: "asc" }],
            take: 4,
          }),
          tx.participant.findMany({
            where: { userId, status: "INVITED", trip: upcoming(today) },
            select: inviteFields,
            orderBy: [{ trip: { startDate: "asc" } }, { id: "asc" }],
            take: CANDIDATE_LIMIT,
          }),
          tx.tripGear.findMany({
            where: {
              returnedAt: null,
              handedOverAt: { not: null },
              trip: participant,
              OR: [
                { gear: { userId }, returnRequestedAt: { not: null } },
                { carriedById: userId, returnRequestedAt: null, trip: past(today) },
              ],
            },
            select: gearFields,
            orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
            take: CANDIDATE_LIMIT,
          }),
          tx.tripGear.findMany({
            where: {
              returnedAt: null,
              returnRequestedAt: null,
              trip: { AND: [participant, upcoming(today)] },
              OR: [
                { handedOverAt: null, gear: { userId }, ownerApproval: "PENDING" },
                {
                  handedOverAt: null,
                  carriedById: userId,
                  carrierAcceptance: "PENDING",
                },
                {
                  handedOverAt: null,
                  gear: { userId },
                  carriedById: { not: userId },
                  ownerApproval: "ACCEPTED",
                  carrierAcceptance: "ACCEPTED",
                },
                {
                  carriedById: userId,
                  isPacked: false,
                  ownerApproval: "ACCEPTED",
                  carrierAcceptance: "ACCEPTED",
                },
              ],
            },
            select: gearFields,
            orderBy: [{ trip: { startDate: "asc" } }, { id: "asc" }],
            take: CANDIDATE_LIMIT,
          }),
        ]);
      const gear = [...returns, ...preparations];
      const userIds = [
        ...new Set([
          userId,
          ...friends.map((friend) => friend.id),
          ...invites.map((invite) => invite.trip.organizerId),
          ...gear
            .flatMap((row) => [
              row.gear.userId,
              row.carriedById,
              row.trip.organizerId,
            ])
            .filter((id): id is string => !!id),
        ]),
      ];
      const membershipIds = new Map<string, Set<string>>();
      for (const row of gear) {
        const ids = membershipIds.get(row.tripId) ?? new Set<string>();
        for (const id of [userId, row.gear.userId, row.carriedById])
          if (id) ids.add(id);
        membershipIds.set(row.tripId, ids);
      }
      const [memberships, blocks, deleting] = await Promise.all([
        membershipIds.size
          ? tx.participant.findMany({
              where: {
                OR: [...membershipIds].map(([tripId, ids]) => ({
                  tripId,
                  userId: { in: [...ids] },
                })),
              },
              select: { tripId: true, userId: true, status: true },
              take: [...membershipIds.values()].reduce(
                (sum, ids) => sum + ids.size,
                0,
              ),
            })
          : [],
        tx.friendship.findMany({
          where: {
            status: "BLOCKED",
            OR: [
              { userId, friendId: { in: userIds } },
              { friendId: userId, userId: { in: userIds } },
            ],
          },
          select: { userId: true, friendId: true },
          take: userIds.length * 2,
        }),
        tx.accountDeletionJob.findMany({
          where: {
            userId: { in: userIds },
          },
          select: { userId: true },
          take: userIds.length,
        }),
      ]);
      const blockedUserIds = blocks.map((edge) =>
        edge.userId === userId ? edge.friendId : edge.userId,
      );
      const inactiveUserIds = deleting.map((job) => job.userId);
      const actions = projectBasecampActions(
        userId,
        { invites, gear, memberships, blockedUserIds, inactiveUserIds },
        now,
      );
      return {
        gearCount,
        upcomingTrips,
        friends: friends.filter(
          (friend) =>
            !blockedUserIds.includes(friend.id) &&
            !inactiveUserIds.includes(friend.id),
        ),
        actions: actions.slice(0, ACTION_LIMIT),
        hasMoreActions:
          actions.length > ACTION_LIMIT ||
          [invites, returns, preparations].some(
            (rows) => rows.length === CANDIDATE_LIMIT,
          ),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export type BasecampData = Awaited<ReturnType<typeof getBasecamp>>;
