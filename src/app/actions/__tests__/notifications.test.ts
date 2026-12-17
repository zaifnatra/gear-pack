import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  createNotification,
  getNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
} from "@/lib/services/notifications";
import { deleteTrip } from "@/lib/services/trips";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";

describe("notifications actions", () => {
  let user: Awaited<ReturnType<typeof createTestUser>>;

  beforeEach(async () => {
    await cleanDatabase();
    user = await createTestUser();
  });

  afterAll(async () => {
    await cleanDatabase();
  });

  it("creates a notification for the user", async () => {
    const result = await createNotification(
      user.id,
      "SYSTEM",
      "Welcome to gear-pack!",
      "/dashboard",
    );
    expect(result.success).toBe(true);

    const notifications = await prisma.notification.findMany({
      where: { userId: user.id },
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0].message).toBe("Welcome to gear-pack!");
    expect(notifications[0].isRead).toBe(false);
  });

  it("markAsRead sets isRead to true", async () => {
    await createNotification(user.id, "SYSTEM", "Test notification");
    const notification = await prisma.notification.findFirst({
      where: { userId: user.id },
    });

    const result = await markAsRead(notification!.id, user.id);
    expect(result.success).toBe(true);

    const updated = await prisma.notification.findUnique({
      where: { id: notification!.id },
    });
    expect(updated?.isRead).toBe(true);
  });

  it("markAllAsRead marks every unread notification as read", async () => {
    await createNotification(user.id, "SYSTEM", "First");
    await createNotification(user.id, "SYSTEM", "Second");

    const countBefore = await getUnreadCount(user.id);
    expect(countBefore.count).toBe(2);

    await markAllAsRead(user.id);

    const countAfter = await getUnreadCount(user.id);
    expect(countAfter.count).toBe(0);
  });

  it("getNotifications returns notifications ordered by newest first", async () => {
    await createNotification(user.id, "SYSTEM", "First");
    await createNotification(user.id, "FRIEND_REQUEST", "Second");

    const result = await getNotifications(user.id);
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(2);
    expect(result.data![0].message).toBe("Second");
  });

  it("pages tied notifications unread first without leaking another account's cursor", async () => {
    const timestamp = new Date('2027-01-01T00:00:00Z');
    await prisma.notification.createMany({ data: Array.from({ length: 45 }, (_, i) => ({
      userId: user.id, type: 'SYSTEM' as const, message: `Notice ${i}`, isRead: i >= 25, createdAt: timestamp,
    })) });
    const expected = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: [{ isRead: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }] });
    const first = await getNotifications(user.id);
    expect(first.data).toHaveLength(20);
    expect(first.count).toBe(25);
    const second = await getNotifications(user.id, { cursor: first.nextCursor! });
    const third = await getNotifications(user.id, { cursor: second.nextCursor! });
    expect([...first.data!, ...second.data!, ...third.data!].map(note => note.id)).toEqual(expected.map(note => note.id));
    expect(third.nextCursor).toBeNull();
    const other = await createTestUser();
    expect(await getNotifications(other.id, { cursor: first.nextCursor! })).toMatchObject({ success: false, code: 'BAD_REQUEST' });
    expect(await getNotifications(user.id, { limit: 51 })).toMatchObject({ success: false, code: 'BAD_REQUEST' });
    expect(await getNotifications(user.id, { cursor: 'malformed' })).toMatchObject({ success: false, code: 'BAD_REQUEST' });
  });
  it("rejects a cursor whose anchor was read or removed", async () => {
    await prisma.notification.createMany({ data: Array.from({ length: 3 }, (_, i) => ({ userId: user.id, type: 'SYSTEM' as const, message: `Notice ${i}` })) });
    const first = await getNotifications(user.id, { limit: 1 });
    await markAsRead(first.data![0].id, user.id);
    expect(await getNotifications(user.id, { cursor: first.nextCursor! })).toMatchObject({ success: false, code: 'CONFLICT' });
    const fresh = await getNotifications(user.id, { limit: 1 });
    await prisma.notification.delete({ where: { id: fresh.data![0].id } });
    expect(await getNotifications(user.id, { cursor: fresh.nextCursor! })).toMatchObject({ success: false, code: 'CONFLICT' });
  });
  it("returns page and unread count from the same snapshot", async () => {
    await createNotification(user.id, 'SYSTEM', 'Snapshot notice');
    const original = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options: unknown) => original(async tx => {
      const findMany = tx.notification.findMany.bind(tx.notification);
      const wrapped = Object.create(tx);
      wrapped.notification = Object.create(tx.notification);
      wrapped.notification.findMany = async (args: Parameters<typeof findMany>[0]) => {
        const data = await findMany(args);
        await prisma.notification.updateMany({ where: { userId: user.id }, data: { isRead: true } });
        return data;
      };
      return callback(wrapped);
    }, options as never)) as never);
    try {
      const result = await getNotifications(user.id);
      expect(result.data![0].isRead).toBe(false);
      expect(result.count).toBe(1);
      expect(await prisma.notification.count({ where: { userId: user.id, isRead: false } })).toBe(0);
    } finally { vi.restoreAllMocks(); }
  });
  it("retires deleted-trip destinations while preserving notification history and unrelated notices", async () => {
    const other = await createTestUser();
    const trip = await prisma.trip.create({
      data: {
        organizerId: user.id,
        name: "Deleted trip",
        startDate: new Date(),
      },
    });
    const destination = `/dashboard/trips/${trip.id}`;
    const links = [
      destination,
      `${destination}?gear=row`,
      `${destination}#packing`,
      `${destination}/details`,
    ];
    await prisma.notification.createMany({
      data: [
        ...links.map((link, index) => ({
          userId: other.id,
          type: "SYSTEM" as const,
          sourceId: `gear-${index}`,
          message: `Trip notice ${index}`,
          link,
        })),
        {
          userId: other.id,
          type: "TRIP_INVITE",
          sourceId: trip.id,
          message: "Old invitation",
          link: null,
        },
        {
          userId: other.id,
          type: "SYSTEM",
          sourceId: "unrelated",
          message: "Similar trip",
          link: `${destination}-other`,
        },
      ],
    });
    expect((await deleteTrip(trip.id, user.id)).success).toBe(true);
    const notes = await prisma.notification.findMany({
      where: { userId: other.id },
    });
    expect(notes).toHaveLength(6);
    for (const note of notes.filter(
      (note) => note.message !== "Similar trip",
    )) {
      expect(note.isRead).toBe(true);
      expect(note.link).toBeNull();
    }
    expect(notes.find((note) => note.message === "Similar trip")).toMatchObject(
      { isRead: false, link: `${destination}-other` },
    );
    expect((await getUnreadCount(other.id)).count).toBe(1);
  });
  it("preserves notification links and unread state when outstanding loans prevent deletion", async () => {
    const borrower = await createTestUser();
    const category = await createTestCategory();
    const trip = await prisma.trip.create({
      data: { organizerId: user.id, name: "Loan trip", startDate: new Date() },
    });
    const gear = await prisma.gearItem.create({
      data: { userId: user.id, categoryId: category.id, name: "Tent" },
    });
    await prisma.tripGear.create({
      data: {
        tripId: trip.id,
        gearId: gear.id,
        carriedById: borrower.id,
        handedOverAt: new Date(),
      },
    });
    const link = `/dashboard/trips/${trip.id}`;
    await createNotification(borrower.id, "SYSTEM", "Return gear", link);
    expect((await deleteTrip(trip.id, user.id)).success).toBe(false);
    expect((await getNotifications(borrower.id)).data![0]).toMatchObject({
      isRead: false,
      link,
    });
    expect(
      await prisma.trip.findUnique({ where: { id: trip.id } }),
    ).not.toBeNull();
  });
});
