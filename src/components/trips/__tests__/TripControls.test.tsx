import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CreateTripModal } from "@/components/trips/CreateTripModal";
import { TripGearList } from "@/components/trips/TripGearList";
import { TripDashboardView } from "@/components/trips/TripDashboardView";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  create: vi.fn(),
  friends: vi.fn(),
  invite: vi.fn(),
  respond: vi.fn(),
  packed: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/dashboard/trips",
}));
vi.mock("@/app/actions/trips", () => ({
  createTrip: mocks.create,
  inviteUserToTrip: mocks.invite,
  respondToTripInvite: mocks.respond,
}));
vi.mock("@/app/actions/social", () => ({ getFriends: mocks.friends }));
vi.mock("@/app/actions/tripGear", () => ({
  togglePacked: mocks.packed,
  removeGearFromTrip: mocks.remove,
}));
vi.mock("@/components/trips/AddTripGearModal", () => ({
  AddTripGearModal: () => null,
}));
vi.mock("@/components/trips/TripCard", () => ({
  TripCard: ({ trip }: { trip: { name: string } }) => <div>{trip.name}</div>,
}));
vi.mock("@/components/layout/PageBanner", () => ({
  PageBanner: ({
    title,
    children,
  }: {
    title: string;
    children: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

describe("trip controls", () => {
  it.each(["success", "failure"])("preserves a pending creation session across friend route changes (%s)", async (outcome) => {
    let finish!: (value: unknown) => void;
    mocks.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const trips: never[] = [], invites: never[] = [];
    const view = render(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} initialCreateOpen initialFriendId="friend-a" />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Active draft" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    const key = mocks.create.mock.calls[0][1].createKey;
    view.rerender(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} initialFriendId="friend-b" />);
    expect(screen.getByLabelText("Trip Name")).toHaveValue("Active draft");
    expect(screen.getByLabelText("Trip Name")).toBeDisabled();
    await act(async () => finish(outcome === "success"
      ? { success: true, data: { id: "saved-active-trip" } }
      : { success: false, error: "Retry active draft" }));
    if (outcome === "success") {
      await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/saved-active-trip"));
      expect(mocks.invite).toHaveBeenCalledWith("saved-active-trip", "friend-a", "owner");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent("Retry active draft");
      view.rerender(<TripDashboardView userId="owner" initialTrips={[]} invites={[]} initialFriendId="friend-b" />);
      expect(screen.getByLabelText("Trip Name")).toHaveValue("Active draft");
      await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
      await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip"));
      expect(mocks.create.mock.calls[1][1].createKey).toBe(key);
      expect(mocks.invite).toHaveBeenCalledWith("new-trip", "friend-a", "owner");
    }
  });
  it("reuses a creation key after a lost response and retries invitations without recreating", async () => {
    mocks.create.mockRejectedValueOnce(new Error("Response lost"));
    mocks.invite.mockResolvedValueOnce({ success: false, error: "Invitation unavailable" });
    render(<CreateTripModal userId="owner" initialFriendId="friend-a" onSuccess={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Retry trip" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save your changes");
    const key = mocks.create.mock.calls[0][1].createKey;
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invitation unavailable");
    expect(mocks.create.mock.calls[1][1]).toEqual(mocks.create.mock.calls[0][1]);
    await userEvent.click(screen.getByRole("button", { name: "Retry failed invitations" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip"));
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.invite).toHaveBeenCalledTimes(2);
  });
  it("starts a new creation attempt after the draft changes", async () => {
    mocks.create.mockResolvedValueOnce({ success: false, error: "Invalid date" });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue on my own" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "First draft" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await screen.findByRole("alert");
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Edited draft" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(mocks.create.mock.calls[1][1].createKey).not.toBe(mocks.create.mock.calls[0][1].createKey);
    expect(mocks.create.mock.calls[1][1].name).toBe("Edited draft");
  });
  it("opens and closes creation when its route props change, preserving unrelated drafts", async () => {
    const trips: never[] = [], invites: never[] = [];
    const view = render(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} initialCreateOpen initialFriendId="friend-a" />);
    expect(await screen.findByRole("checkbox", { name: /Maya/ })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Route draft" } });
    view.rerender(<TripDashboardView userId="owner" initialTrips={[]} invites={[]} initialCreateOpen initialFriendId="friend-a" initialQuery="lake" />);
    expect(screen.getByLabelText("Trip Name")).toHaveValue("Route draft");
    view.rerender(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<TripDashboardView userId="owner" initialTrips={trips} invites={invites} initialCreateOpen initialFriendId="friend-b" />);
    expect(await screen.findByRole("checkbox", { name: /Leo/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Maya/ })).not.toBeChecked();
  });

  it("prevents duplicate creation and modal dismissal while saving, then retains the failed draft", async () => {
    let finish!: (value: unknown) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <TripDashboardView
        userId="owner"
        initialTrips={[]}
        invites={[]}
        initialCreateOpen
      />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Continue on my own" }),
    );
    const name = screen.getByLabelText("Trip Name");
    await userEvent.type(name, "Unsent trip");
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    act(() => {
      fireEvent.submit(name.closest("form")!);
      fireEvent.submit(name.closest("form")!);
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(name).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByLabelText("Trip Name")).toHaveValue("Unsent trip");
    await act(async () =>
      finish({ success: false, error: "Try saving again." }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Try saving again.",
    );
    expect(name).toBeEnabled();
    expect(name).toHaveValue("Unsent trip");
    expect(mocks.push).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue({ success: true, data: { id: "new-trip" } });
    mocks.friends.mockResolvedValue({
      success: true,
      data: [
        { id: "friend-a", username: "maya", fullName: "Maya", avatarUrl: null },
        { id: "friend-b", username: "leo", fullName: "Leo", avatarUrl: null },
      ],
    });
    mocks.invite.mockResolvedValue({ success: true });
    mocks.packed.mockResolvedValue({ success: true });
    mocks.remove.mockResolvedValue({ success: true });
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute("open");
    });
  });

  it("selects friends before trip details and creates the trip with invitations", async () => {
    const success = vi.fn();
    render(<CreateTripModal userId="owner" onSuccess={success} />);
    expect(screen.queryByLabelText("Trip Name")).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Maya/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 1 friend" }),
    );
    await userEvent.type(screen.getByLabelText("Trip Name"), "Trail weekend");
    await userEvent.click(screen.getByText("Add a hike or place"));
    await userEvent.type(screen.getByLabelText(/Location/), "Algonquin");
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(screen.getByLabelText(/End Date/), {
      target: { value: "2027-01-02" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        "owner",
        expect.objectContaining({
          name: "Trail weekend",
          location: "Algonquin",
          startDate: "2027-01-01",
          endDate: "2027-01-02",
        }),
      ),
    );
    expect(success).toHaveBeenCalled();
    expect(mocks.invite).toHaveBeenCalledWith("new-trip", "friend-a", "owner");
  });


  it.each(["account", "unmount"])("ignores a completed create after %s changes", async change => {
    let finish!: (value: { success: boolean; data: { id: string } }) => void;
    mocks.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const success = vi.fn();
    const onBusyChange = vi.fn();
    const view = render(<CreateTripModal userId="owner" initialFriendId="friend-a" onSuccess={success} onBusyChange={onBusyChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Weekend" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    if (change === "unmount") view.unmount();
    else view.rerender(<CreateTripModal userId="next-owner" onSuccess={success} onBusyChange={onBusyChange} />);
    onBusyChange.mockClear();
    await act(async () => { finish({ success: true, data: { id: "old-trip" } }); });
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(onBusyChange).not.toHaveBeenCalled();
    if (change === "account") expect(screen.queryByLabelText("Trip Name")).not.toBeInTheDocument();
  });
  it("ignores a completed invitation after the creation session changes", async () => {
    let finish!: (value: { success: boolean }) => void;
    mocks.invite.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const success = vi.fn();
    const view = render(<CreateTripModal userId="owner" initialFriendId="friend-a" onSuccess={success} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Weekend" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await waitFor(() => expect(mocks.invite).toHaveBeenCalledTimes(1));
    view.rerender(<CreateTripModal userId="next-owner" onSuccess={success} />);
    await act(async () => { finish({ success: true }); });
    expect(success).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("retains the closet friend as the initial invitation choice", async () => {
    render(
      <CreateTripModal
        userId="owner"
        initialFriendId="friend-a"
        onSuccess={vi.fn()}
      />,
    );
    expect(await screen.findByRole("checkbox", { name: /Maya/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Leo/ })).not.toBeChecked();
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 1 friend" }),
    );
    await userEvent.type(screen.getByLabelText("Trip Name"), "Closet trip");
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await waitFor(() =>
      expect(mocks.invite).toHaveBeenCalledWith(
        "new-trip",
        "friend-a",
        "owner",
      ),
    );
  });
  it("keeps entered data and shows backend errors when creation fails", async () => {
    mocks.create.mockResolvedValue({
      success: false,
      error: "End date must be on or after the start date.",
    });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue on my own" }),
    );
    fireEvent.change(screen.getByLabelText("Trip Name"), {
      target: { value: "My trip" },
    });
    fireEvent.submit(screen.getByLabelText("Trip Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("End date");
    expect(screen.getByLabelText("Trip Name")).toHaveValue("My trip");
  });

  it("shows a recoverable error if the request rejects", async () => {
    mocks.create.mockRejectedValue(new Error("offline"));
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue on my own" }),
    );
    fireEvent.submit(screen.getByLabelText("Trip Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("try again");
  });

  it("preserves chosen friends and entered details when changing the group", async () => {
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Maya/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 1 friend" }),
    );
    await userEvent.type(screen.getByLabelText("Trip Name"), "Weekend");
    await userEvent.click(
      screen.getByRole("button", { name: "Change friends" }),
    );
    expect(screen.getByRole("checkbox", { name: /Maya/ })).toBeChecked();
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 1 friend" }),
    );
    expect(screen.getByLabelText("Trip Name")).toHaveValue("Weekend");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps route details optional and opens the created packing plan", async () => {
    mocks.create.mockResolvedValue({ success: true, data: { id: "new-trip" } });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue on my own" }),
    );
    const details = screen
      .getByText("Route details (optional)")
      .closest("details")!;
    expect(details).not.toHaveAttribute("open");
    await userEvent.click(screen.getByText("Route details (optional)"));
    expect(details).toHaveAttribute("open");
    await userEvent.type(screen.getByLabelText("Distance (km)"), "12.5");
    fireEvent.change(screen.getByLabelText("Trip Name"), {
      target: { value: "Weekend" },
    });
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(screen.getByLabelText(/End Date/), {
      target: { value: "2027-01-02" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip"),
    );
    expect(mocks.create).toHaveBeenCalledWith(
      "owner",
      expect.objectContaining({ distance: 12.5 }),
    );
  });

  it("retries only failed invitations without creating another trip", async () => {
    mocks.invite.mockImplementation(async (_trip: string, friend: string) =>
      friend === "friend-b"
        ? { success: false, error: "Invitation unavailable" }
        : { success: true },
    );
    const success = vi.fn();
    render(<CreateTripModal userId="owner" onSuccess={success} />);
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Maya/ }),
    );
    await userEvent.click(screen.getByRole("checkbox", { name: /Leo/ }));
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 2 friends" }),
    );
    fireEvent.change(screen.getByLabelText("Trip Name"), {
      target: { value: "Weekend" },
    });
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invitation unavailable",
    );
    expect(success).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    mocks.invite.mockResolvedValue({ success: true });
    await userEvent.click(
      screen.getByRole("button", { name: "Retry failed invitations" }),
    );
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip"),
    );
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.invite).toHaveBeenCalledTimes(3);
    expect(mocks.invite).toHaveBeenLastCalledWith(
      "new-trip",
      "friend-b",
      "owner",
    );
  });
  it("retries transient invitations while preserving definitive errors and successful deliveries", async () => {
    mocks.friends.mockResolvedValueOnce({ success: true, data: [
      { id: "friend-a", username: "maya", fullName: "Maya", avatarUrl: null },
      { id: "friend-b", username: "leo", fullName: "Leo", avatarUrl: null },
      { id: "friend-c", username: "sam", fullName: "Sam", avatarUrl: null },
    ] });
    mocks.invite.mockImplementation(async (_trip: string, friend: string) => friend === "friend-a"
      ? { success: false, code: "FORBIDDEN", error: "Friendship changed" }
      : friend === "friend-b" ? { success: false, code: "UNAVAILABLE", error: "Provider unavailable" } : { success: true });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    for (const friend of ["Maya", "Leo", "Sam"]) await userEvent.click(await screen.findByRole("checkbox", { name: new RegExp(friend) }));
    await userEvent.click(screen.getByRole("button", { name: "Continue with 3 friends" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Weekend" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    await screen.findByText("Friendship changed");
    mocks.invite.mockResolvedValue({ success: true });
    await userEvent.click(screen.getByRole("button", { name: "Retry failed invitations" }));
    await waitFor(() => expect(screen.queryByText("Provider unavailable")).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("Friendship changed");
    expect(screen.queryByRole("button", { name: "Retry failed invitations" })).not.toBeInTheDocument();
    expect(mocks.invite).toHaveBeenCalledTimes(4);
    expect(mocks.invite).toHaveBeenLastCalledWith("new-trip", "friend-b", "owner");
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Open trip" }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip");
  });
  it("offers sign-in to the saved trip instead of retrying an expired invitation session", async () => {
    mocks.invite.mockResolvedValueOnce({ success: false, code: "UNAUTHENTICATED", error: "Sign in to continue." });
    render(<CreateTripModal userId="owner" initialFriendId="friend-a" onSuccess={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Weekend" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(await screen.findByRole("link", { name: "Sign in to invite friends" })).toHaveAttribute("href", `/login?next=${encodeURIComponent("/dashboard/trips/new-trip")}`);
    expect(screen.queryByRole("button", { name: "Retry failed invitations" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open trip" })).toBeEnabled();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.invite).toHaveBeenCalledTimes(1);
  });
  it("focuses saved-trip recovery and lets keyboard invitation retry complete without recreating", async () => {
    mocks.invite.mockResolvedValueOnce({ success: false, error: "Invitation unavailable" }).mockResolvedValueOnce({ success: true });
    render(<CreateTripModal userId="owner" initialFriendId="friend-a" onSuccess={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with 1 friend" }));
    fireEvent.change(screen.getByLabelText("Trip Name"), { target: { value: "Weekend" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-01" } });
    screen.getByRole("button", { name: "Create Trip" }).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("alert");
    expect(screen.getByRole("heading", { name: "Your trip is created" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Retry failed invitations" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Open trip" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip"));
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.invite).toHaveBeenCalledTimes(2);
    expect(mocks.invite).toHaveBeenLastCalledWith("new-trip", "friend-a", "owner");
  });

  it("can open a saved trip while an invitation remains unsuccessful", async () => {
    mocks.invite.mockRejectedValue(new Error("offline"));
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Maya/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 1 friend" }),
    );
    fireEvent.change(screen.getByLabelText("Trip Name"), {
      target: { value: "Weekend" },
    });
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2027-01-01" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please try again",
    );
    await userEvent.click(screen.getByRole("button", { name: "Open trip" }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/new-trip");
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("recovers from friend loading failure and allows a solo trip", async () => {
    mocks.friends
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ success: true, data: [] });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Retry loading friends" }),
    );
    expect(
      await screen.findByRole("link", { name: "Add friends" }),
    ).toHaveAttribute("href", "/dashboard/social");
    await userEvent.click(
      screen.getByRole("button", { name: "Continue on my own" }),
    );
    expect(screen.getByLabelText("Trip Name")).toBeInTheDocument();
  });

  const gear = [
    {
      id: "row",
      tripId: "trip",
      gearId: "gear",
      isShared: true,
      isPacked: false,
      quantity: 1,
      carriedById: "owner",
      carrier: null,
      ownerApproval: "ACCEPTED" as const,
      carrierAcceptance: "ACCEPTED" as const,
      handedOverAt: null,
      returnRequestedAt: null,
      returnedAt: null,
      updatedAt: new Date(),
      gear: {
        id: "gear",
        name: "Tent",
        brand: null,
        weightGrams: 0,
        userId: "owner",
        categoryId: "cat",
        size: null,
        model: null,
        notes: null,
        tempRating: null,
        isLendable: false,
        updatedAt: new Date(),
        condition: "GOOD" as const,
        imageUrl: null,
        createdAt: new Date(),
        category: { id: "cat", name: "Shelter", parentId: null },
      },
    },
  ];
  it("toggles packed status and refreshes only after success", async () => {
    render(
      <TripGearList tripId="trip" currentUserId="owner" gearList={gear} />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Mark Tent as packed" }),
    );
    await waitFor(() => expect(mocks.packed).toHaveBeenCalledWith("row", true));
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("surfaces a packed-status failure and re-enables the checkbox", async () => {
    mocks.packed.mockRejectedValue(new Error("offline"));
    render(
      <TripGearList tripId="trip" currentUserId="owner" gearList={gear} />,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: "Mark Tent as packed",
    });
    await userEvent.click(checkbox);
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(checkbox).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("shows personal gear in My gear without displaying another person’s personal entries", async () => {
    render(
      <TripGearList
        tripId="trip"
        currentUserId="owner"
        gearList={[
          ...gear,
          {
            ...gear[0],
            id: "personal",
            isShared: false,
            gear: { ...gear[0].gear, name: "My sleeping bag" },
          },
          {
            ...gear[0],
            id: "other",
            isShared: false,
            carriedById: "other",
            gear: {
              ...gear[0].gear,
              userId: "other",
              name: "Other personal gear",
            },
          },
        ]}
      />,
    );
    expect(screen.queryByText("My sleeping bag")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^My gear/ }));
    expect(screen.getByText("My sleeping bag")).toBeInTheDocument();
    expect(screen.queryByText("Other personal gear")).not.toBeInTheDocument();
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
  });

  it("hides packed entries on request and keeps their progress visible", async () => {
    render(
      <TripGearList
        tripId="trip"
        currentUserId="owner"
        gearList={[{ ...gear[0], isPacked: true, carriedById: null }]}
      />,
    );
    expect(screen.getByText("No carrier assigned")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Hide packed" }),
    );
    expect(
      screen.queryByRole("checkbox", { name: "Mark Tent as packed" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("1 of 1 gear entries packed")).toBeInTheDocument();
    expect(
      screen.getByText("Every entry in this view is packed."),
    ).toBeInTheDocument();
  });

  it("requires confirmation before removing group gear and allows cancellation", async () => {
    render(
      <TripGearList tripId="trip" currentUserId="owner" gearList={gear} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove Tent" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove item" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("row"));
  });

  it("filters upcoming and past trips and clears a failed search", async () => {
    const base = {
      location: "Ontario",
      type: "DAY_HIKE",
      difficulty: "EASY",
      distance: 0,
      elevationGain: 0,
      organizerId: "owner",
      participants: [],
      _count: { gearList: 0 },
      endDate: null,
    };
    render(
      <TripDashboardView
        userId="owner"
        invites={[]}
        initialTrips={[
          {
            ...base,
            id: "future",
            name: "Future hike",
            startDate: "2099-01-01",
          },
          { ...base, id: "past", name: "Past hike", startDate: "2000-01-01" },
        ]}
      />,
    );
    expect(screen.getByText("Future hike")).toBeInTheDocument();
    expect(screen.queryByText("Past hike")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^past/i }));
    expect(screen.getByText("Past hike")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search trips"), "Missing");
    await userEvent.click(
      screen.getByRole("button", { name: "Clear filters" }),
    );
    expect(screen.getByText("Future hike")).toBeInTheDocument();
    expect(screen.getByText("Past hike")).toBeInTheDocument();
  });
});

describe("crew invitation recovery", () => {
  const invites = [
    {
      id: "trip-a",
      name: "Ravine weekend",
      organizer: { username: "maya", fullName: "Maya", avatarUrl: null },
    },
    {
      id: "trip-b",
      name: "Lake loop",
      organizer: { username: "leo", fullName: "Leo", avatarUrl: null },
    },
  ];
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.respond.mockResolvedValue({ success: true });
  });

  it("locks only the responding invitation, suppresses duplicate clicks and opens the joined trip", async () => {
    let finish!: (value: unknown) => void;
    mocks.respond.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <TripDashboardView userId="owner" initialTrips={[]} invites={invites} />,
    );
    const first = within(
      screen.getByRole("article", { name: "Invitation to Ravine weekend" }),
    );
    const second = within(
      screen.getByRole("article", { name: "Invitation to Lake loop" }),
    );
    const join = first.getByRole("button", { name: "Join trip" });
    act(() => {
      fireEvent.click(join);
      fireEvent.click(join);
    });
    expect(mocks.respond).toHaveBeenCalledTimes(1);
    expect(first.getByRole("button", { name: "Decline" })).toBeDisabled();
    expect(second.getByRole("button", { name: "Join trip" })).toBeEnabled();
    await act(async () => finish({ success: true }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/trip-a");
    expect(first.getByRole("link", { name: "Open trip" })).toHaveAttribute(
      "href",
      "/dashboard/trips/trip-a",
    );
    expect(
      first.queryByRole("button", { name: "Join trip" }),
    ).not.toBeInTheDocument();
  });

  it("keeps failed responses visible for retry and declines without navigation", async () => {
    mocks.respond.mockRejectedValueOnce(new Error("offline"));
    render(
      <TripDashboardView
        userId="owner"
        initialTrips={[]}
        invites={[invites[0]]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your connection",
    );
    expect(mocks.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Invitation declined",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.respond).toHaveBeenLastCalledWith(
      "trip-a",
      "owner",
      "DECLINED",
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("ignores a pending response after the invitation is removed", async () => {
    let finish!: (value: unknown) => void;
    mocks.respond.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <TripDashboardView
        userId="owner"
        initialTrips={[]}
        invites={[invites[0]]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Join trip" }));
    view.rerender(
      <TripDashboardView userId="owner" initialTrips={[]} invites={[]} />,
    );
    await act(async () => finish({ success: true }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

it("allows a solo plan after friends fail without inviting an unverified initial friend", async () => {
  vi.clearAllMocks();
  mocks.friends.mockResolvedValueOnce({
    success: false,
    error: "Friends unavailable",
  });
  mocks.create.mockResolvedValueOnce({ success: true, data: { id: "solo" } });
  render(
    <CreateTripModal
      userId="owner"
      initialFriendId="friend-a"
      onSuccess={vi.fn()}
    />,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Friends unavailable",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Continue on my own" }),
  );
  expect(screen.getByText("Solo trip")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Make it a plan." }),
  ).toHaveFocus();
  expect(
    screen.getByText("Add a hike or place").closest("details"),
  ).not.toHaveAttribute("open");
  await userEvent.type(screen.getByLabelText("Trip Name"), "Solo weekend");
  fireEvent.change(screen.getByLabelText("Start Date"), {
    target: { value: "2027-01-01" },
  });
  await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
  expect(mocks.invite).not.toHaveBeenCalled();
  expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/solo");
});
