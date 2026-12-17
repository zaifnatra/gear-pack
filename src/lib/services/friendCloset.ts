import { prisma } from "@/lib/prisma";
import { z } from "zod";
import type { Prisma } from '@prisma/client';
const anchor = { id: z.string().uuid(), createdAt: z.string().datetime() };
const legacyCursor = z.object(anchor).strict();
const cursorSchema = z.object({ ...anchor, v: z.literal(1), target: z.string(), viewer: z.string(), query: z.string(), category: z.string() }).strict();
const optionsSchema = z.object({ query: z.string().trim().max(120).optional(), category: z.string().max(100).optional() }).strict();
export type FriendClosetOptions = z.infer<typeof optionsSchema>;
const fail = (error: string, code: 'FORBIDDEN' | 'NOT_FOUND' | 'BAD_REQUEST' | 'UNAVAILABLE') => ({ success: false as const, data: undefined, nextCursor: null, error, code });
/** Every bounded closet page checks access and reads metadata in one snapshot. */
export async function getFriendClosetPage(targetUserId: string, viewerId: string, cursor?: string, options: FriendClosetOptions = {}) {
  const parsed = optionsSchema.safeParse(options);
  if (!parsed.success) return fail('Choose valid closet filters.', 'BAD_REQUEST');
  const query = parsed.data.query || '', category = parsed.data.category || '';
  let after: z.infer<typeof legacyCursor> | undefined;
  try {
    if (cursor) {
      if (cursor.length > 1200 || !/^[\w-]+$/.test(cursor)) throw new Error('Invalid cursor');
      const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
      const modern = cursorSchema.safeParse(value);
      if (modern.success) {
        if (modern.data.target !== targetUserId || modern.data.viewer !== viewerId || modern.data.query !== query || modern.data.category !== category) throw new Error('Wrong cursor');
        after = modern.data;
      } else {
        if (query || category) throw new Error('Legacy cursor requires unfiltered closet');
        after = legacyCursor.parse(value);
      }
    }
  } catch { return fail('Invalid closet cursor.', 'BAD_REQUEST'); }
  try {
    return await prisma.$transaction(async tx => {
      if (await tx.accountDeletionJob.findFirst({ where: { userId: { in: [targetUserId, viewerId] } }, select: { id: true } })) return fail('This closet is unavailable.', 'FORBIDDEN');
      if (!(await tx.user.findUnique({ where: { id: targetUserId }, select: { id: true } }))) return fail('This closet is unavailable.', 'NOT_FOUND');
      if (targetUserId !== viewerId) {
        const edges = await tx.friendship.findMany({ where: { OR: [{ userId: viewerId, friendId: targetUserId }, { userId: targetUserId, friendId: viewerId }] }, select: { status: true } });
        if (!edges.some(edge => edge.status === 'ACCEPTED') || edges.some(edge => edge.status === 'BLOCKED')) return fail('You must be friends to view this closet.', 'FORBIDDEN');
      }
      const searched: Prisma.GearItemWhereInput = { userId: targetUserId, ...(query ? { OR: [{ name: { contains: query, mode: 'insensitive' } }, { brand: { contains: query, mode: 'insensitive' } }, { category: { name: { contains: query, mode: 'insensitive' } } }] } : {}) };
      const matched: Prisma.GearItemWhereInput = { AND: [searched, ...(category ? [{ categoryId: category }] : [])] };
      const groups = await tx.gearItem.groupBy({ by: ['categoryId'], where: searched, _count: { _all: true } });
      const categories = await tx.category.findMany({ where: { id: { in: groups.flatMap(group => group.categoryId ? [group.categoryId] : []) } }, select: { id: true, name: true } });
      const total = await tx.gearItem.count({ where: matched });
      const rows = await tx.gearItem.findMany({ where: { AND: [matched, ...(after ? [{ OR: [{ createdAt: { lt: new Date(after.createdAt) } }, { createdAt: new Date(after.createdAt), id: { lt: after.id } }] }] : [])] }, include: { category: true, marketplaceListing: { select: { status: true } } }, omit: { notes: targetUserId !== viewerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 31 });
      const page = rows.slice(0, 30), last = page.at(-1);
      return { success: true as const, data: page.map(({ marketplaceListing, ...gear }) => ({ ...gear, marketplaceStatus: marketplaceListing?.status ?? null })), total,
        categoryCounts: groups.map(group => ({ id: group.categoryId, name: categories.find(item => item.id === group.categoryId)?.name || 'Uncategorized', count: group._count._all })).sort((a,b) => a.name.localeCompare(b.name)),
        nextCursor: rows.length > 30 && last ? Buffer.from(JSON.stringify({ v: 1, target: targetUserId, viewer: viewerId, query, category, id: last.id, createdAt: last.createdAt.toISOString() })).toString('base64url') : null };
    }, { isolationLevel: 'RepeatableRead' });
  } catch { return fail('Could not load this closet. Try again.', 'UNAVAILABLE'); }
}
