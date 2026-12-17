import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invite: vi.fn(), respond: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: async () => null,
  unauthorizedAction: { success: false, data: undefined, error: "Sign in to continue." },
}));
vi.mock("@/lib/services/trips", () => ({ inviteUserToTrip: mocks.invite, respondToTripInvite: mocks.respond }));
vi.mock("@/lib/services/tripPages", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
import { inviteUserToTrip, respondToTripInvite } from "@/app/actions/trips";
it("returns explicit authentication denial without sending an invitation", async () => {
  expect(await inviteUserToTrip("trip", "friend", "actor")).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(mocks.invite).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
it("returns explicit authentication denial without responding to an invitation", async () => {
  expect(await respondToTripInvite("trip", "actor", "ACCEPTED")).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(mocks.respond).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
