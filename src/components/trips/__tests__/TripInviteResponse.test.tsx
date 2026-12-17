import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TripInviteResponse } from "@/components/trips/TripInviteResponse";
const mocks = vi.hoisted(() => ({
  respond: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/app/actions/trips", () => ({ respondToTripInvite: mocks.respond }));
describe("deep-linked trip invitation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.respond.mockResolvedValue({ success: true });
  });
  it("joins directly from the trip opened by a notification", async () => {
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    await waitFor(() =>
      expect(mocks.respond).toHaveBeenCalledWith("trip", "member", "ACCEPTED"),
    );
    expect(mocks.refresh).toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it("returns to trips after declining", async () => {
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Decline invitation" }),
    );
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips"),
    );
  });
  it.each(["Join trip", "Decline invitation"])("recovers a lost %s response after a stale retry", async label => {
    mocks.respond.mockRejectedValueOnce(new Error("lost response")).mockResolvedValueOnce({ success: false, code: "CONFLICT", error: "Invalid invitation" });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(await screen.findByRole("button", { name: "Refresh trip status" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Join trip" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline invitation" })).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it("refreshes removed invitations without claiming an answer", async () => {
    mocks.respond.mockResolvedValue({ success: false, code: "NOT_FOUND", error: "Trip removed" });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    expect(await screen.findByRole("status")).toHaveTextContent("invitation changed");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("You’re in.")).not.toBeInTheDocument();
  });
  it("retains invitation controls on failure", async () => {
    mocks.respond.mockResolvedValue({ success: false, error: "Please retry" });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
    expect(screen.getByRole("button", { name: "Join trip" })).toBeEnabled();
  });
  it.each(["Join trip", "Decline invitation"])("offers sign-in recovery after an expired session during %s", async (label) => {
    mocks.respond.mockResolvedValueOnce({ success: false, code: "UNAUTHENTICATED", error: "Sign in to continue." });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(await screen.findByRole("link", { name: "Sign in to respond" })).toHaveAttribute("href", `/login?next=${encodeURIComponent("/dashboard/trips/trip")}`);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign in to continue.");
    expect(screen.queryByRole("button", { name: "Join trip" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline invitation" })).not.toBeInTheDocument();
    expect(mocks.respond).toHaveBeenCalledTimes(1);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("allows declining after a blocked organizer prevents joining", async () => {
    mocks.respond.mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Blocked organizer." });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Decline invitation" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Decline invitation" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips"));
    expect(mocks.respond).toHaveBeenLastCalledWith("trip", "member", "DECLINED");
  });
  it("settles a successful response while the server refresh is pending", async () => {
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    expect(await screen.findByRole("status")).toHaveTextContent("You’re in.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(mocks.respond).toHaveBeenCalledTimes(1);
  });
  it.each(["trip", "account", "unmount"])("ignores a late decline after %s changes", async (change) => {
    let finish!: (value: { success: boolean }) => void;
    mocks.respond.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Decline invitation" }));
    if (change === "unmount") view.unmount();
    else view.rerender(<TripInviteResponse tripId={change === "trip" ? "next" : "trip"} userId={change === "account" ? "other" : "member"} />);
    await act(async () => { finish({ success: true }); });
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    if (change !== "unmount") expect(screen.getByRole("button", { name: "Join trip" })).toBeEnabled();
  });

  it("fences two responses dispatched before the pending render", async () => {
    mocks.respond.mockImplementationOnce(() => new Promise(() => {}));
    render(<TripInviteResponse tripId="trip" userId="member" />);
    const join = screen.getByRole("button", { name: "Join trip" });
    const decline = screen.getByRole("button", { name: "Decline invitation" });
    act(() => {
      fireEvent.click(join);
      fireEvent.click(decline);
    });
    expect(mocks.respond).toHaveBeenCalledTimes(1);
    expect(mocks.respond).toHaveBeenCalledWith("trip", "member", "ACCEPTED");
  });

});
