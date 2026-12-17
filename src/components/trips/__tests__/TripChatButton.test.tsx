import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const mocks = vi.hoisted(() => ({ open: vi.fn(), push: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/app/actions/messages", () => ({ getOrCreateTripConversation: mocks.open }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
import { TripChatButton } from "@/components/trips/TripChatButton";
beforeEach(() => { vi.clearAllMocks(); });
it.each(["account", "trip", "unmount"])("ignores a late chat response after %s changes", async change => {
  let finish!: (value: unknown) => void;
  mocks.open.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<TripChatButton tripId="trip" currentUserId="member" />);
  await userEvent.click(screen.getByRole("button", { name: "Group Chat" }));
  if (change === "unmount") view.unmount();
  else view.rerender(<TripChatButton tripId={change === "trip" ? "other-trip" : "trip"} currentUserId={change === "account" ? "other-member" : "member"} />);
  await act(async () => finish({ success: true, conversationId: "private-chat" }));
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.error).not.toHaveBeenCalled();
  if (change !== "unmount") expect(screen.getByRole("button", { name: "Group Chat" })).toBeEnabled();
});
it("prevents duplicate chat creation before pending render", () => {
  mocks.open.mockImplementationOnce(() => new Promise(() => {}));
  render(<TripChatButton tripId="trip" currentUserId="member" />);
  const button = screen.getByRole("button", { name: "Group Chat" });
  act(() => { fireEvent.click(button); fireEvent.click(button); });
  expect(mocks.open).toHaveBeenCalledTimes(1);
});
it("retains retry after transport failure and navigates on success", async () => {
  mocks.open.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ success: true, conversationId: "chat" });
  render(<TripChatButton tripId="trip" currentUserId="member" />);
  await userEvent.click(screen.getByRole("button", { name: "Group Chat" }));
  expect(mocks.error).toHaveBeenCalledWith("Could not complete this request. Please try again.");
  await userEvent.click(await screen.findByRole("button", { name: "Group Chat" }));
  expect(mocks.push).toHaveBeenCalledWith("/dashboard/messages?id=chat");
});
