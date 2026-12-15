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
  friends: vi.fn(),
  send: vi.fn(),
  edit: vi.fn(),
  archive: vi.fn(),
  create: vi.fn(),
  read: vi.fn(),
  error: vi.fn(),
  message: vi.fn(),
}));
vi.mock("@/app/actions/messages", () => ({
  getConversations: mocks.conversations,
  getMessages: mocks.messages,
  getMessage: mocks.message,
  sendMessage: mocks.send,
  editMessage: mocks.edit,
  archiveConversation: mocks.archive,
  createConversation: mocks.create,
  markAsRead: mocks.read,
  deleteMessage: vi.fn(),
  reactToMessage: vi.fn(),
}));
vi.mock("@/app/actions/social", () => ({ getFriends: mocks.friends }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn() } }));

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
  beforeEach(() => {
    vi.clearAllMocks();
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
  it("restores the compose draft after canceling or saving a message edit, even if the refresh read fails", async () => {
    const own = { id: "own-message", content: "Old message", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [own] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Bring spare fuel");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(input).toHaveValue("Old message");
    await userEvent.click(screen.getByRole("button", { name: "Cancel reply or edit" }));
    expect(input).toHaveValue("Bring spare fuel");
    expect(input).toHaveFocus();
    await userEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.clear(input); await userEvent.type(input, "Updated message");
    mocks.message.mockRejectedValueOnce(new Error("Refresh failed"));
    await userEvent.click(screen.getByRole("button", { name: "Save message" }));
    await waitFor(() => expect(input).toHaveValue("Bring spare fuel"));
    expect(mocks.edit).toHaveBeenCalledWith("own-message", "owner", "Updated message");
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it("preserves the compose draft when leaving a conversation during an edit", async () => {
    const own = { id: "own-message", content: "Old message", senderId: "owner", sender: { id: "owner", username: "owner", fullName: "Owner", avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] };
    mocks.messages.mockResolvedValue({ success: true, data: [own] });
    mocks.conversations.mockResolvedValue({ success: true, data: [conversation, { ...conversation, id: "other", name: "Other crew" }] });
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Unsent plan");
    await userEvent.click(await screen.findByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Open Other crew" }));
    await userEvent.click(screen.getByRole("button", { name: "Open Weekend crew" }));
    expect(await screen.findByRole("textbox", { name: "Message" })).toHaveValue("Unsent plan");
  });
  it("sends once when submit events arrive in the same render", async () => {
    let finish!: (value: unknown) => void;
    mocks.send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByRole("textbox", { name: "Message" });
    await userEvent.type(input, "One message");
    act(() => { fireEvent.submit(input.closest("form")!); fireEvent.submit(input.closest("form")!); });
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
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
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
    mocks.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    mocks.friends.mockResolvedValue({ success: true, data: [{ id: "friend", username: "alex", fullName: "Alex", avatarUrl: null }, { id: "sam", username: "sam", fullName: "Sam", avatarUrl: null }] });
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "New conversation" }));
    const alex = await screen.findByRole("button", { name: /Alex$/ });
    const sam = screen.getByRole("button", { name: /Sam$/ });
    await userEvent.click(alex); await userEvent.click(sam);
    const name = screen.getByLabelText("Group name (optional)");
    await userEvent.type(name, "Weekend crew");
    const start = screen.getByRole("button", { name: "Start Chat (2)" });
    act(() => { fireEvent.click(start); fireEvent.click(start); });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith("owner", ["friend", "sam"], "Weekend crew");
    expect(alex).toBeDisabled(); expect(sam).toBeDisabled(); expect(name).toBeDisabled();
    const cancel = screen.getByRole("button", { name: "Cancel new conversation" });
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    expect(screen.getByLabelText("Group name (optional)")).toHaveValue("Weekend crew");
    await act(async () => finish({ success: true, data: conversation }));
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Group name (optional)")).not.toBeInTheDocument();
  });
  it("retains new conversation selections after failure and re-enables a safe retry", async () => {
    mocks.create.mockResolvedValueOnce({ success: false, error: "Could not create chat." });
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "New conversation" }));
    const alex = await screen.findByRole("button", { name: /Alex$/ });
    await userEvent.click(alex);
    await userEvent.click(screen.getByRole("button", { name: "Start Chat (1)" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Could not create chat."));
    expect(alex).toHaveAttribute("aria-pressed", "true");
    expect(alex).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel new conversation" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Start Chat (1)" }));
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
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
  it("reuses a retry identifier if delivery fails after sending", async () => {
    mocks.send.mockRejectedValueOnce(new Error("connection lost"));
    render(
      <ChatInterface currentUserId="owner" initialConversationId="chat" />,
    );
    await userEvent.type(await screen.findByLabelText("Message"), "Retry this");
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Send message" }),
      ).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[0][4]).toBeTruthy();
    expect(mocks.send.mock.calls[0][4]).toBe(mocks.send.mock.calls[1][4]);
  });
  it("retries the failed friend fetch without reloading conversations", async () => {
    mocks.friends.mockRejectedValueOnce(new Error("offline"));
    render(<ChatInterface currentUserId="owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "New conversation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load friends");
    const conversationRequests = mocks.conversations.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Alex/ })).toBeInTheDocument();
    expect(mocks.friends).toHaveBeenCalledTimes(2);
    expect(mocks.conversations).toHaveBeenCalledTimes(conversationRequests);
  });
  it("marks fetched messages read only after the reader returns to the bottom", async () => {
    let resolve!: (value: unknown) => void;
    mocks.messages.mockReturnValue(new Promise(done => { resolve = done; }));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const history = await screen.findByLabelText("Message history");
    Object.defineProperties(history, { scrollHeight: { value: 1000, configurable: true }, clientHeight: { value: 100, configurable: true }, scrollTop: { value: 0, writable: true, configurable: true } });
    await act(async () => resolve({ success: true, data: [{ id: "unseen", sequence: 1, content: "New incoming message", senderId: "friend", sender: { id: "friend", username: "Friend", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] }] }));
    expect(await screen.findByText("New incoming message")).toBeInTheDocument();
    expect(mocks.read).not.toHaveBeenCalled();
    history.scrollTop = 900;
    fireEvent.scroll(history);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledWith("chat", "owner", "unseen"));
  });
  it.each(["edited", "deleted"])("refreshes %s messages in history the reader loaded", async operation => {
    let changed = false;
    const message = (id: string, sequence: number, content: string) => ({ id, sequence, content, senderId: "owner", sender: { id: "owner", username: "Owner", fullName: null, avatarUrl: null }, createdAt: new Date(), updatedAt: new Date(), reactions: [] });
    mocks.messages.mockImplementation((_: string, cursor?: string) => Promise.resolve(cursor ? { success: true, data: [{ ...message("older", 1, changed ? operation === "deleted" ? "Message deleted" : "Updated old message" : "Original old message"), deletedAt: changed && operation === "deleted" ? new Date() : null }], nextCursor: null } : { success: true, data: [message("latest", 31, "Latest message")], nextCursor: "older-page" }));
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    await userEvent.click(await screen.findByRole("button", { name: "Load older messages" }));
    expect(await screen.findByText("Original old message")).toBeInTheDocument();
    changed = true;
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByText(operation === "deleted" ? "Message deleted" : "Updated old message")).toBeInTheDocument();
    expect(screen.queryByText("Original old message")).not.toBeInTheDocument();
  });

  it("returns to the conversation list and restores an unsent multiline draft", async () => {
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />);
    const input = await screen.findByLabelText("Message");
    fireEvent.change(input, { target: { value: "Meet Saturday\nBring the tent" } });
    await userEvent.click(screen.getByRole("button", { name: "Back to conversations" }));
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Weekend crew" }));
    expect(await screen.findByLabelText("Message")).toHaveValue("Meet Saturday\nBring the tent");
    expect(mocks.send).not.toHaveBeenCalled();
  });

});
