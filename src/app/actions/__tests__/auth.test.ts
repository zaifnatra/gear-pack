import { beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { cleanDatabase, createTestCategory, createTestUser } from "@/test/db";
import { prisma } from "@/lib/prisma";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  getUser: vi.fn(),
  deleteAuth: vi.fn(),
  configured: true,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: mocks.signIn,
      signUp: mocks.signUp,
      resetPasswordForEmail: mocks.reset,
      getUser: mocks.getUser,
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () =>
    mocks.configured
      ? { auth: { admin: { deleteUser: mocks.deleteAuth } } }
      : null,
}));
import { signIn, signUp, resetPassword } from "@/app/actions/auth";
import { deleteAccount } from "@/lib/services/users";
import { createListing, reserveListing } from "@/lib/services/marketplace";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};
describe("auth workflows with provider responses isolated", () => {
  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();
    mocks.configured = true;
    mocks.signIn.mockResolvedValue({ error: null });
    mocks.reset.mockResolvedValue({ error: null });
    mocks.deleteAuth.mockResolvedValue({ error: null });
  });
  afterAll(cleanDatabase);

  it("rejects incomplete sign-in and registration without calling providers", async () => {
    expect((await signIn(form({}))).success).toBe(false);
    expect(
      (
        await signUp(
          form({
            email: "invalid",
            username: "x",
            password: "short",
            fullName: "",
          }),
        )
      ).success,
    ).toBe(false);
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("resolves a username to its email and passes through a provider failure", async () => {
    const user = await createTestUser({ username: "explorer" });
    expect(
      (await signIn(form({ login: " explorer ", password: "password123" })))
        .success,
    ).toBe(true);
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: user.email,
      password: "password123",
    });
    mocks.signIn.mockResolvedValue({
      error: { message: "Invalid credentials" },
    });
    expect(
      (await signIn(form({ login: user.email, password: "wrong" }))).error,
    ).toBe("Invalid credentials");
  });
  it("creates a profile and reserves the username for email-confirmation signup", async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: { id: "new-signup" }, session: null },
      error: null,
    });
    const result = await signUp(
      form({
        email: "new@example.com",
        username: "newexplorer",
        fullName: "New Explorer",
        password: "password123",
      }),
    );
    expect(result.success).toBe(true);
    expect(result.checkEmail).toBe(true);
    expect(
      (await prisma.user.findUnique({ where: { id: "new-signup" } }))?.username,
    ).toBe("newexplorer");
  });
  it("rejects duplicate usernames and handles reset-link failures", async () => {
    await createTestUser({ username: "taken" });
    expect(
      (
        await signUp(
          form({
            email: "new@example.com",
            username: "taken",
            fullName: "New",
            password: "password123",
          }),
        )
      ).success,
    ).toBe(false);
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect((await resetPassword(form({ email: "bad" }))).success).toBe(false);
    mocks.reset.mockResolvedValue({
      error: { message: "Provider unavailable" },
    });
    expect(
      (await resetPassword(form({ email: "valid@example.com" }))).error,
    ).toBe("Provider unavailable");
  });
  it.each(["/dashboard/trips", "https://untrusted.example", "//untrusted.example"])("keeps signup callbacks on the app for destination %s", async (next) => {
    mocks.signUp.mockResolvedValue({ data: { user: { id: "callback-signup" }, session: null }, error: null });
    expect((await signUp(form({ email: "callback@example.com", username: "callbackuser", fullName: "Callback", password: "password123", next }))).success).toBe(true);
    const callback = new URL(mocks.signUp.mock.calls[0][0].options.emailRedirectTo);
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe(next === "/dashboard/trips" ? next : null);
  });
  it("preserves application data when auth deletion is unavailable or fails", async () => {
    const user = await createTestUser();
    mocks.configured = false;
    expect((await deleteAccount(user.id)).success).toBe(false);
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
    mocks.configured = true;
    mocks.deleteAuth.mockResolvedValue({ error: { message: "Unavailable" } });
    expect((await deleteAccount(user.id)).success).toBe(false);
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).not.toBeNull();
  });
  it("deletes application data after the provider confirms auth deletion", async () => {
    const user = await createTestUser();
    expect((await deleteAccount(user.id)).success).toBe(true);
    expect(mocks.deleteAuth).toHaveBeenCalledWith(user.id);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });
  it("releases buyer reservations and removes seller listings during account deletion", async () => {
    const seller = await createTestUser();
    const buyer = await createTestUser();
    const category = await createTestCategory();
    const gear = await prisma.gearItem.create({
      data: { name: "Tent", userId: seller.id, categoryId: category.id },
    });
    const listing = await createListing(seller.id, {
      gearId: gear.id,
      description: "Tent for sale",
      priceCents: 1000,
      currency: "CAD",
      pickupArea: "Toronto",
    });
    expect(listing.success).toBe(true);
    expect((await reserveListing(buyer.id, listing.data!.id)).success).toBe(
      true,
    );
    mocks.deleteAuth.mockResolvedValueOnce({
      error: { message: "Unavailable" },
    });
    expect((await deleteAccount(buyer.id)).success).toBe(false);
    expect(
      (
        await prisma.marketplaceListing.findUnique({
          where: { id: listing.data!.id },
        })
      )?.status,
    ).toBe("RESERVED");
    expect((await deleteAccount(buyer.id)).success).toBe(true);
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: listing.data!.id },
      }),
    ).toMatchObject({
      status: "ACTIVE",
      reservedById: null,
      reservedUntil: null,
    });
    expect((await deleteAccount(seller.id)).success).toBe(true);
    expect(
      await prisma.marketplaceListing.findUnique({
        where: { id: listing.data!.id },
      }),
    ).toBeNull();
  });
});
