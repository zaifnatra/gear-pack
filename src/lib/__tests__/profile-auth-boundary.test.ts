import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), update: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.auth, updateUser: mocks.update } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.profile } } }));
vi.mock("@/lib/services/users", () => ({ updateProfile: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
import { updatePassword } from "@/app/dashboard/profile/actions";
import ProfilePage from "@/app/dashboard/profile/page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: new Error("expired") });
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
