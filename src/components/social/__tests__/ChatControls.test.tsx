import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatInterface } from "@/components/social/ChatInterface";

const mocks = vi.hoisted(() => ({
  conversations: vi.fn(),
  messages: vi.fn(),
  sync: vi.fn(),
  conversation: vi.fn(),
  friends: vi.fn(),
  send: vi.fn(),
  edit: vi.fn(),
  archive: vi.fn(),
  create: vi.fn(),
  read: vi.fn(),
  error: vi.fn(),
  message: vi.fn(),
  remove: vi.fn(),
  react: vi.fn(),
}));
vi.mock("@/app/actions/messages", () => ({
  getConversations: mocks.conversations,
  getMessages: mocks.messages,
  getMessage: mocks.message,
  getConversation: mocks.conversation,
  syncMessages: async (id: string, cursor?: string) => {
    const result = await (mocks.sync.getMockImplementation()
      ? mocks.sync(id, cursor)
      : mocks.messages(id));
    return {
      removedIds: [],
      createdIds: result.data?.map((item: { id: string }) => item.id) ?? [],
      cursor: "1",
      hasMore: false,
      reset: false,
      nextCursor: null,
      ...result,
    };
  },
  sendMessage: mocks.send,
  editMessage: mocks.edit,
  archiveConversation: mocks.archive,
  createConversation: mocks.create,
  markAsRead: mocks.read,
  deleteMessage: mocks.remove,
  reactToMessage: mocks.react,
}));
vi.mock("@/app/actions/social", () => ({ getFriends: mocks.friends }));
vi.mock("sonner", () => ({
  toast: { error: mocks.error, success: vi.fn(), info: vi.fn() },
}));

