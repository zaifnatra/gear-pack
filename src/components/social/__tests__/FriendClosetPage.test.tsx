import { beforeEach, describe, expect, it, vi } from "vitest";
import FriendClosetPage from "@/app/dashboard/social/[userId]/closet/page";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), friends: vi.fn(), gear: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "viewer" } } }) } }) }));
vi.mock("@/lib/services/social", () => ({ getPublicProfile: mocks.profile, areFriends: mocks.friends }));
vi.mock("@/app/actions/gear", () => ({ getGearItems: mocks.gear }));
vi.mock("@/app/actions/social", () => ({ sendFriendRequest: vi.fn(), respondToFriendRequest: vi.fn(), cancelFriendRequest: vi.fn() }));

const item = { id: "tent", name: "Tent", brand: null, weightGrams: 1200, imageUrl: null, condition: "GOOD", category: { id: "shelter", name: "Shelter", createdAt: new Date() }, notes: "Private address", userId: "friend", model: "Private model" };
describe("friend closet server boundary", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.profile.mockResolvedValue({ success: true, data: { username: "alex", fullName: "Alex", avatarUrl: null, bio: null, friendshipId: "connection", friendshipStatus: "FRIENDS" } }); mocks.friends.mockResolvedValue(true); mocks.gear.mockResolvedValue({ success: true, data: [item] }); });
  it("serializes only public closet fields into the client view", async () => {
    const page = await FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) });
    expect(page.props.items).toEqual([{ id: "tent", name: "Tent", brand: null, weightGrams: 1200, imageUrl: null, condition: "GOOD", category: { id: "shelter", name: "Shelter" } }]);
    expect(JSON.stringify(page.props)).not.toContain("Private address");
  });
  it("does not request gear after friendship access is denied", async () => {
    mocks.friends.mockResolvedValue(false);
    await FriendClosetPage({ params: Promise.resolve({ userId: "friend" }) });
    expect(mocks.gear).not.toHaveBeenCalled();
  });
});
