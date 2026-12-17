import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TripGearControls } from "../TripGearControls";
import { TripGearList } from "../TripGearList";
import type { TripGearDetails } from "@/types/entities";

const mocks = vi.hoisted(() => ({ update: vi.fn(), commitment: vi.fn(), packed: vi.fn(), remove: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/actions/tripGear", () => ({ updateTripGear: mocks.update, setGearCommitment: mocks.commitment, togglePacked: mocks.packed, removeGearFromTrip: mocks.remove }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("../AddTripGearModal", () => ({ AddTripGearModal: () => null }));
const members = [{ id: "owner", name: "Alex" }, { id: "carrier", name: "Sam" }, { id: "organizer", name: "Taylor" }];
const item = { id: "tent-row", quantity: 1, carriedById: "carrier", ownerApproval: "PENDING" as const, carrierAcceptance: "PENDING" as const, handedOverAt: null, returnRequestedAt: null, returnedAt: null, gear: { name: "Tent", userId: "owner" } };
const listItem = (changes = {}) => ({ ...item, tripId: "trip", gearId: "gear", isShared: true, isPacked: false, carrier: { id: "carrier", username: "sam", fullName: "Sam", avatarUrl: null }, gear: { ...item.gear, weightGrams: 1000, brand: null }, ...changes } as unknown as TripGearDetails);
describe("gear assignments and physical handoffs", () => {
  it("suppresses batched duplicate removals and permits one retry after failure", async () => {
    let finish!: (result: { success: boolean; error?: string }) => void;
    mocks.remove.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce({ success: true });
    render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem()]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    const remove = screen.getByRole("button", { name: "Remove item" });
    act(() => { fireEvent.click(remove); fireEvent.click(remove); });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(remove).toBeDisabled();
    await act(async () => finish({ success: false, error: "Try again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(remove).toBeEnabled();
    await userEvent.click(remove);
    expect(mocks.remove).toHaveBeenCalledTimes(2);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
  it("keeps different packing rows independent while suppressing a duplicate row click", async () => {
    let finishTent!: (result: { success: boolean }) => void;
    let finishStove!: (result: { success: boolean }) => void;
    mocks.packed.mockImplementationOnce(() => new Promise(resolve => { finishTent = resolve; })).mockImplementationOnce(() => new Promise(resolve => { finishStove = resolve; }));
    const confirmed = { ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED", carriedById: "owner" };
    render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem(confirmed), listItem({ ...confirmed, id: "stove-row", gear: { name: "Stove", userId: "owner", weightGrams: 500 } })]} />);
    const tent = screen.getByRole("checkbox", { name: "Mark Tent as packed" });
    const stove = screen.getByRole("checkbox", { name: "Mark Stove as packed" });
    act(() => { fireEvent.click(tent); fireEvent.click(tent); fireEvent.click(stove); });
    expect(mocks.packed.mock.calls).toEqual([["tent-row", true], ["stove-row", true]]);
    expect(tent).toBeDisabled(); expect(stove).toBeDisabled();
    await act(async () => finishTent({ success: true }));
    expect(tent).toBeEnabled(); expect(stove).toBeDisabled();
    await act(async () => finishStove({ success: true }));
    expect(stove).toBeEnabled();
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });
  it("ignores an old list denial after switching actor and trip", async () => {
    let finish!: (result: { success: boolean; code: string; error: string }) => void;
    mocks.remove.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem()]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove item" }));
    view.rerender(<TripGearList tripId="new-trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem({ gear: { name: "New private stove", userId: "carrier", weightGrams: 500 } })]} />);
    await act(async () => finish({ success: false, code: "FORBIDDEN", error: "Old gear unavailable" }));
    expect(screen.getByText("New private stove")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("starts a fresh authorized list after a denied actor and trip change", async () => {
    mocks.remove.mockResolvedValueOnce({ success: false, code: "UNAUTHENTICATED", error: "Old session unavailable" });
    const view = render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem()]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Old session unavailable");
    mocks.refresh.mockClear();
    view.rerender(<TripGearList tripId="new-trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem({ gear: { name: "New private stove", userId: "carrier", weightGrams: 500 } })]} />);
    expect(screen.getByText("New private stove")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add shared gear" })).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("hides assignment details and draft after %s", async code => {
    mocks.update.mockResolvedValueOnce({ success: false, code, error: "Gear unavailable" });
    render(<TripGearControls item={item} currentUserId="organizer" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit assignment for Tent" }));
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    await userEvent.click(screen.getByRole("button", { name: "Save assignment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Gear unavailable");
    expect(screen.queryByLabelText("Quantity")).not.toBeInTheDocument();
    expect(screen.queryByText(/Alex/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tent/ })).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
  it("preserves assignment choices after temporary unavailability", async () => {
    mocks.update.mockResolvedValueOnce({ success: false, code: "UNAVAILABLE", error: "Try again" });
    render(<TripGearControls item={item} currentUserId="organizer" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit assignment for Tent" }));
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    await userEvent.selectOptions(screen.getByLabelText("Carrier"), "owner");
    await userEvent.click(screen.getByRole("button", { name: "Save assignment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(screen.getByLabelText("Quantity")).toHaveValue(2);
    expect(screen.getByLabelText("Carrier")).toHaveValue("owner");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("hides the whole private packing list after a child commitment %s", async code => {
    mocks.commitment.mockResolvedValueOnce({ success: false, code, error: "Gear unavailable" });
    render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem(), listItem({ id: "stove-row", gear: { name: "Private stove", userId: "owner", weightGrams: 500 } })]} />);
    await userEvent.click(screen.getByRole("button", { name: "Confirm owner approval for Tent" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Gear unavailable");
    expect(screen.queryByText("Private stove")).not.toBeInTheDocument();
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add shared gear" })).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("hides private packing details after remove %s", async code => {
    mocks.remove.mockResolvedValueOnce({ success: false, code, error: "Gear unavailable" });
    render(<TripGearList tripId="trip" currentUserId="owner" organizerId="organizer" members={members} gearList={[listItem()]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Gear unavailable");
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
  it("excludes returned gear from achievable packing progress", () => {
    render(<TripGearList tripId="trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem({ isPacked: true }), listItem({ id: "returned-row", isPacked: true, returnedAt: new Date() })]} />);
    expect(screen.getByText("1 of 1 gear entries packed")).toBeInTheDocument();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.update.mockResolvedValue({ success: true });
    mocks.commitment.mockResolvedValue({ success: true });
    mocks.packed.mockResolvedValue({ success: true });
  });

  it("keeps owner approval, carrier acceptance, pickup, and return as separate role-specific decisions", async () => {
    const view = render(<TripGearControls item={item} currentUserId="owner" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Confirm owner approval for Tent" }));
    expect(mocks.commitment).toHaveBeenLastCalledWith("tent-row", "OWNER_ACCEPT");
    const ownerApproved = { ...item, ownerApproval: "ACCEPTED" as const };
    view.rerender(<TripGearControls item={ownerApproved} currentUserId="carrier" organizerId="organizer" members={members} />);
    expect(screen.queryByRole("button", { name: "Confirm pickup of Tent" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Accept carrying Tent" }));
    expect(mocks.commitment).toHaveBeenLastCalledWith("tent-row", "CARRIER_ACCEPT");
    const agreed = { ...ownerApproved, carrierAcceptance: "ACCEPTED" as const };
    view.rerender(<TripGearControls item={agreed} currentUserId="owner" organizerId="organizer" members={members} />);
    expect(screen.getByText(/Awaiting pickup/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirm pickup of Tent" }));
    expect(mocks.commitment).toHaveBeenLastCalledWith("tent-row", "OWNER_HANDOFF");
    const pickedUp = { ...agreed, handedOverAt: new Date() };
    view.rerender(<TripGearControls item={pickedUp} currentUserId="carrier" organizerId="organizer" members={members} />);
    expect(screen.queryByRole("button", { name: "Edit assignment for Tent" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Request return of Tent" }));
    expect(mocks.commitment).toHaveBeenLastCalledWith("tent-row", "REQUEST_RETURN");
    const returning = { ...pickedUp, returnRequestedAt: new Date() };
    view.rerender(<TripGearControls item={returning} currentUserId="owner" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Confirm return of Tent" }));
    expect(mocks.commitment).toHaveBeenLastCalledWith("tent-row", "CONFIRM_RETURN");
    view.rerender(<TripGearControls item={{ ...returning, returnedAt: new Date() }} currentUserId="owner" organizerId="organizer" members={members} />);
    expect(screen.getByText(/Returned/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("preserves an assignment draft after failure and submits only the accepted crew selection", async () => {
    mocks.update.mockResolvedValueOnce({ success: false, error: "Carrier no longer on this trip." });
    render(<TripGearControls item={item} currentUserId="organizer" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit assignment for Tent" }));
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    await userEvent.selectOptions(screen.getByLabelText("Carrier"), "owner");
    await userEvent.click(screen.getByRole("button", { name: "Save assignment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Carrier no longer");
    expect(screen.getByLabelText("Quantity")).toHaveValue(2);
    expect(screen.getByLabelText("Carrier")).toHaveValue("owner");
    expect(mocks.refresh).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Save assignment" }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.update).toHaveBeenLastCalledWith("tent-row", { quantity: 2, carriedById: "owner" });
    expect(screen.queryByLabelText("Quantity")).not.toBeInTheDocument();
  });

  it("does not expose another person's commitment actions to an unrelated crew member", () => {
    render(<TripGearControls item={item} currentUserId="other" organizerId="organizer" members={members} />);
    expect(screen.getByText(/Awaiting owner confirmation/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps a failed commitment recoverable without implying confirmation", async () => {
    mocks.commitment.mockRejectedValueOnce(new Error("Offline"));
    render(<TripGearControls item={item} currentUserId="carrier" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Accept carrying Tent" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please try again");
    expect(screen.getByRole("button", { name: "Accept carrying Tent" })).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("prevents packing until both confirmations and the actual borrowed-gear pickup", async () => {
    const view = render(<TripGearList tripId="trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem()]} />);
    const packed = () => screen.getByRole("checkbox", { name: "Mark Tent as packed" });
    expect(packed()).toBeDisabled();
    const agreed = { ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" };
    view.rerender(<TripGearList tripId="trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem(agreed)]} />);
    expect(packed()).toBeDisabled();
    view.rerender(<TripGearList tripId="trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem({ ...agreed, handedOverAt: new Date() })]} />);
    expect(packed()).toBeEnabled();
    await userEvent.click(packed());
    await waitFor(() => expect(mocks.packed).toHaveBeenCalledWith("tent-row", true));
    view.rerender(<TripGearList tripId="trip" currentUserId="carrier" organizerId="organizer" members={members} gearList={[listItem({ ...agreed, handedOverAt: new Date(), returnRequestedAt: new Date() })]} />);
    expect(packed()).toBeDisabled();
  });

  it("lets an owner confirm their own assignment without a fabricated pickup step", async () => {
    render(<TripGearControls item={{ ...item, carriedById: "owner" }} currentUserId="owner" organizerId="organizer" members={members} />);
    expect(screen.queryByRole("button", { name: "Accept carrying Tent" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirm owner approval for Tent" }));
    expect(mocks.commitment).toHaveBeenCalledWith("tent-row", "OWNER_ACCEPT");
  });
  it.each(["account", "pickup", "return", "assignment"])("closes a stale assignment draft after %s changes", async change => {
    const view = render(<TripGearControls item={item} currentUserId="organizer" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit assignment for Tent" }));
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "8" } });
    const next = { ...item, ...(change === "pickup" ? { handedOverAt: new Date() } : change === "return" ? { returnedAt: new Date() } : change === "assignment" ? { quantity: 3 } : {}) };
    view.rerender(<TripGearControls item={next} currentUserId={change === "account" ? "other" : "organizer"} organizerId="organizer" members={members} />);
    expect(screen.queryByLabelText("Quantity")).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    if (change === "assignment") {
      await userEvent.click(screen.getByRole("button", { name: "Edit assignment for Tent" }));
      expect(screen.getByLabelText("Quantity")).toHaveValue(3);
    }
  });
  it.each(["account", "assignment", "unmount"])("ignores a late mutation after %s changes", async change => {
    let finish!: (value: { success: boolean }) => void;
    mocks.commitment.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<TripGearControls item={item} currentUserId="owner" organizerId="organizer" members={members} />);
    await userEvent.click(screen.getByRole("button", { name: "Confirm owner approval for Tent" }));
    if (change === "unmount") view.unmount();
    else view.rerender(<TripGearControls item={change === "assignment" ? { ...item, quantity: 2 } : item} currentUserId={change === "account" ? "carrier" : "owner"} organizerId="organizer" members={members} />);
    await act(async () => { finish({ success: true }); });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

});
