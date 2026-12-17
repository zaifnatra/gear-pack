import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), member: vi.fn(), add: vi.fn(), closets: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.actor, unauthorizedAction: { success: false, error: "Sign in" } }));
vi.mock("@/lib/services/trips", () => ({ isTripParticipant: mocks.member }));
vi.mock("@/lib/services/tripGear", () => ({ addMultipleGearToTrip: mocks.add, getTripClosetGear: mocks.closets }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { addMultipleGearToTrip, getTripClosetGear } from "@/app/actions/tripGear";
beforeEach(() => { vi.clearAllMocks(); mocks.actor.mockResolvedValue(null); });
it("returns explicit session denial without reading private closets or adding", async () => {
  expect(await getTripClosetGear("trip")).toMatchObject({ code: "UNAUTHENTICATED" });
  expect(await addMultipleGearToTrip("trip", ["gear"], "actor")).toMatchObject({ code: "UNAUTHENTICATED" });
  expect(mocks.closets).not.toHaveBeenCalled(); expect(mocks.add).not.toHaveBeenCalled();
});
it("distinguishes lost membership before changing gear", async () => {
  mocks.actor.mockResolvedValue("actor"); mocks.member.mockResolvedValue(false);
  expect(await addMultipleGearToTrip("trip", ["gear"], "actor")).toMatchObject({ code: "FORBIDDEN" });
  expect(mocks.add).not.toHaveBeenCalled();
});
