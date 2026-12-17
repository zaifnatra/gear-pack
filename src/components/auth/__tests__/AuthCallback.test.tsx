import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/auth/callback/route";
const mocks = vi.hoisted(() => ({
  exchange: vi.fn(),
  sync: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { exchangeCodeForSession: mocks.exchange, signOut: mocks.signOut },
  }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: vi.fn() }),
}));
vi.mock("@/lib/services/users", () => ({ syncAuthUser: mocks.sync }));
describe("auth callback recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exchange.mockResolvedValue({
      error: new Error("Expired"),
      data: null,
    });
    mocks.sync.mockResolvedValue({ success: true });
  });
  it.each([false, true])(
    "preserves the demo import destination when code verification fails (hasCode=%s)",
    async (hasCode) => {
      const url = new URL("https://app.example/auth/callback");
      url.searchParams.set("next", "/dashboard/trips/import");
      if (hasCode) url.searchParams.set("code", "synthetic-code");
      const response = await GET(new Request(url));
      const destination = new URL(response.headers.get("location")!);
      expect(destination.pathname).toBe("/login");
      expect(destination.searchParams.get("error")).toBe("auth");
      expect(destination.searchParams.get("next")).toBe(
        "/dashboard/trips/import",
      );
      expect(destination.searchParams.get("demo")).toBe("trip");
      expect(mocks.sync).not.toHaveBeenCalled();
    },
  );
  it.each([
    "https://external.invalid",
    "//external.invalid",
    "/\\external.invalid",
  ])("rejects unsafe return destinations %s", async (next) => {
    const url = new URL("https://app.example/auth/callback");
    url.searchParams.set("next", next);
    const response = await GET(new Request(url));
    expect(
      new URL(response.headers.get("location")!).searchParams.get("next"),
    ).toBe("/dashboard");
  });
  it("keeps the destination recoverable when the provider request rejects", async () => {
    mocks.exchange.mockRejectedValueOnce(new Error("Network interruption"));
    const response = await GET(
      new Request(
        "https://app.example/auth/callback?code=synthetic&next=%2Fmarketplace%2Fsynthetic-listing",
      ),
    );
    expect(
      new URL(response.headers.get("location")!).searchParams.get("next"),
    ).toBe("/marketplace/synthetic-listing");
  });
  it("continues to the sanitized destination after verified login", async () => {
    mocks.exchange.mockResolvedValue({
      error: null,
      data: {
        session: {
          access_token: "synthetic-token",
          user: {
            id: "synthetic-user",
            email: "synthetic@example.invalid",
            user_metadata: {},
          },
        },
      },
    });
    const response = await GET(
      new Request(
        "https://app.example/auth/callback?code=synthetic&next=%2Fdashboard%2Ftrips%2Fimport",
      ),
    );
    expect(new URL(response.headers.get("location")!).pathname).toBe(
      "/dashboard/trips/import",
    );
    expect(mocks.sync).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])(
    "keeps profile-sync failure out of the dashboard and preserves retry (signoutFails=%s)",
    async (signoutFails) => {
      mocks.exchange.mockResolvedValue({
        error: null,
        data: {
          session: {
            access_token: "synthetic-token",
            user: {
              id: "synthetic",
              email: "synthetic@example.invalid",
              user_metadata: {},
            },
          },
        },
      });
      mocks.sync.mockResolvedValue({
        success: false,
        error: "Private database error",
      });
      if (signoutFails)
        mocks.signOut.mockRejectedValueOnce(new Error("Offline"));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const response = await GET(
          new Request(
            "https://app.example/auth/callback?code=synthetic&next=%2Fdashboard%2Ftrips%2Fimport",
          ),
        );
        const destination = new URL(response.headers.get("location")!);
        expect(destination.pathname).toBe("/login");
        expect(destination.searchParams.get("next")).toBe(
          "/dashboard/trips/import",
        );
        expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
        expect(JSON.stringify(log.mock.calls)).not.toContain(
          "Private database error",
        );
      } finally {
        log.mockRestore();
      }
    },
  );
  it.each(["chosen_explorer", "invalid username!"])(
    "uses only a valid signup username from verified metadata (%s)",
    async (username) => {
      mocks.exchange.mockResolvedValue({
        error: null,
        data: {
          session: {
            access_token: "synthetic-token",
            user: {
              id: "synthetic",
              email: "synthetic@example.invalid",
              user_metadata: { username },
            },
          },
        },
      });
      await GET(
        new Request("https://app.example/auth/callback?code=synthetic"),
      );
      expect(mocks.sync).toHaveBeenCalledWith(
        expect.objectContaining({
          username: username === "chosen_explorer" ? username : undefined,
        }),
      );
    },
  );
  it("clears the callback session when profile provisioning throws", async () => {
    mocks.exchange.mockResolvedValue({
      error: null,
      data: { session: {
        access_token: "synthetic-token",
        user: { id: "synthetic", email: "synthetic@example.invalid", user_metadata: {} },
      } },
    });
    mocks.sync.mockRejectedValue(new Error("Private database error"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await GET(new Request("https://app.example/auth/callback?code=synthetic&next=%2Fdashboard%2Fprofile"));
      const destination = new URL(response.headers.get("location")!);
      expect(destination.pathname).toBe("/login");
      expect(destination.searchParams.get("next")).toBe("/dashboard/profile");
      expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
      expect(JSON.stringify(log.mock.calls)).not.toContain("Private database error");
    } finally {
      log.mockRestore();
    }
  });
});
