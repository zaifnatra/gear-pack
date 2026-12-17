import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), sync: vi.fn() }));
vi.mock("@/lib/supabase/api", () => ({ getApiUser: mocks.auth }));
vi.mock("@/lib/services/users", () => ({ syncAuthUser: mocks.sync }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
import { POST } from "@/app/api/v1/auth/sync/route";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "native", email: "native@example.com", user_metadata: { full_name: "Native User" } }, accessToken: "token" });
  mocks.sync.mockResolvedValue({ success: true });
});
const request = (body: string) => new Request("http://localhost/api/v1/auth/sync", { method: "POST", body });
it.each(['{', '{"username":', 'plain text'])("rejects malformed nonempty body %s before provisioning", async body => {
  const response = await POST(request(body));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ success: false, error: "Invalid JSON body" });
  expect(mocks.sync).not.toHaveBeenCalled();
});
it.each(["", "  \n \t"])("permits empty body %j with metadata defaults", async body => {
  expect((await POST(request(body))).status).toBe(200);
  expect(mocks.sync).toHaveBeenCalledWith(expect.objectContaining({ userId: "native", username: null, fullName: "Native User" }));
});
it("preserves a valid chosen username and explicit name", async () => {
  expect((await POST(request(JSON.stringify({ username: "native_explorer", fullName: "Chosen Name" })))).status).toBe(200);
  expect(mocks.sync).toHaveBeenCalledWith(expect.objectContaining({ username: "native_explorer", fullName: "Chosen Name" }));
});
it("rejects invalid parsed fields before provisioning", async () => {
  expect((await POST(request('{"username":"a"}'))).status).toBe(400);
  expect(mocks.sync).not.toHaveBeenCalled();
});
