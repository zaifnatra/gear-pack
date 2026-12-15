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
});
