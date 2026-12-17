import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MessagesPage from "@/app/dashboard/messages/page";

const mocks = vi.hoisted(() => ({ client: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/components/social/ChatInterface", () => ({ ChatInterface: "section" }));
vi.mock("next/navigation", async () => ({
  ...await vi.importActual<typeof import("next/navigation")>("next/navigation"),
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  mocks.client.mockResolvedValue({ auth: { getUser: mocks.auth } });
  mocks.auth.mockResolvedValue({ data: { user: { id: "viewer" } }, error: null });
});
afterEach(() => vi.unstubAllGlobals());

it("renders the authenticated conversation with one session lookup", async () => {
  const page = await MessagesPage({ searchParams: Promise.resolve({ id: "chat" }) });
  expect(page.props.children.props).toEqual({ currentUserId: "viewer", initialConversationId: "chat" });
  expect(mocks.client).toHaveBeenCalledTimes(1);
  expect(mocks.auth).toHaveBeenCalledTimes(1);
});
it.each([
  { data: { user: null }, error: null },
  { data: { user: { id: "viewer" } }, error: { name: "AuthApiError", status: 401 } },
])("preserves the conversation deep link when authentication fails", async (response) => {
  mocks.auth.mockResolvedValue(response);
  await expect(MessagesPage({ searchParams: Promise.resolve({ id: "chat & crew" }) }))
    .rejects.toThrow("redirect:/login?next=%2Fdashboard%2Fmessages%3Fid%3Dchat%2B%2526%2Bcrew");
});
it("offers retry instead of redirecting when authentication throws", async () => {
  mocks.auth.mockRejectedValue(new Error("offline"));
  await expect(MessagesPage({ searchParams: Promise.resolve({}) }))
    .rejects.toThrow("Authentication is temporarily unavailable. Please try again.");
});
