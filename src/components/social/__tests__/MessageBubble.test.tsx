import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MessageBubble } from "@/components/social/MessageBubble";
const message = {
  id: "message",
  content: "Bring the tent",
  senderId: "owner",
  createdAt: new Date(),
  updatedAt: new Date(),
  sender: { id: "owner", username: "owner", fullName: null, avatarUrl: null },
  reactions: [],
};
const actions = () => ({
  onReply: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onReact: vi.fn(),
});
describe("message options", () => {
  it("reports only the selected other person’s message", async () => {
    const report = vi.fn();
    render(<MessageBubble message={message} isMe={false} isGroup showAvatar {...actions()} onReport={report} />);
    await userEvent.click(screen.getByLabelText("Message options"));
    await userEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(report).toHaveBeenCalledWith(message);
    expect(screen.getByLabelText("Message options").closest("details")).not.toHaveAttribute("open");
  });
  it("never offers reporting for own or deleted messages", async () => {
    const report = vi.fn();
    const view = render(<MessageBubble message={message} isMe isGroup={false} showAvatar={false} {...actions()} onReport={report} />);
    await userEvent.click(screen.getByLabelText("Message options"));
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
    view.rerender(<MessageBubble message={{ ...message, deletedAt: new Date() }} isMe={false} isGroup={false} showAvatar={false} {...actions()} onReport={report} />);
    expect(screen.queryByLabelText("Message options")).not.toBeInTheDocument();
    expect(report).not.toHaveBeenCalled();
  });
  it("keeps secondary actions behind one keyboard-operable disclosure", async () => {
    const callbacks = actions();
    render(
      <MessageBubble
        message={message}
        isMe
        isGroup={false}
        showAvatar={false}
        {...callbacks}
      />,
    );
    expect(
      screen.getByLabelText("Message options").closest("details"),
    ).not.toHaveAttribute("open");
    const options = screen.getByLabelText("Message options");
    options.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.click(options);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(options);
    await userEvent.click(screen.getByRole("button", { name: "React" }));
    await userEvent.click(options);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(callbacks.onReply).toHaveBeenCalledWith(message);
    expect(callbacks.onEdit).toHaveBeenCalledWith(message);
    expect(callbacks.onReact).toHaveBeenCalledWith("message", "❤️");
    expect(callbacks.onDelete).toHaveBeenCalledWith(message);
    expect(options.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(options);
    options.focus();
    await userEvent.keyboard("{Escape}");
    expect(options.closest("details")).not.toHaveAttribute("open");
    expect(options).toHaveFocus();
  });
  it("does not expose editing or deletion for messages from others", async () => {
    render(
      <MessageBubble
        message={message}
        isMe={false}
        isGroup
        showAvatar
        {...actions()}
      />,
    );
    await userEvent.click(screen.getByLabelText("Message options"));
    expect(
      screen.queryByRole("button", { name: "Edit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
  });
  it("hides actions and reactions for deleted messages", () => {
    render(
      <MessageBubble
        message={{
          ...message,
          deletedAt: new Date(),
          reactions: [
            { emoji: "❤️", user: { id: "owner", username: "owner" } },
          ],
        }}
        isMe
        isGroup={false}
        showAvatar={false}
        {...actions()}
      />,
    );
    expect(screen.queryByLabelText("Message options")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
