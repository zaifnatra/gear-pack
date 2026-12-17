import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), create: vi.fn(), reserve: vi.fn(), cancel: vi.fn(), withdraw: vi.fn(), sold: vi.fn(), chat: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.actor, unauthorizedAction: { success: false, error: "Sign in to continue." } }));
vi.mock("@/lib/services/marketplace", () => ({ createListing: mocks.create, reserveListing: mocks.reserve, cancelReservation: mocks.cancel, withdrawListing: mocks.withdraw, markSold: mocks.sold, openListingConversation: mocks.chat }));
import * as actions from "@/app/actions/marketplace";
beforeEach(() => { vi.clearAllMocks(); mocks.actor.mockResolvedValue(null); });
it.each([undefined, "old-actor"])("codes session denial for all six marketplace mutations with expected actor %s", async actor => {
  const results = await Promise.all([
    actions.createListing({ gearId: "gear", title: "Tent", description: "Good tent", priceCents: 1000, currency: "CAD", pickupArea: "Toronto" }, actor),
    actions.reserveListing("listing", actor), actions.cancelReservation("listing", actor),
    actions.withdrawListing("listing", actor), actions.markSold("listing", {}, actor), actions.openListingConversation("listing", actor),
  ]);
  for (const result of results) expect(result).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  for (const operation of [mocks.create, mocks.reserve, mocks.cancel, mocks.withdraw, mocks.sold, mocks.chat]) expect(operation).not.toHaveBeenCalled();
});
it("preserves service authorization and temporary failures", async () => {
  mocks.actor.mockResolvedValue("actor");
  mocks.chat.mockResolvedValue({ success: false, code: "FORBIDDEN", error: "Pickup unavailable" });
  expect(await actions.openListingConversation("listing", "actor")).toMatchObject({ success: false, code: "FORBIDDEN" });
  mocks.sold.mockResolvedValue({ success: false, code: "UNAVAILABLE", error: "Try again" });
  expect(await actions.markSold("listing", {}, "actor")).toMatchObject({ success: false, code: "UNAVAILABLE" });
});
