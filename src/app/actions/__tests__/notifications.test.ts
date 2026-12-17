import { describe, it, expect, beforeEach, afterAll } from "vitest";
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
