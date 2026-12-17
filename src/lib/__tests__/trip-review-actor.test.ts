import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  create: vi.fn(),
  apply: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.auth } }),
}));
vi.mock("@/lib/services/tripPlans", () => ({
  createReviewedTrip: mocks.create,
  applyPlannedKit: mocks.apply,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { createReviewedTrip, applyPlannedKit } from "@/app/actions/tripPlans";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ success: true, tripId: "created" });
  mocks.apply.mockResolvedValue({ success: true, tripId: "existing" });
});
it("blocks a stale account A review when the current cookie belongs to B", async () => {
  mocks.auth.mockResolvedValue({
    data: { user: { id: "account-b" } },
    error: null,
  });
  expect(
    await createReviewedTrip(
      { trip: { name: "Account A private plan" } },
      "account-a",
    ),
  ).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(
    await applyPlannedKit("shared-trip", ["shared-gear"], "account-a"),
  ).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
it("passes only the authenticated matching actor to the service", async () => {
  mocks.auth.mockResolvedValue({
    data: { user: { id: "account-a" } },
    error: null,
  });
  const input = { trip: { name: "Reviewed trip" } };
  await createReviewedTrip(input, "account-a");
  await applyPlannedKit("trip", ["gear"], "account-a");
  expect(mocks.create).toHaveBeenCalledWith("account-a", input);
  expect(mocks.apply).toHaveBeenCalledWith("account-a", "trip", ["gear"]);
});
it("rejects missing expected identities and lost authentication before service writes", async () => {
  mocks.auth.mockResolvedValue({ data: { user: null } });
  expect(
    await createReviewedTrip({}, undefined as unknown as string),
  ).toMatchObject({ success: false });
  expect(await applyPlannedKit("trip", [], "account-a")).toMatchObject({
    success: false,
  });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});
