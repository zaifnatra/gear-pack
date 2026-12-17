import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { UnreadMessageBadge } from "../UnreadMessageBadge";
const mocks = vi.hoisted(() => ({ count: vi.fn(), path: "/dashboard" }));
vi.mock("@/app/actions/messages", () => ({
  getUnreadMessageCount: mocks.count,
}));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.path }));
beforeEach(() => {
  mocks.count.mockReset();
  mocks.path = "/dashboard";
});
it("ignores an older request after route polling restarts", async () => {
  let finish!: (value: unknown) => void;
  mocks.count
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ success: true, count: 0 });
  const page = render(<UnreadMessageBadge userId="owner" />);
  await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(1));
  mocks.path = "/dashboard/messages";
  page.rerender(<UnreadMessageBadge userId="owner" />);
  await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(2));
  await act(async () => finish({ success: true, count: 8 }));
  expect(screen.getByRole("link", { name: "Messages" })).toBeInTheDocument();
});
it("resets account state and ignores the previous account response", async () => {
  let finish!: (value: unknown) => void;
  mocks.count
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ success: true, count: 2 });
  const page = render(<UnreadMessageBadge userId="old" />);
  page.rerender(<UnreadMessageBadge userId="new" />);
  await screen.findByRole("link", { name: "Messages, 2 unread conversations" });
  await act(async () => finish({ success: true, count: 9 }));
  expect(
    screen.getByRole("link", { name: "Messages, 2 unread conversations" }),
  ).toBeInTheDocument();
});
it.each(["UNAUTHENTICATED", "FORBIDDEN"])("clears counts on %s, preserves them offline, and recovers", async code => {
  mocks.count.mockResolvedValue({ success: true, count: 3 });
  render(<UnreadMessageBadge userId="owner" />);
  await screen.findByRole("link", { name: "Messages, 3 unread conversations" });
  mocks.count.mockRejectedValueOnce(new Error("offline"));
  fireEvent(window, new Event("gearpack:inbox-changed"));
  await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(2));
  expect(
    screen.getByRole("link", { name: "Messages, 3 unread conversations" }),
  ).toBeInTheDocument();
  mocks.count.mockResolvedValue({
    success: false,
    code,
    count: 0,
  });
  fireEvent(window, new Event("gearpack:inbox-changed"));
  await screen.findByRole("link", { name: "Messages" });
  mocks.count.mockResolvedValue({ success: true, count: 2 });
  fireEvent(window, new Event("gearpack:inbox-changed"));
  await screen.findByRole("link", { name: "Messages, 2 unread conversations" });
});
