import { beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanDatabase, createTestUser, createTestCategory } from "@/test/db";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: session.userId ? { id: session.userId } : null },
        error: null,
      }),
    },
  }),
}));
import * as gear from "@/app/actions/gear";
import * as trips from "@/app/actions/trips";
import * as packing from "@/app/actions/tripGear";
import * as social from "@/app/actions/social";
import * as messages from "@/app/actions/messages";
import * as notifications from "@/app/actions/notifications";
import { searchGlobal } from "@/app/actions/search";

describe("web action access boundaries", () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>;
  let outsider: typeof owner;
  let category: Awaited<ReturnType<typeof createTestCategory>>;
  beforeEach(async () => {
    await cleanDatabase();
    owner = await createTestUser();
    outsider = await createTestUser();
    category = await createTestCategory();
    session.userId = outsider.id;
  });
  afterAll(cleanDatabase);

  it("rejects a forged owner ID for reads and writes", async () => {
    const results = await Promise.all([
      gear.createGearItem(owner.id, { name: "Tent", categoryId: category.id }),
      gear.updateGearItem("missing", owner.id, {
        name: "Tent",
        categoryId: category.id,
      }),
      gear.deleteGearItem("missing", owner.id),
      trips.getTrips(owner.id),
      trips.getTripInvites(owner.id),
      trips.getFriendTrips(owner.id),
      trips.createTrip(owner.id, {
        name: "Trip",
        startDate: "2027-01-01",
        type: "DAY_HIKE",
        difficulty: "EASY",
      }),
      trips.deleteTrip("missing", owner.id),
      trips.updateTripImage("missing", "https://example.com/a.jpg", owner.id, null),
      social.getFriends(owner.id),
      social.getPendingRequests(owner.id),
      social.getSentRequests(owner.id),
      social.sendFriendRequest(owner.id, outsider.id),
      social.searchUsers("test", owner.id),
      messages.getConversations(owner.id),
      messages.createConversation(owner.id, [outsider.id]),
      messages.sendMessage("missing", owner.id, "Forged"),
      messages.editMessage("missing", owner.id, "Forged"),
      messages.deleteMessage("missing", owner.id),
      messages.reactToMessage("missing", owner.id, "👍"),
      messages.markAsRead("missing", owner.id),
      messages.archiveConversation("missing", owner.id),
      notifications.getNotifications(owner.id),
      notifications.getNotificationInbox(owner.id),
      notifications.getUnreadCount(owner.id),
      notifications.markAllAsRead(owner.id),
      searchGlobal("test", owner.id),
    ]);
    expect(results.every((result) => !result.success)).toBe(true);
    expect(await prisma.gearItem.count()).toBe(0);
    expect(await prisma.message.count()).toBe(0);
  });

  it("binds received request actions to the displayed account", async () => {
    const request = await prisma.friendship.create({ data: { userId: owner.id, friendId: outsider.id, status: "PENDING" } });
    expect(await social.respondToFriendRequest(request.id, "ACCEPTED", owner.id)).toMatchObject({ success: false });
    expect(await social.respondToFriendRequest(request.id, "ACCEPTED")).toMatchObject({ success: false });
    expect((await prisma.friendship.findUniqueOrThrow({ where: { id: request.id } })).status).toBe("PENDING");
    expect(await social.respondToFriendRequest(request.id, "ACCEPTED", outsider.id)).toMatchObject({ success: true });
  });

  it("requires a session even when a valid user ID is supplied", async () => {
    session.userId = null;
    expect((await gear.getGearItems(owner.id)).success).toBe(false);
    expect(
      (
        await gear.createGearItem(owner.id, {
          name: "Tent",
          categoryId: category.id,
        })
      ).success,
    ).toBe(false);
    expect((await trips.getTrip("missing")).success).toBe(false);
    expect((await messages.getMessage("missing")).success).toBe(false);
  });

  it("allows owners and accepted friends to read a closet, but rejects strangers", async () => {
    await prisma.gearItem.create({
      data: { userId: owner.id, categoryId: category.id, name: "Tent" },
    });
    expect((await gear.getGearItems(owner.id)).success).toBe(false);
    await prisma.friendship.create({
      data: { userId: owner.id, friendId: outsider.id, status: "ACCEPTED" },
    });
    expect((await gear.getGearItems(owner.id)).data).toHaveLength(1);
    session.userId = owner.id;
    expect((await gear.getGearItems(owner.id)).data).toHaveLength(1);
  });

  it("cannot mark someone else’s notification read or answer their friend request", async () => {
    const note = await prisma.notification.create({
      data: { userId: owner.id, message: "Private", type: "SYSTEM" },
    });
    const request = await prisma.friendship.create({
      data: { userId: outsider.id, friendId: owner.id },
    });
    expect((await notifications.markAsRead(note.id)).success).toBe(false);
    expect(
      (await social.respondToFriendRequest(request.id, "ACCEPTED", session.userId ?? undefined)).success,
    ).toBe(false);
    expect(
      (await prisma.notification.findUnique({ where: { id: note.id } }))
        ?.isRead,
    ).toBe(false);
    session.userId = owner.id;
    expect(
      (await social.respondToFriendRequest(request.id, "ACCEPTED", session.userId ?? undefined)).success,
    ).toBe(true);
  });

  it("cannot read or mutate private trip packing lists as an invited participant", async () => {
    const trip = await prisma.trip.create({
      data: {
        organizerId: owner.id,
        name: "Private trip",
        startDate: new Date(),
        type: "DAY_HIKE",
        difficulty: "EASY",
        visibility: "PRIVATE",
        participants: {
          create: [
            { userId: owner.id, status: "ACCEPTED" },
            { userId: outsider.id, status: "INVITED" },
          ],
        },
      },
    });
    const item = await prisma.gearItem.create({
      data: { userId: owner.id, categoryId: category.id, name: "Tent" },
    });
    const row = await prisma.tripGear.create({
      data: { tripId: trip.id, gearId: item.id, carriedById: owner.id, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" },
    });
    expect((await packing.getTripGear(trip.id)).success).toBe(false);
    expect((await packing.togglePacked(row.id, true)).success).toBe(false);
    expect((await packing.removeGearFromTrip(row.id)).success).toBe(false);
    expect(
      (await packing.addMultipleGearToTrip(trip.id, [item.id], outsider.id))
        .success,
    ).toBe(false);
    expect((await trips.getTrip(trip.id)).success).toBe(true);
    expect(
      (await messages.getOrCreateTripConversation(trip.id, outsider.id))
        .success,
    ).toBe(false);
    session.userId = owner.id;
    expect((await packing.togglePacked(row.id, true)).success).toBe(true);
  });

  it("prevents outsiders from reading conversation history", async () => {
    const conversation = await prisma.conversation.create({
      data: {
        participants: { create: { userId: owner.id } },
        messages: { create: { senderId: owner.id, content: "Private" } },
      },
    });
    expect((await messages.getMessages(conversation.id)).success).toBe(false);
    session.userId = owner.id;
    expect((await messages.getMessages(conversation.id)).data).toHaveLength(1);
  });
});
