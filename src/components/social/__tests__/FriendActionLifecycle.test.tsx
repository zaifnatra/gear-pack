import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { FriendConnection } from "../FriendConnection";
import { FriendRequests } from "../FriendRequests";
import { SentRequests } from "../SentRequests";
const mocks = vi.hoisted(() => ({ send: vi.fn(), respond: vi.fn(), cancel: vi.fn(), refresh: vi.fn(), error: vi.fn() }));
vi.mock("@/app/actions/social", () => ({ sendFriendRequest: mocks.send, respondToFriendRequest: mocks.respond, cancelFriendRequest: mocks.cancel }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
const person = { id: "friend", username: "sam", fullName: "Sam", avatarUrl: null };
const requestFields = { status: "PENDING" as const, createdAt: new Date(), updatedAt: new Date(), userId: "viewer", friendId: "friend" };
const props = { currentUserId: "viewer", targetUserId: "friend", requestId: "request", status: "NONE" as const };
beforeEach(() => { vi.clearAllMocks(); mocks.send.mockResolvedValue({ success: true }); mocks.respond.mockResolvedValue({ success: true }); mocks.cancel.mockResolvedValue({ success: true }); });

it.each(["received", "sent"] as const)("names each %s request and announces its pending action", async kind => {
  let finish!: (value: { success: boolean }) => void;
  const action = kind === "received" ? mocks.respond : mocks.cancel;
  action.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const second = { ...person, id: "second", username: "lee" };
  render(kind === "received" ? <FriendRequests currentUserId="viewer" requests={[{ id: "request", user: person }, { id: "second", user: second }]} /> : <SentRequests currentUserId="viewer" requests={[{ ...requestFields, id: "request", friend: person }, { ...requestFields, id: "second", friend: second }]} />);
  const name = kind === "received" ? "Accept request from @sam" : "Cancel request to @sam";
  const button = screen.getByRole("button", { name });
  fireEvent.click(button); fireEvent.click(button);
  expect(action).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status")).toHaveTextContent("@sam");
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  await act(async () => finish({ success: false }));
  expect(button).toBeEnabled();
  expect(mocks.error).toHaveBeenCalled();
});

it.each(["target", "actor", "request", "unmount"] as const)("ignores profile completion after %s changes", async change => {
  let finish!: (value: { success: boolean }) => void;
  mocks.send.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const page = render(<FriendConnection {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Send friend request" }));
  expect(screen.getByRole("status")).toHaveTextContent("Sending request");
  if (change === "unmount") page.unmount();
  else page.rerender(<FriendConnection {...props} {...(change === "target" ? { targetUserId: "new" } : change === "actor" ? { currentUserId: "new" } : { requestId: "new" })} />);
  await act(async () => finish({ success: true }));
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(mocks.error).not.toHaveBeenCalled();
});

it.each(["received", "sent"] as const)("ignores stale %s request failures after actor replacement", async kind => {
  let reject!: (error: Error) => void;
  (kind === "received" ? mocks.respond : mocks.cancel).mockReturnValue(new Promise((_, fail) => { reject = fail; }));
  const renderFor = (actor: string) => kind === "received" ? <FriendRequests currentUserId={actor} requests={[{ id: "request", user: person }]} /> : <SentRequests currentUserId={actor} requests={[{ ...requestFields, id: "request", friend: person }]} />;
  const page = render(renderFor("viewer"));
  fireEvent.click(screen.getByRole("button", { name: kind === "received" ? "Accept request from @sam" : "Cancel request to @sam" }));
  page.rerender(renderFor("new"));
  await act(async () => reject(new Error("late")));
  expect(mocks.error).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it("permits a profile retry after a rejected action and prevents duplicate submission", async () => {
  let reject!: (error: Error) => void;
  mocks.send.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  render(<FriendConnection {...props} />);
  const button = screen.getByRole("button", { name: "Send friend request" });
  fireEvent.click(button); fireEvent.click(button);
  expect(mocks.send).toHaveBeenCalledTimes(1);
  await act(async () => reject(new Error("offline")));
  expect(screen.getByRole("button", { name: "Send friend request" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Send friend request" }));
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
});
