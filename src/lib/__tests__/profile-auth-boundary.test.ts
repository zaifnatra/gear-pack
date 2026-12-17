import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), update: vi.fn(), profile: vi.fn(), saveProfile: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.auth, updateUser: mocks.update } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.profile } } }));
vi.mock("@/lib/services/users", () => ({ updateProfile: mocks.saveProfile }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async () => ({
  ...await vi.importActual<typeof import("next/navigation")>("next/navigation"), redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
import { updatePassword, updateProfile } from "@/app/dashboard/profile/actions";
import ProfilePage from "@/app/dashboard/profile/page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: { name: "AuthApiError", status: 401 } });
  mocks.update.mockResolvedValue({ error: null });
  mocks.profile.mockResolvedValue(null);
});
it("rejects a password update when authentication returns an error alongside a user", async () => {
  expect(await updatePassword("password123")).toEqual({ error: "Unauthorized" });
  expect(mocks.update).not.toHaveBeenCalled();
});
it("redirects a failed profile authentication before reading profile data", async () => {
  await expect(ProfilePage()).rejects.toThrow("redirect:/login?next=%2Fdashboard%2Fprofile");
  expect(mocks.profile).not.toHaveBeenCalled();
});

it("rejects profile and password drafts from a different displayed account", async () => {
  mocks.auth.mockResolvedValue({ data: { user: { id: "new-account" } }, error: null });
  expect(await updateProfile({ fullName: "Old draft" }, "old-account")).toEqual({ error: "Unauthorized" });
  expect(await updatePassword("password123", "old-account")).toEqual({ error: "Unauthorized" });
  expect(mocks.saveProfile).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
});
it("allows profile and password drafts for the verified displayed account", async () => {
  mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: null });
  mocks.saveProfile.mockResolvedValue({ success: true });
  expect(await updateProfile({ fullName: "My name" }, "viewer")).toEqual({ success: true });
  expect(mocks.saveProfile).toHaveBeenCalledWith("viewer", { fullName: "My name" });
  expect(await updatePassword("password123", "viewer")).toEqual({ success: true });
  expect(mocks.update).toHaveBeenCalledWith({ password: "password123" });
});

it('keeps profile authentication outages retryable before reading profile data', async () => {
  mocks.auth.mockRejectedValue(new Error('private transport failure'));
  await expect(ProfilePage()).rejects.toThrow('Authentication is temporarily unavailable. Please try again.');
  expect(mocks.profile).not.toHaveBeenCalled();
});

it.each([429, 503])('keeps profile and password actions retryable during provider %s outages', async (status) => {
  mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: { name: "AuthApiError", status } });
  expect(await updateProfile({ fullName: "My name" }, "viewer")).toEqual({ error: 'Authentication is temporarily unavailable. Please try again.' });
  expect(await updatePassword("password123", "viewer")).toEqual({ error: 'Authentication is temporarily unavailable. Please try again.' });
  expect(mocks.saveProfile).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});
it('keeps profile and password actions retryable during transport failures', async () => {
  mocks.auth.mockRejectedValue(new Error('private provider details'));
  expect(await updateProfile({ fullName: "My name" }, "viewer")).toEqual({ error: 'Authentication is temporarily unavailable. Please try again.' });
  expect(await updatePassword("password123", "viewer")).toEqual({ error: 'Authentication is temporarily unavailable. Please try again.' });
  expect(mocks.saveProfile).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});
