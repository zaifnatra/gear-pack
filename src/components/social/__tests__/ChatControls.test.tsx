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
}));
vi.mock("@/app/actions/messages", () => ({
  getConversations: mocks.conversations,
  getMessages: mocks.messages,
  getMessage: vi.fn().mockResolvedValue({ success: false }),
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
});
