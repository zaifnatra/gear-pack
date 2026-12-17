import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.actor, unauthorizedAction: { success: false, data: undefined, error: "Sign in to continue." } }));
vi.mock("@/lib/services/messages", () => ({ getAuthorizedMessages: mocks.history }));
vi.mock("@/lib/services/message-sync", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import * as actions from "@/app/actions/messages";
beforeEach(() => { vi.clearAllMocks(); mocks.actor.mockResolvedValue(null); });
it("returns explicit session denial for every inbox and message action", async () => {
  const results = [
    await actions.createConversation("actor", ["friend"]), await actions.sendMessage("chat", "actor", "Draft"),
    await actions.archiveConversation("chat", "actor"), await actions.getConversations("actor"),
    await actions.editMessage("message", "actor", "Edit"), await actions.deleteMessage("message", "actor"),
    await actions.reactToMessage("message", "actor", "🌲"), await actions.getMessages("chat"),
    await actions.markAsRead("chat", "actor", "message"), await actions.getUnreadMessageCount("actor"),
    await actions.getOrCreateTripConversation("trip", "actor"), await actions.getMessage("message"),
    await actions.getConversation("chat"), await actions.syncMessages("chat"),
  ];
  for (const result of results) expect(result).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  expect(mocks.history).not.toHaveBeenCalled();
});
it("delegates historical authorization to the service snapshot and preserves denial", async () => {
  mocks.actor.mockResolvedValue("actor");
  mocks.history.mockResolvedValue({ success: false, data: [], nextCursor: null, code: "FORBIDDEN", error: "Conversation unavailable" });
  expect(await actions.getMessages("chat", "sequence:12", 15)).toMatchObject({ success: false, code: "FORBIDDEN" });
  expect(mocks.history).toHaveBeenCalledWith("chat", "actor", "sequence:12", 15);
});
