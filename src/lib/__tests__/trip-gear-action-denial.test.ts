import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), access: vi.fn(), update: vi.fn(), commitment: vi.fn(), packed: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.actor, unauthorizedAction: { success: false, error: "Sign in to continue." } }));
vi.mock("@/lib/services/trips", () => ({ isTripParticipant: vi.fn() }));
vi.mock("@/lib/services/tripGear", () => ({ isTripGearAccessible: mocks.access, updateTripGear: mocks.update, setGearCommitment: mocks.commitment, togglePacked: mocks.packed, removeGearFromTrip: mocks.remove }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import * as actions from "@/app/actions/tripGear";
beforeEach(() => { vi.clearAllMocks(); mocks.actor.mockResolvedValue("actor"); mocks.access.mockResolvedValue(true); });
const calls = () => [actions.updateTripGear("gear", { quantity: 2 }), actions.setGearCommitment("gear", "OWNER_ACCEPT"), actions.togglePacked("gear", true), actions.removeGearFromTrip("gear")];
it.each(["UNAUTHENTICATED", "FORBIDDEN"])("codes %s for all four trip gear mutations before services run", async code => {
  if (code === "UNAUTHENTICATED") mocks.actor.mockResolvedValue(null);
  else mocks.access.mockResolvedValue(false);
  for (const result of await Promise.all(calls())) expect(result).toMatchObject({ success: false, code });
  for (const mutation of [mocks.update, mocks.commitment, mocks.packed, mocks.remove]) expect(mutation).not.toHaveBeenCalled();
});
it("passes return decisions to the access guard and preserves service failures", async () => {
  mocks.commitment.mockResolvedValue({ success: false, code: "UNAVAILABLE", error: "Try again" });
  expect(await actions.setGearCommitment("gear", "REQUEST_RETURN")).toMatchObject({ success: false, code: "UNAVAILABLE" });
  expect(mocks.access).toHaveBeenCalledWith("gear", "actor", "REQUEST_RETURN");
  expect(mocks.commitment).toHaveBeenCalledWith("gear", "actor", "REQUEST_RETURN");
  mocks.remove.mockResolvedValue({ success: false, code: "FORBIDDEN", error: "Gear unavailable" });
  expect(await actions.removeGearFromTrip("gear")).toMatchObject({ success: false, code: "FORBIDDEN" });
});
