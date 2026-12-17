import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TripActions } from "../TripActions";
const mocks = vi.hoisted(() => ({ remove: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/actions/trips", () => ({ deleteTrip: mocks.remove }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock("../TripChatButton", () => ({ TripChatButton: () => null }));
vi.mock("../InviteFriendModal", () => ({ InviteFriendModal: () => null }));
describe("trip deletion recovery", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.remove.mockResolvedValue({ success: true }); });
  async function open() {
    render(<TripActions tripId="synthetic-trip" currentUserId="organizer" organizerId="organizer" />);
    await userEvent.click(screen.getByText("Trip options"));
    await userEvent.click(screen.getByRole("button", { name: "Delete Trip" }));
  }
  it("keeps confirmation open on failure and navigates only after successful retry", async () => {
    mocks.remove.mockResolvedValueOnce({ success: false, error: "Return borrowed gear first." });
    await open();
    expect(mocks.remove).not.toHaveBeenCalled();
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Trip" });
    await userEvent.click(confirm);
    expect(await screen.findByRole("alert")).toHaveTextContent("Return borrowed gear first.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("keeps the pending confirmation open and submits only once", async () => {
    let finish!: (value: unknown) => void;
    mocks.remove.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await open();
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Trip" });
    act(() => { fireEvent.click(confirm); fireEvent.click(confirm); });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => finish({ success: false, error: "Retry later." }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Retry later.");
  });
  it.each(["trip", "account", "organizer", "unmount"])(
    "ignores a completed deletion after the %s changes",
    async change => {
      let finish!: (value: { success: true }) => void;
      mocks.remove.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      const view = render(<TripActions tripId="old" currentUserId="owner" organizerId="owner" />);
      await userEvent.click(screen.getByText("Trip options"));
      await userEvent.click(screen.getByRole("button", { name: "Delete Trip" }));
      await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Trip" }));
      expect(mocks.remove).toHaveBeenCalledWith("old", "owner");
      if (change === "unmount") view.unmount();
      else view.rerender(<TripActions tripId={change === "trip" ? "new" : "old"} currentUserId={change === "account" ? "other" : "owner"} organizerId={change === "organizer" ? "other" : "owner"} />);
      await act(async () => finish({ success: true }));
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.refresh).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );
  it.each(["failure", "rejection"])("keeps a late %s out of the new trip controls", async outcome => {
    let finish!: (value: { success: false; error: string }) => void;
    let reject!: (error: Error) => void;
    mocks.remove.mockImplementationOnce(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }));
    const view = render(<TripActions tripId="old" currentUserId="owner" organizerId="owner" />);
    await userEvent.click(screen.getByText("Trip options"));
    await userEvent.click(screen.getByRole("button", { name: "Delete Trip" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Trip" }));
    view.rerender(<TripActions tripId="new" currentUserId="owner" organizerId="owner" />);
    await userEvent.click(screen.getByText("Trip options"));
    await userEvent.click(screen.getByRole("button", { name: "Delete Trip" }));
    await act(async () => {
      if (outcome === "failure") finish({ success: false, error: "Old trip failure" });
      else reject(new Error("offline"));
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Trip" })).toBeEnabled();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