const conversation = {
  id: "chat",
  name: "Weekend crew",
  isGroup: true,
  updatedAt: new Date(),
  createdAt: new Date(),
  tripId: null,
  participants: [
    {
      id: "member",
      userId: "owner",
      conversationId: "chat",
      lastReadAt: new Date(),
      isArchived: false,
      joinedAt: new Date(),
      user: {
        id: "owner",
        username: "owner",
        fullName: "Owner",
        avatarUrl: null,
      },
    },
  ],
  messages: [],
};
describe("chat controls", () => {
  it("does not let an old sidebar failure overwrite a newer conversation refresh", async () => {
    const chats = [conversation, { ...conversation, id: "chat-b", name: "Second crew" }];
    mocks.conversations.mockResolvedValue({ success: true, data: chats });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByLabelText("Message");
    let reject!: (error: Error) => void;
    mocks.conversations.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(reject).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: "Open Second crew" }));
    await waitFor(() => expect(mocks.conversations.mock.calls.length).toBeGreaterThanOrEqual(3));
    await act(async () => reject(new Error("offline")));
    expect(screen.queryByText("Could not load conversations. Try again.")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Chat with Second crew" })).toBeInTheDocument();
  });
  it("clears account drafts and ignores a rejected old sidebar request", async () => {
    const view = render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Private account draft");
    let reject!: (error: Error) => void;
    mocks.conversations.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(reject).toBeTruthy());
    mocks.conversations.mockResolvedValue({ success: true, data: [{ ...conversation, id: "other-chat", name: "Other account crew" }] });
    view.rerender(<ChatInterface currentUserId="other" initialConversationId="other-chat" />);
    await screen.findByLabelText("Message");
    await act(async () => reject(new Error("offline")));
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.queryByText("Could not load conversations. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
  });

  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears private sidebar previews and cursors on %s", async code => {
    mocks.conversations.mockResolvedValue({ success: true, data: [{ ...conversation, messages: [{ content: "Private sidebar preview" }] }], nextCursor: "older" });
    render(<ChatInterface currentUserId="owner" />);
    await screen.findByText("Private sidebar preview");
    mocks.conversations.mockResolvedValue({ success: false, code, error: "Inbox unavailable" });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(screen.queryByText("Private sidebar preview")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Load more conversations" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Inbox unavailable");
  });
  it("clears the inbox when a pagination request loses authorization", async () => {
    mocks.conversations.mockResolvedValueOnce({ success: true, data: [conversation], nextCursor: "older" }).mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Inbox unavailable" });
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "Load more conversations" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Inbox unavailable");
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more conversations" })).not.toBeInTheDocument();
  });
  it("ignores an old pagination rejection after changing accounts", async () => {
    let reject!: (reason: Error) => void;
    mocks.conversations.mockResolvedValueOnce({ success: true, data: [conversation], nextCursor: "older" }).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    const view = render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "Load more conversations" }));
    mocks.conversations.mockResolvedValue({ success: true, data: [] });
    view.rerender(<ChatInterface currentUserId="other" />);
    await act(async () => { reject(new Error("Offline")); });
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears the private inbox when archive returns %s", async code => {
    mocks.archive.mockResolvedValueOnce({ success: false, code, error: "Inbox unavailable" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Private draft");
    mocks.conversations.mockResolvedValue({ success: false, code, error: "Inbox unavailable" });
    await userEvent.click(screen.getByRole("button", { name: "Archive Weekend crew" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Inbox unavailable");
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation] });
    fireEvent(document, new Event("visibilitychange"));
    await userEvent.click(await screen.findByRole("button", { name: "Open Weekend crew" }));
    expect(await screen.findByLabelText("Message")).toHaveValue("");
  });
  it("clears private chats after an unauthenticated create", async () => {
    mocks.create.mockResolvedValueOnce({ success: false, code: "UNAUTHENTICATED", error: "Sign in again" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Private draft");
    mocks.conversations.mockResolvedValue({ success: false, code: "UNAUTHENTICATED", error: "Sign in again" });
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    await userEvent.click(await screen.findByRole("button", { name: /Alex$/ }));
    await userEvent.click(screen.getByRole("button", { name: "Start Chat (1)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in again");
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Alex$/ })).not.toBeInTheDocument();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears private chats after a friend-list %s denial", async code => {
    mocks.friends.mockResolvedValueOnce({ success: false, code, error: "Account unavailable" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Private draft");
    mocks.conversations.mockResolvedValue({ success: false, code, error: "Account unavailable" });
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Account unavailable");
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
  });
  it("refreshes stale chat friends and preserves the group name and authorized draft", async () => {
    const alex = { id: "friend", username: "alex", fullName: "Alex", avatarUrl: null };
    const sam = { id: "sam", username: "sam", fullName: "Sam", avatarUrl: null };
    mocks.friends.mockResolvedValueOnce({ success: true, data: [alex, sam] }).mockResolvedValueOnce({ success: true, data: [sam] }).mockResolvedValueOnce({ success: true, data: [alex, sam] });
    mocks.create.mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Choose current friends" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Authorized draft");
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    await userEvent.click(await screen.findByRole("button", { name: /Alex$/ }));
    await userEvent.click(screen.getByRole("button", { name: /Sam$/ }));
    await userEvent.type(screen.getByLabelText("Group name (optional)"), "Camp crew");
    await userEvent.click(screen.getByRole("button", { name: "Start Chat (2)" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Alex$/ })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Sam$/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Start Chat (1)" })).toBeEnabled();
    expect(screen.getByLabelText("Message")).toHaveValue("Authorized draft");
    await userEvent.click(screen.getByRole("button", { name: "Cancel new conversation" }));
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    await userEvent.click(await screen.findByRole("button", { name: /Alex$/ }));
    await userEvent.click(screen.getByRole("button", { name: /Sam$/ }));
    expect(screen.getByLabelText("Group name (optional)")).toHaveValue("Camp crew");
  });
  it("prevents duplicate archives and preserves a newly opened conversation", async () => {
    let finish!: (value: { success: boolean }) => void;
    mocks.archive.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const second = { ...conversation, id: "second", name: "Second crew" };
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation, second] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByLabelText("Message");
    const archive = screen.getByRole("button", { name: "Archive Weekend crew" });
    act(() => { fireEvent.click(archive); fireEvent.click(archive); });
    expect(mocks.archive).toHaveBeenCalledTimes(1);
    expect(archive).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Open Second crew" }));
    mocks.conversations.mockResolvedValue({ success: true, data: [second] });
    await act(async () => { finish({ success: true }); });
    expect(screen.getByRole("region", { name: "Chat with Second crew" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive Weekend crew" })).not.toBeInTheDocument();
  });
  it.each(["success", "reject"])("ignores an archive %s after changing accounts", async outcome => {
    let finish!: (value: { success: boolean }) => void;
    let reject!: (reason: Error) => void;
    mocks.archive.mockImplementationOnce(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }));
    const view = render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "Archive Weekend crew" }));
    mocks.conversations.mockClear();
    mocks.conversations.mockResolvedValue({ success: true, data: [] });
    view.rerender(<ChatInterface currentUserId="other" />);
    await screen.findByText(/No conversations yet/);
    const calls = mocks.conversations.mock.calls.length;
    await act(async () => { if (outcome === "success") finish({ success: true }); else reject(new Error("Offline")); });
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.conversations).toHaveBeenCalledTimes(calls);
  });

  it("fences an archive completion after the inbox loses authorization", async () => {
    let finish!: (value: { success: boolean }) => void;
    mocks.archive.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "Archive Weekend crew" }));
    mocks.conversations.mockResolvedValue({ success: false, code: "FORBIDDEN", error: "Inbox unavailable" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByRole("alert");
    const calls = mocks.conversations.mock.calls.length;
    await act(async () => { finish({ success: true }); });
    expect(mocks.conversations).toHaveBeenCalledTimes(calls);
    expect(screen.queryByRole("button", { name: "Open Weekend crew" })).not.toBeInTheDocument();
  });
  it("allows retrying a failed archive without removing the conversation", async () => {
    mocks.archive.mockResolvedValueOnce({ success: false, error: "Try again" });
    render(<ChatInterface currentUserId="owner" />);
    const archive = await screen.findByRole("button", { name: "Archive Weekend crew" });
    await userEvent.click(archive);
    expect(mocks.error).toHaveBeenCalledWith("Try again");
    expect(archive).toBeEnabled();
    await userEvent.click(archive);
    expect(mocks.archive).toHaveBeenCalledTimes(2);
  });

  it.each(["send", "older", "delete", "react"])("clears private messages and composition on an explicit %s denial", async operation => {
    const row = { id: "private", content: "Private pane text", senderId: "owner", sender: { id: "owner", username: "Owner", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.sync.mockResolvedValueOnce({ success: true, data: [row], cursor: "1", nextCursor: "older" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Private pane text");
    await userEvent.type(screen.getByLabelText("Message"), "Private draft");
    const denial = { success: false, code: "FORBIDDEN", error: "Conversation unavailable" };
    if (operation === "send") {
      mocks.send.mockResolvedValueOnce(denial);
      await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    } else if (operation === "older") {
      mocks.messages.mockResolvedValueOnce(denial);
      await userEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    } else {
      (operation === "delete" ? mocks.remove : mocks.react).mockResolvedValueOnce(denial);
      fireEvent.click(screen.getByLabelText("Message options"));
      await userEvent.click(screen.getByRole("button", { name: operation === "delete" ? "Delete" : "React" }));
    }
    expect(await screen.findByRole("alert")).toHaveTextContent("Conversation unavailable");
    expect(screen.queryByText("Private pane text")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.getByLabelText("Message")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Load older messages" })).not.toBeInTheDocument();
    fireEvent.submit(screen.getByLabelText("Message").closest("form")!);
    expect(mocks.send).toHaveBeenCalledTimes(operation === "send" ? 1 : 0);
  });
  it("refreshes a rejected tombstone reaction while preserving the compose draft", async () => {
    const row = { id: "stale", content: "Stale message", senderId: "owner", sender: { id: "owner", username: "Owner", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.sync.mockResolvedValueOnce({ success: true, data: [row], cursor: "1" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Stale message");
    await userEvent.type(screen.getByLabelText("Message"), "Keep compose draft");
    mocks.react.mockResolvedValueOnce({ success: false, code: "CONFLICT", error: "Message unavailable" });
    mocks.sync.mockResolvedValueOnce({ success: true, data: [{ ...row, deletedAt: new Date(), content: "This message was deleted" }], createdIds: [], cursor: "2" });
    fireEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "React" }));
    expect(await screen.findByText("This message was deleted")).toBeInTheDocument();
    expect(screen.queryByText("Stale message")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toHaveValue("Keep compose draft");
    expect(screen.getByLabelText("Message")).toBeEnabled();
    expect(mocks.react).toHaveBeenCalledTimes(1);
  });
  it.each(["success", "reject"])("ignores a late mutation %s after switching chats", async outcome => {
    let finish!: (value: { success: boolean }) => void;
    let reject!: (reason: Error) => void;
    mocks.react.mockImplementationOnce(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }));
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation, { ...conversation, id: "second", name: "Second crew" }] });
    mocks.sync.mockResolvedValue({ success: true, data: [{ id: "private", content: "Private pane text", senderId: "owner", sender: { id: "owner", username: "Owner", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] }] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Private pane text");
    fireEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "React" }));
    await userEvent.click(screen.getByRole("button", { name: "Open Second crew" }));
    await screen.findByRole("region", { name: "Chat with Second crew" });
    const calls = mocks.sync.mock.calls.length;
    await act(async () => { if (outcome === "success") finish({ success: true }); else reject(new Error("Offline")); });
    expect(mocks.sync).toHaveBeenCalledTimes(calls);
    expect(mocks.error).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Chat with Second crew" })).toBeInTheDocument();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sync.mockReset();
    mocks.conversation.mockResolvedValue({ success: false });
    Element.prototype.scrollIntoView = vi.fn();
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [conversation],
    });
    mocks.messages.mockResolvedValue({ success: true, data: [] });
    mocks.friends.mockResolvedValue({
      success: true,
      data: [
        { id: "friend", username: "alex", fullName: "Alex", avatarUrl: null },
      ],
    });
    mocks.read.mockResolvedValue({ success: true });
    mocks.send.mockResolvedValue({ success: true });
    mocks.archive.mockResolvedValue({ success: true });
    mocks.create.mockResolvedValue({ success: true, data: conversation });
    mocks.message.mockResolvedValue({ success: false });
    mocks.edit.mockResolvedValue({ success: true });
  });
  it.each(["soft", "hard"] as const)("keeps the reply draft after a %s deleted target syncs", async deletion => {
    const target = { id: "reply-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Keep reply draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    mocks.sync.mockResolvedValue({ success: true, data: deletion === "soft" ? [{ ...target, deletedAt: new Date(), content: "This message was deleted" }] : [], removedIds: deletion === "hard" ? [target.id] : [], createdIds: [], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByText("The message you were replying to was deleted. Your draft is kept.")).toBeInTheDocument();
    expect(input).toHaveValue("Keep reply draft");
    expect(screen.queryByRole("button", { name: "Cancel reply or edit" })).not.toBeInTheDocument();
    expect(mocks.send).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(mocks.send).toHaveBeenCalledWith("chat", "owner", "Keep reply draft", undefined, expect.any(String));
  });
  it("keeps a deleted edit blocked until explicitly cancelled and restores the compose draft", async () => {
    const target = { id: "edit-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Original compose draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.clear(input); await userEvent.type(input, "Keep edit text");
    mocks.sync.mockResolvedValue({ success: true, data: [], removedIds: [target.id], createdIds: [], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByText(/Your edit text is kept/)).toBeInTheDocument();
    expect(input).toHaveValue("Keep edit text");
    expect(screen.getByRole("button", { name: "Save message" })).toBeDisabled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.edit).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel reply or edit" }));
    expect(input).toHaveValue("Original compose draft");
    expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
  });
  it("blocks a deleted edit rejected before sync and restores the compose draft on cancel", async () => {
    const target = { id: "edit-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    mocks.edit.mockResolvedValue({ success: false, code: "CONFLICT", error: "This message was deleted." });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Original compose draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.clear(input); await userEvent.type(input, "Keep edit text");
    await userEvent.click(screen.getByRole("button", { name: "Save message" }));
    expect(await screen.findByText(/Your edit text is kept/)).toBeInTheDocument();
    expect(input).toHaveValue("Keep edit text");
    expect(screen.getByRole("button", { name: "Save message" })).toBeDisabled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.edit).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel reply or edit" }));
    expect(input).toHaveValue("Original compose draft");
    expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
  });
  it("clears private content and the saved compose draft after an edit access denial", async () => {
    const target = { id: "edit-target", content: "Private target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    mocks.edit.mockResolvedValue({ success: false, code: "FORBIDDEN", error: "Conversation unavailable" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Private compose draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Save message" }));
    await screen.findByText("Conversation unavailable");
    expect(screen.queryByText("Private target")).not.toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(input).toBeDisabled();
    expect(screen.queryByLabelText("Cancel reply or edit")).not.toBeInTheDocument();
  });
  it("restores an updated reply preview after cancelling an edit", async () => {
    const target = { id: "reply-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Keep draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    mocks.sync.mockResolvedValue({ success: true, data: [{ ...target, content: "Changed target" }], createdIds: [], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByText("Changed target");
    await userEvent.click(screen.getByLabelText("Cancel reply or edit"));
    expect(screen.getByText("Replying to owner: Changed target")).toBeInTheDocument();
    expect(input).toHaveValue("Keep draft");
  });
  it("keeps a reply to an older message when a history reset omits that target", async () => {
    const target = { id: "reply-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Keep draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    mocks.sync.mockResolvedValue({ success: true, data: [], removedIds: [], createdIds: [], cursor: "2", reset: true });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(screen.queryByText("Original target", { selector: "p" })).not.toBeInTheDocument());
    expect(screen.getByText("Replying to owner: Original target")).toBeInTheDocument();
    expect(input).toHaveValue("Keep draft");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("updates selected reply previews without dropping a draft when the target is edited", async () => {
    const target = { id: "reply-target", content: "Original target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Keep draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    mocks.sync.mockResolvedValue({ success: true, data: [{ ...target, content: "Changed target" }], createdIds: [], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(screen.getByText("Replying to owner: Changed target")).toBeInTheDocument());
    expect(input).toHaveValue("Keep draft");
  });
  it("restores the compose draft after canceling or saving a message edit, even if the refresh read fails", async () => {
    const own = {
      id: "own-message",
      content: "Old message",
      senderId: "owner",
      sender: {
        id: "owner",
        username: "owner",
        fullName: "Owner",
        avatarUrl: null,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      reactions: [],
    };
    mocks.messages.mockResolvedValue({ success: true, data: [own] });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Bring spare fuel");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(input).toHaveValue("Old message");
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel reply or edit" }),
    );
    expect(input).toHaveValue("Bring spare fuel");
    expect(input).toHaveFocus();
    await userEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.clear(input);
    await userEvent.type(input, "Updated message");
    mocks.message.mockRejectedValueOnce(new Error("Refresh failed"));
    await userEvent.click(screen.getByRole("button", { name: "Save message" }));
    await waitFor(() => expect(input).toHaveValue("Bring spare fuel"));
    expect(mocks.edit).toHaveBeenCalledWith(
      "own-message",
      "owner",
      "Updated message",
    );
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it("preserves the compose draft when leaving a conversation during an edit", async () => {
    const own = {
      id: "own-message",
      content: "Old message",
      senderId: "owner",
      sender: {
        id: "owner",
        username: "owner",
        fullName: "Owner",
        avatarUrl: null,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      reactions: [],
    };
    mocks.messages.mockResolvedValue({ success: true, data: [own] });
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [
        conversation,
        { ...conversation, id: "other", name: "Other crew" },
      ],
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Unsent plan");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Other crew" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Weekend crew" }),
    );
    expect(await screen.findByRole("textbox", { name: "Message" })).toHaveValue(
      "Unsent plan",
    );
  });
  it("sends once when submit events arrive in the same render", async () => {
    let finish!: (value: unknown) => void;
    mocks.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "One message");
    act(() => {
      fireEvent.submit(input.closest("form")!);
      fireEvent.submit(input.closest("form")!);
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    await act(async () => finish({ success: true }));
  });

  it("opens the conversation selected by the trip-chat link", async () => {
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    expect(await screen.findByLabelText("Message")).toBeInTheDocument();
    await waitFor(() => expect(mocks.messages).toHaveBeenCalledWith("chat"));
  });

  it("preserves the draft when sending fails and clears it only after success", async () => {
    mocks.send.mockResolvedValueOnce({
      success: false,
      error: "Could not send",
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Meet at the trailhead");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Could not send"),
    );
    expect(input).toHaveValue("Meet at the trailhead");
    expect(input).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Retry delivery" }));
    await waitFor(() => expect(input).toHaveValue(""));
  });

  it("keeps the draft when the request rejects", async () => {
    mocks.send.mockRejectedValueOnce(new Error("offline"));
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Saved draft");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(input).toHaveValue("Saved draft");
  });

  it("allows keyboard selection of a friend for a new conversation", async () => {
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New conversation" }),
    );
    const friend = await screen.findByRole("button", { name: /Alex/ });
    friend.focus();
    await userEvent.keyboard("{Enter}");
    expect(friend).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(
      screen.getByRole("button", { name: "Start Chat (1)" }),
    );
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith("owner", ["friend"], ""),
    );
  });
  it("locks new conversation choices and cancellation while a synchronous create is pending", async () => {
    let finish!: (value: unknown) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mocks.friends.mockResolvedValue({
      success: true,
      data: [
        { id: "friend", username: "alex", fullName: "Alex", avatarUrl: null },
        { id: "sam", username: "sam", fullName: "Sam", avatarUrl: null },
      ],
    });
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New conversation" }),
    );
    const alex = await screen.findByRole("button", { name: /Alex$/ });
    const sam = screen.getByRole("button", { name: /Sam$/ });
    await userEvent.click(alex);
    await userEvent.click(sam);
    const name = screen.getByLabelText("Group name (optional)");
    await userEvent.type(name, "Weekend crew");
    const start = screen.getByRole("button", { name: "Start Chat (2)" });
    act(() => {
      fireEvent.click(start);
      fireEvent.click(start);
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(
      "owner",
      ["friend", "sam"],
      "Weekend crew",
    );
    expect(alex).toBeDisabled();
    expect(sam).toBeDisabled();
    expect(name).toBeDisabled();
    const cancel = screen.getByRole("button", {
      name: "Cancel new conversation",
    });
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    expect(screen.getByLabelText("Group name (optional)")).toHaveValue(
      "Weekend crew",
    );
    await act(async () => finish({ success: true, data: conversation }));
    expect(
      await screen.findByRole("textbox", { name: "Message" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Group name (optional)"),
    ).not.toBeInTheDocument();
  });
  it("retains new conversation selections after failure and re-enables a safe retry", async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: "Could not create chat.",
    });
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New conversation" }),
    );
    const alex = await screen.findByRole("button", { name: /Alex$/ });
    await userEvent.click(alex);
    await userEvent.click(
      screen.getByRole("button", { name: "Start Chat (1)" }),
    );
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Could not create chat."),
    );
    expect(alex).toHaveAttribute("aria-pressed", "true");
    expect(alex).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Cancel new conversation" }),
    ).toBeEnabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Start Chat (1)" }),
    );
    expect(
      await screen.findByRole("textbox", { name: "Message" }),
    ).toBeInTheDocument();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenLastCalledWith("owner", ["friend"], "");
  });
  it("keeps drafts separate when switching conversations", async () => {
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [
        conversation,
        { ...conversation, id: "chat-b", name: "Second crew" },
      ],
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await userEvent.type(
      await screen.findByLabelText("Message"),
      "For weekend crew",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Second crew" }),
    );
    expect(screen.getByLabelText("Message")).toHaveValue("");
    await userEvent.type(screen.getByLabelText("Message"), "For second crew");
    await userEvent.click(
      screen.getByRole("button", { name: "Open Weekend crew" }),
    );
    expect(screen.getByLabelText("Message")).toHaveValue("For weekend crew");
  });
  it("ignores late responses from a conversation that has been closed", async () => {
    let finish!: (value: unknown) => void;
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [
        conversation,
        { ...conversation, id: "chat-b", name: "Second crew" },
      ],
    });
    mocks.messages.mockImplementation((id: string) =>
      id === "chat"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve({ success: true, data: [] }),
    );
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await screen.findByLabelText("Message");
    await userEvent.click(
      screen.getByRole("button", { name: "Open Second crew" }),
    );
    await act(async () =>
      finish({
        success: true,
        data: [
          {
            id: "late",
            content: "Wrong conversation",
            senderId: "owner",
            sender: {
              id: "owner",
              username: "owner",
              fullName: null,
              avatarUrl: null,
            },
            createdAt: new Date(),
            updatedAt: new Date(),
            reactions: [],
          },
        ],
      }),
    );
    expect(screen.queryByText("Wrong conversation")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Chat with Second crew" }),
    ).toBeInTheDocument();
  });
  it("loads older messages and preserves them during a live refresh", async () => {
    const message = (id: string, content: string) => ({
      id,
      content,
      senderId: "owner",
      sender: {
        id: "owner",
        username: "owner",
        fullName: null,
        avatarUrl: null,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      reactions: [],
    });
    mocks.messages.mockImplementation((_: string, cursor?: string) =>
      Promise.resolve(
        cursor
          ? {
              success: true,
              data: [message("old", "Older history")],
              nextCursor: null,
            }
          : {
              success: true,
              data: [message("latest", "Latest message")],
              nextCursor: "older-page",
            },
      ),
    );
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Load older messages" }),
    );
    expect(await screen.findByText("Older history")).toBeInTheDocument();
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() =>
      expect(mocks.messages).toHaveBeenCalledWith("chat", "older-page"),
    );
    expect(screen.getByText("Older history")).toBeInTheDocument();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears private content and drafts on read marker %s", async code => {
    let finish!: (value: unknown) => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    mocks.messages.mockResolvedValue({ success: true, data: [{ id: "private-read", content: "Private read text", senderId: "friend", sender: { id: "friend", username: "friend", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] }], nextCursor: "older" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Private read text");
    await waitFor(() => expect(finish).toBeTruthy());
    await userEvent.type(screen.getByLabelText("Message"), "Private read draft");
    await act(async () => finish({ success: false, code, error: "Read access unavailable" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Read access unavailable");
    expect(screen.queryByText("Private read text")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.getByLabelText("Message")).toBeDisabled();
  });
  it("ignores a late read success after another operation denies access", async () => {
    let finish!: (value: unknown) => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    mocks.messages.mockResolvedValue({ success: true, data: [{ id: "private-read", content: "Private read text", senderId: "friend", sender: { id: "friend", username: "friend", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] }] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Private read text");
    await waitFor(() => expect(finish).toBeTruthy());
    mocks.send.mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Send access unavailable" });
    await userEvent.type(screen.getByLabelText("Message"), "Draft");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("alert");
    const count = mocks.conversations.mock.calls.length;
    await act(async () => finish({ success: true }));
    expect(mocks.conversations).toHaveBeenCalledTimes(count);
    expect(screen.getByLabelText("Message")).toBeDisabled();
  });
  it("ignores a late read success after switching chats", async () => {
    let finish!: (value: unknown) => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation, { ...conversation, id: "second-read", name: "Other crew" }] });
    mocks.messages.mockResolvedValue({ success: true, data: [{ id: "private-read", content: "Private read text", senderId: "friend", sender: { id: "friend", username: "friend", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] }] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await screen.findByText("Private read text");
    await waitFor(() => expect(finish).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: "Open Other crew" }));
    await screen.findByRole("region", { name: "Chat with Other crew" });
    const count = mocks.conversations.mock.calls.length;
    await act(async () => finish({ success: true }));
    expect(mocks.conversations).toHaveBeenCalledTimes(count);
  });
  it("marks newly fetched messages read while the conversation remains open", async () => {
    const message = (id: string) => ({
      id,
      content: id,
      senderId: "friend",
      sender: {
        id: "friend",
        username: "friend",
        fullName: null,
        avatarUrl: null,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      reactions: [],
    });
    mocks.messages.mockResolvedValue({
      success: true,
      data: [message("first")],
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await waitFor(() =>
      expect(mocks.read).toHaveBeenCalledWith("chat", "owner", "first"),
    );
    mocks.messages.mockResolvedValue({
      success: true,
      data: [message("second")],
    });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() =>
      expect(mocks.read).toHaveBeenCalledWith("chat", "owner", "second"),
    );
  });
  it("retries the exact pending reply after sync clears its deleted target", async () => {
    const target = { id: "target", content: "Target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    mocks.send.mockRejectedValueOnce(new Error("lost response"));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Original reply");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() => expect(input).toBeEnabled());
    mocks.sync.mockResolvedValue({ success: true, data: [{ ...target, deletedAt: new Date(), content: "This message was deleted" }], createdIds: [], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByText(/message you were replying to was deleted/);
    expect(screen.getByRole("button", { name: "Retry delivery" })).toBeEnabled();
    await userEvent.clear(input); await userEvent.type(input, "New draft");
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1]).toEqual(mocks.send.mock.calls[0]);
    expect(input).toHaveValue("New draft");
  });
  it.each(["success", "failure"] as const)("releases a synced delivery while its request hangs and ignores its late %s during a newer send", async outcome => {
    let finishOld!: (value: { success: boolean }) => void;
    let rejectOld!: (error: Error) => void;
    let finishNew!: (value: { success: boolean }) => void;
    mocks.send.mockImplementationOnce(() => new Promise((resolve, reject) => { finishOld = resolve; rejectOld = reject; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "First message");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(input).toBeDisabled();
    const delivered = { id: "first", content: "First message", clientMessageId: mocks.send.mock.calls[0][4], senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.sync.mockResolvedValue({ success: true, data: [delivered], createdIds: [delivered.id], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByText("Your previous message was delivered.");
    expect(input).toBeEnabled();
    expect(input).toHaveValue("");
    await userEvent.type(input, "Second message");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(input).toBeDisabled();
    await act(async () => { if (outcome === "success") finishOld({ success: true }); else rejectOld(new Error("late failure")); });
    expect(input).toBeDisabled();
    expect(input).toHaveValue("Second message");
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(2);
    await act(async () => finishNew({ success: true }));
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue("");
  });
  it("ignores a late transport failure after sync acknowledges the pending reply", async () => {
    const target = { id: "target", content: "Target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    let reject!: (error: Error) => void;
    mocks.send.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Original reply");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    const delivered = { ...target, id: "delivered", content: "Original reply", clientMessageId: mocks.send.mock.calls[0][4] };
    mocks.sync.mockResolvedValue({ success: true, data: [{ ...target, deletedAt: new Date(), content: "This message was deleted" }, delivered], createdIds: [delivered.id], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByText("Your previous message was delivered.");
    await act(async () => reject(new Error("late")));
    expect(input).toHaveValue("");
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])("acknowledges a synced pending delivery and preserves edited draft=%s", async edited => {
    mocks.send.mockRejectedValueOnce(new Error("lost response"));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Original draft");
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() => expect(input).toBeEnabled());
    if (edited) { await userEvent.clear(input); await userEvent.type(input, "New draft"); }
    const delivered = { id: "delivery", clientMessageId: mocks.send.mock.calls[0][4], content: "Original draft", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.sync.mockResolvedValue({ success: true, data: [delivered], createdIds: [delivered.id], cursor: "2" });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByText("Your previous message was delivered.");
    expect(input).toHaveValue(edited ? "New draft" : "");
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("offers a deliberate nonreply send only after the exact retry is definitely rejected", async () => {
    const target = { id: "target", content: "Target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    mocks.send.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ success: false, code: "BAD_REQUEST", error: "Reply unavailable" });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Keep draft");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() => expect(input).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    const explicit = await screen.findByRole("button", { name: "Send without reply" });
    expect(mocks.send.mock.calls[1]).toEqual(mocks.send.mock.calls[0]);
    expect(screen.getByRole("button", { name: /Send message|Retry delivery/ })).toBeDisabled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    await userEvent.click(explicit);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    expect(mocks.send.mock.calls[2][3]).toBeUndefined();
    expect(mocks.send.mock.calls[2][4]).not.toBe(mocks.send.mock.calls[0][4]);
  });
  it("reuses a retry identifier if delivery fails after sending", async () => {
    mocks.send.mockRejectedValueOnce(new Error("connection lost"));
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await userEvent.type(await screen.findByLabelText("Message"), "Retry this");
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Send message|Retry delivery/ }),
      ).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole("button", { name: /Send message|Retry delivery/ }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[0][4]).toBeTruthy();
    expect(mocks.send.mock.calls[0][4]).toBe(mocks.send.mock.calls[1][4]);
  });
  it("retries the failed friend fetch without reloading conversations", async () => {
    mocks.friends.mockRejectedValueOnce(new Error("offline"));
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New conversation" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load friends",
    );
    const conversationRequests = mocks.conversations.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: /Alex/ }),
    ).toBeInTheDocument();
    expect(mocks.friends).toHaveBeenCalledTimes(2);
    expect(mocks.conversations).toHaveBeenCalledTimes(conversationRequests);
  });
  it("marks fetched messages read only after the reader returns to the bottom", async () => {
    let resolve!: (value: unknown) => void;
    mocks.messages.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const history = await screen.findByLabelText("Message history");
    Object.defineProperties(history, {
      scrollHeight: { value: 1000, configurable: true },
      clientHeight: { value: 100, configurable: true },
      scrollTop: { value: 0, writable: true, configurable: true },
    });
    await act(async () =>
      resolve({
        success: true,
        data: [
          {
            id: "unseen",
            sequence: 1,
            content: "New incoming message",
            senderId: "friend",
            sender: {
              id: "friend",
              username: "Friend",
              fullName: null,
              avatarUrl: null,
            },
            createdAt: new Date(),
            updatedAt: new Date(),
            reactions: [],
          },
        ],
      }),
    );
    expect(await screen.findByText("New incoming message")).toBeInTheDocument();
    expect(mocks.read).not.toHaveBeenCalled();
    history.scrollTop = 900;
    fireEvent.scroll(history);
    await waitFor(() =>
      expect(mocks.read).toHaveBeenCalledWith("chat", "owner", "unseen"),
    );
  });
  it.each(["edited", "deleted"])(
    "refreshes %s messages in history the reader loaded",
    async (operation) => {
      let changed = false;
      const message = (id: string, sequence: number, content: string) => ({
        id,
        sequence,
        content,
        senderId: "owner",
        sender: {
          id: "owner",
          username: "Owner",
          fullName: null,
          avatarUrl: null,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
        reactions: [],
      });
      mocks.messages.mockImplementation((_: string, cursor?: string) =>
        Promise.resolve(
          cursor
            ? {
                success: true,
                data: [
                  {
                    ...message(
                      "older",
                      1,
                      changed
                        ? operation === "deleted"
                          ? "Message deleted"
                          : "Updated old message"
                        : "Original old message",
                    ),
                    deletedAt:
                      changed && operation === "deleted" ? new Date() : null,
                  },
                ],
                nextCursor: null,
              }
            : {
                success: true,
                data: [message("latest", 31, "Latest message")],
                nextCursor: "older-page",
              },
        ),
      );
      render(
        <ChatInterface currentUserId="owner" initialConversationId="chat" />,
      );
      await userEvent.click(
        await screen.findByRole("button", { name: "Load older messages" }),
      );
      expect(
        await screen.findByText("Original old message"),
      ).toBeInTheDocument();
      changed = true;
      mocks.sync.mockResolvedValue({
        success: true,
        data: [
          {
            ...message(
              "older",
              1,
              operation === "deleted"
                ? "Message deleted"
                : "Updated old message",
            ),
            deletedAt: operation === "deleted" ? new Date() : null,
          },
        ],
        createdIds: [],
        cursor: "2",
      });
      fireEvent(document, new Event("visibilitychange"));
      expect(
        await screen.findByText(
          operation === "deleted" ? "Message deleted" : "Updated old message",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Original old message"),
      ).not.toBeInTheDocument();
    },
  );

  it("returns to the conversation list and restores an unsent multiline draft", async () => {
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByLabelText("Message");
    fireEvent.change(input, {
      target: { value: "Meet Saturday\nBring the tent" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Back to conversations" }),
    );
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Open Weekend crew" }),
    );
    expect(await screen.findByLabelText("Message")).toHaveValue(
      "Meet Saturday\nBring the tent",
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("uses one delta request per idle refresh without rereading 300 loaded historical messages", async () => {
    // Control interval ticks while keeping user-event and waitFor timers real.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const row = (id: string, sequence: number) => ({
        id,
        sequence,
        content: id,
        senderId: "owner",
        sender: {
          id: "owner",
          username: "Owner",
          fullName: null,
          avatarUrl: null,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
        reactions: [],
      });
      mocks.sync
        .mockResolvedValueOnce({
          success: true,
          data: [row("latest", 301)],
          nextCursor: "history",
          cursor: "301",
        })
        .mockResolvedValue({ success: true, data: [], cursor: "301" });
      mocks.messages.mockResolvedValue({
        success: true,
        data: Array.from({ length: 300 }, (_, i) => row(`history-${i}`, i + 1)),
        nextCursor: null,
      });
      render(
        <ChatInterface currentUserId="owner" initialConversationId="chat" />,
      );
      await userEvent.click(
        await screen.findByRole("button", { name: "Load older messages" }),
      );
      await screen.findByText("history-0");
      expect(mocks.messages).toHaveBeenCalledTimes(1);
      for (let tick = 0; tick < 3; tick++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000);
        });
        expect(mocks.sync).toHaveBeenCalledTimes(tick + 2);
      }
      expect(mocks.messages).toHaveBeenCalledTimes(1);
      expect(
        mocks.sync.mock.calls.slice(1).every((call) => call[1] === "301"),
      ).toBe(true);
      expect(screen.getByText("history-0")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resets expired history and resolves a conversation beyond the first sidebar page", async () => {
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [{ ...conversation, id: "first", name: "First crew" }],
      nextCursor: "next-sidebar",
    });
    mocks.conversation.mockResolvedValue({ success: true, data: conversation });
    mocks.sync
      .mockResolvedValueOnce({
        success: true,
        data: [],
        cursor: "0",
        nextCursor: "older",
      })
      .mockResolvedValue({
        success: true,
        data: [],
        reset: true,
        cursor: "2500",
        nextCursor: "reset-older",
      });
    mocks.messages.mockResolvedValue({
      success: true,
      data: [
        {
          id: "ancient",
          content: "Loaded history",
          senderId: "owner",
          sender: {
            id: "owner",
            username: "Owner",
            fullName: null,
            avatarUrl: null,
          },
          createdAt: new Date(),
          updatedAt: new Date(),
          reactions: [],
        },
      ],
      nextCursor: null,
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Load older messages" }),
    );
    await screen.findByText("Loaded history");
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() =>
      expect(screen.queryByText("Loaded history")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: "Load older messages" }),
    ).toBeInTheDocument();
    mocks.conversations.mockResolvedValueOnce({
      success: true,
      data: [{ ...conversation, id: "last", name: "Last crew" }],
      nextCursor: null,
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Load more conversations" }),
    );
    expect(
      await screen.findByRole("button", { name: "Open Last crew" }),
    ).toBeInTheDocument();
    expect(mocks.conversations).toHaveBeenCalledWith("owner", "next-sidebar");
  });

  it("clears inaccessible loaded sidebar history and refreshes latest previews", async () => {
    mocks.conversations.mockResolvedValueOnce({
      success: true,
      data: [conversation],
      nextCursor: "older-conversations",
    });
    render(<ChatInterface currentUserId="owner" />);
    mocks.conversations.mockResolvedValueOnce({
      success: true,
      data: [
        {
          ...conversation,
          id: "departed",
          name: "Departed crew",
          messages: [
            {
              id: "private",
              content: "Old private preview",
              senderId: "friend",
              createdAt: new Date(),
            },
          ],
        },
      ],
      nextCursor: null,
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Load more conversations" }),
    );
    await screen.findByText("Old private preview");
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [
        {
          ...conversation,
          messages: [
            {
              id: "latest",
              content: "Edited latest preview",
              senderId: "friend",
              createdAt: new Date(),
            },
          ],
        },
      ],
      nextCursor: null,
    });
    fireEvent(document, new Event("visibilitychange"));
    expect(
      await screen.findByText("Edited latest preview"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Old private preview")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open Departed crew" }),
    ).not.toBeInTheDocument();
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [conversation],
      nextCursor: null,
    });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() =>
      expect(
        screen.queryByText("Edited latest preview"),
      ).not.toBeInTheDocument(),
    );
  });

  it("keeps an out-of-page active pane mounted during sidebar validation", async () => {
    const row = (id: string) => ({
      id,
      content: id,
      senderId: "owner",
      sender: {
        id: "owner",
        username: "Owner",
        fullName: null,
        avatarUrl: null,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      reactions: [],
    });
    mocks.conversations.mockResolvedValue({
      success: true,
      data: [{ ...conversation, id: "first", name: "First crew" }],
      nextCursor: null,
    });
    mocks.conversation.mockResolvedValue({ success: true, data: conversation });
    mocks.sync.mockResolvedValue({
      success: true,
      data: [row("latest")],
      cursor: "1",
      nextCursor: "older",
    });
    mocks.messages.mockResolvedValue({
      success: true,
      data: [row("Older retained history")],
      nextCursor: null,
    });
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Unsent draft");
    await userEvent.click(
      await screen.findByRole("button", { name: "Load older messages" }),
    );
    await screen.findByText("Older retained history");
    let finish!: (value: unknown) => void;
    mocks.conversation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(input);
    expect(screen.getByText("Older retained history")).toBeInTheDocument();
    await act(async () => finish({ success: true, data: conversation }));
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(input);
    expect(input).toHaveValue("Unsent draft");
    expect(screen.getByText("Older retained history")).toBeInTheDocument();
  });

  it.each(["FORBIDDEN", "UNAUTHENTICATED"])(
    "clears private messages and disables composition on %s sync even if sidebar fails",
    async (code) => {
      mocks.sync.mockResolvedValueOnce({
        success: true,
        data: [
          {
            id: "private",
            content: "Private message text",
            senderId: "owner",
            sender: {
              id: "owner",
              username: "Owner",
              fullName: null,
              avatarUrl: null,
            },
            createdAt: new Date(),
            updatedAt: new Date(),
            reactions: [],
          },
        ],
        cursor: "1",
        nextCursor: "older",
      });
      render(
        <ChatInterface currentUserId="owner" initialConversationId="chat" />,
      );
      await screen.findByText("Private message text");
      const input = screen.getByRole("textbox", { name: "Message" });
      await userEvent.type(input, "Saved compose draft");
      mocks.conversations.mockResolvedValue({
        success: false,
        error: "Sidebar unavailable",
      });
      mocks.sync.mockResolvedValue({
        success: false,
        code,
        error: "This conversation is unavailable.",
      });
      fireEvent(document, new Event("visibilitychange"));
      await waitFor(() =>
        expect(
          screen.queryByText("Private message text"),
        ).not.toBeInTheDocument(),
      );
      expect(input).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "Send message" }),
      ).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "Load older messages" }),
      ).not.toBeInTheDocument();
      expect(input).toHaveValue("");
      fireEvent.submit(input.closest("form")!);
      expect(mocks.send).not.toHaveBeenCalled();
    },
  );

  it("allows only one pending toggle for a reaction and permits retry after failure", async () => {
    const target = { id: "target", content: "React here", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [{ emoji: "👍", user: { id: "friend", username: "friend" } }] };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    let reject!: (error: Error) => void;
    mocks.react.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValue({ success: true });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const reaction = await screen.findByRole("button", { name: "👍 1" });
    act(() => { fireEvent.click(reaction); fireEvent.click(reaction); });
    expect(mocks.react).toHaveBeenCalledTimes(1);
    expect(mocks.react).toHaveBeenCalledWith("target", "owner", "👍");
    await act(async () => reject(new Error("offline")));
    expect(mocks.error).toHaveBeenCalledWith("Could not update message.");
    const before = mocks.messages.mock.calls.length;
    await userEvent.click(reaction);
    await waitFor(() => expect(mocks.react).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mocks.messages.mock.calls.length).toBeGreaterThan(before));
  });
  it("allows different reaction toggles while one reaction is pending", async () => {
    const target = { id: "target", content: "React here", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: ["👍", "❤️"].map(emoji => ({ emoji, user: { id: "friend", username: "friend" } })) };
    mocks.messages.mockResolvedValue({ success: true, data: [target] });
    let finish!: (result: { success: boolean }) => void;
    mocks.react.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue({ success: true });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    fireEvent.click(await screen.findByRole("button", { name: "👍 1" }));
    fireEvent.click(screen.getByRole("button", { name: "❤️ 1" }));
    expect(mocks.react).toHaveBeenCalledTimes(2);
    await act(async () => finish({ success: true }));
  });
  it("retains an exact pending reply across conversation switches and leaves other chats independent", async () => {
    const target = { id: "target", content: "Target", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    const other = { ...conversation, id: "other", name: "Other crew" };
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation, other] });
    mocks.messages.mockImplementation(async (id: string) => ({ success: true, data: id === "chat" ? [target] : [] }));
    mocks.send.mockRejectedValueOnce(new Error("lost response"));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    let input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Pending reply");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("button", { name: "Retry delivery" });
    const original = mocks.send.mock.calls[0];
    await userEvent.click(screen.getByRole("button", { name: "Open Other crew" }));
    input = await screen.findByLabelText("Message");
    expect(input).toHaveValue("");
    await userEvent.type(input, "Other draft");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1][0]).toBe("other");
    await userEvent.click(screen.getByRole("button", { name: "Open Weekend crew" }));
    input = await screen.findByLabelText("Message");
    expect(input).toHaveValue("Pending reply");
    await userEvent.click(screen.getByRole("button", { name: "Retry delivery" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    expect(mocks.send.mock.calls[2]).toEqual(original);
    expect(input).toHaveValue("");
  });
  it("acknowledges a retained pending delivery when reopening its conversation", async () => {
    mocks.send.mockRejectedValueOnce(new Error("lost response"));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    await userEvent.type(input, "Pending message");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("button", { name: "Retry delivery" });
    await userEvent.click(screen.getByRole("button", { name: "Back to conversations" }));
    const delivered = { id: "delivered", content: "Pending message", clientMessageId: mocks.send.mock.calls[0][4], senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [delivered] });
    await userEvent.click(screen.getByRole("button", { name: "Open Weekend crew" }));
    await screen.findByText("Your previous message was delivered.");
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Retry delivery" })).not.toBeInTheDocument();
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("drops pending deliveries when the displayed account changes", async () => {
    mocks.send.mockRejectedValueOnce(new Error("lost response"));
    const page = render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.type(await screen.findByLabelText("Message"), "Owner draft");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("button", { name: "Retry delivery" });
    const oldKey = mocks.send.mock.calls[0][4];
    page.rerender(<ChatInterface currentUserId="new-owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    expect(input).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Retry delivery" })).not.toBeInTheDocument();
    await userEvent.type(input, "New account draft");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1][1]).toBe("new-owner");
    expect(mocks.send.mock.calls[1][4]).not.toBe(oldKey);
  });
  it("does not let an old send response clear a newer draft after leaving and reopening chat", async () => {
    let finish!: (value: unknown) => void;
    mocks.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    let input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Original pending message");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    await userEvent.click(
      screen.getByRole("button", { name: "Back to conversations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Weekend crew" }),
    );
    input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.clear(input);
    await userEvent.type(input, "New draft after returning");
    await act(async () => finish({ success: true }));
    expect(input).toHaveValue("New draft after returning");
  });
});
