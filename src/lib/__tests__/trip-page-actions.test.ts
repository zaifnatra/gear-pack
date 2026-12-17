import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), page: vi.fn(), invites: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.auth, unauthorizedAction: { success: false, error: "Sign in." } }));
vi.mock("@/lib/services/trips", () => ({}));
vi.mock("@/lib/services/tripPages", () => ({ getTripPage: mocks.page, getTripInvitePage: mocks.invites }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { getTripPage, getTripInvitePage } from "@/app/actions/trips";
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue("owner"); });
it("authenticates the trip page actor before forwarding its bounded query", async () => {
  const options = { filter: "past" as const, query: "lake", cursor: "cursor", limit: 30 };
  await getTripPage("owner", options);
  expect(mocks.auth).toHaveBeenCalledWith("owner");
  expect(mocks.page).toHaveBeenCalledWith("owner", options);
});
it("authenticates the invitation page actor before forwarding its cursor", async () => {
  await getTripInvitePage("owner", { cursor: "cursor", limit: 30 });
  expect(mocks.invites).toHaveBeenCalledWith("owner", { cursor: "cursor", limit: 30 });
});
it("never reads either page for a mismatched or unsigned actor", async () => {
  mocks.auth.mockResolvedValue(null);
  expect(await getTripPage("other")).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(await getTripInvitePage("other")).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(mocks.page).not.toHaveBeenCalled();
  expect(mocks.invites).not.toHaveBeenCalled();
});
