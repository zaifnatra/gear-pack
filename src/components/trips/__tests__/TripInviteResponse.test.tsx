import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
  it("retains invitation controls on failure", async () => {
    mocks.respond.mockResolvedValue({ success: false, error: "Please retry" });
    render(<TripInviteResponse tripId="trip" userId="member" />);
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
    expect(screen.getByRole("button", { name: "Join trip" })).toBeEnabled();
  });
});
