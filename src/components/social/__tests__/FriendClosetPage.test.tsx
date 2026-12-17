import { beforeEach, describe, expect, it, vi } from "vitest";
import FriendClosetPage from "@/app/dashboard/social/[userId]/closet/page";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  profile: vi.fn(),
  friends: vi.fn(),
  gear: vi.fn(),
  availability: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { marketplaceListing: { findMany: mocks.availability } },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.auth },
  }),
}));
vi.mock("next/navigation", async () => ({
  ...await vi.importActual<typeof import("next/navigation")>("next/navigation"),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@/lib/services/social", () => ({
  getPublicProfile: mocks.profile,
  areFriends: mocks.friends,
}));
vi.mock("@/lib/services/friendCloset", () => ({
  getFriendClosetPage: mocks.gear,
}));
vi.mock("@/app/actions/social", () => ({
  sendFriendRequest: vi.fn(),
  respondToFriendRequest: vi.fn(),
  cancelFriendRequest: vi.fn(),
}));

const item = {
  id: "tent",
  name: "Tent",
  brand: null,
  weightGrams: 1200,
  imageUrl: null,
  condition: "GOOD",
  category: { id: "shelter", name: "Shelter", createdAt: new Date() },
  notes: "Private address",
  userId: "friend",
  model: "Private model",
};
describe("friend closet server boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: null });
    mocks.profile.mockResolvedValue({
      success: true,
      data: {
        username: "alex",
        fullName: "Alex",
        avatarUrl: null,
        bio: null,
        friendshipId: "connection",
        friendshipStatus: "FRIENDS",
      },
    });
    mocks.friends.mockResolvedValue(true);
    mocks.gear.mockResolvedValue({
      success: true,
      data: [{ ...item, marketplaceStatus: null }],
      nextCursor: "next-page",
    });
    mocks.availability.mockResolvedValue([]);
  });
  it.each([
    { data: { user: null }, error: null },
    { data: { user: { id: "viewer" } }, error: { name: "AuthApiError", status: 401 } },
  ])("preserves the closet destination when authentication fails", async (response) => {
    mocks.auth.mockResolvedValue(response);
    await expect(
      FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) }),
    ).rejects.toThrow("redirect:/login?next=%2Fdashboard%2Fsocial%2Ffriend%2Fcloset");
    expect(mocks.profile).not.toHaveBeenCalled();
    expect(mocks.gear).not.toHaveBeenCalled();
  });
  it("serializes only public closet fields into the client view", async () => {
    const page = await FriendClosetPage({
      params: Promise.resolve({ userId: "friend" }),
    });
    expect(page.props.items).toEqual([
      {
        id: "tent",
        name: "Tent",
        brand: null,
        weightGrams: 1200,
        imageUrl: null,
        condition: "GOOD",
        category: { id: "shelter", name: "Shelter" },
        marketplaceStatus: null,
      },
    ]);
    expect(JSON.stringify(page.props)).not.toContain("Private address");
    expect(page.props.nextCursor).toBe("next-page");
  });
  it("offers error-boundary recovery for an unavailable profile read", async () => {
    mocks.profile.mockResolvedValue({ success: false, code: "UNAVAILABLE" });
    await expect(
      FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) }),
    ).rejects.toThrow("Could not load this profile.");
    expect(mocks.gear).not.toHaveBeenCalled();
  });
  it("keeps a missing profile hidden", async () => {
    mocks.profile.mockResolvedValue({ success: false, error: "User not found" });
    await expect(
      FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) }),
    ).rejects.toThrow("not-found");
    expect(mocks.gear).not.toHaveBeenCalled();
  });
  it("does not request gear after friendship access is denied", async () => {
    mocks.gear.mockResolvedValue({ success: false, code: "FORBIDDEN" });
    await FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) });
    expect(mocks.gear).toHaveBeenCalledWith("friend", "viewer", undefined, { query: undefined, category: undefined });
    expect(mocks.availability).not.toHaveBeenCalled();
  });
  it("projects only the authorized owner's loaded gear availability without buyer data", async () => {
    mocks.gear.mockResolvedValue({
      success: true,
      data: [{ ...item, marketplaceStatus: "RESERVED" }],
      nextCursor: null,
    });
    const page = await FriendClosetPage({
      params: Promise.resolve({ userId: "friend" }),
    });
    expect(mocks.availability).not.toHaveBeenCalled();
    expect(page.props.items[0].marketplaceStatus).toBe("RESERVED");
    expect(JSON.stringify(page.props)).not.toContain("private-buyer");
  });
});

it('keeps closet authentication outages retryable before private reads', async () => {
  vi.clearAllMocks();
  mocks.auth.mockRejectedValue(new Error('private transport failure'));
  await expect(FriendClosetPage({ params: Promise.resolve({ userId: 'friend' }) }))
    .rejects.toThrow('Authentication is temporarily unavailable. Please try again.');
  expect(mocks.profile).not.toHaveBeenCalled();
  expect(mocks.gear).not.toHaveBeenCalled();
});
