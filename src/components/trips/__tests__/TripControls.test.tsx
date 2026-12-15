import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CreateTripModal } from "@/components/trips/CreateTripModal";
import { TripGearList } from "@/components/trips/TripGearList";
import { TripDashboardView } from "@/components/trips/TripDashboardView";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  create: vi.fn(),
  packed: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/dashboard/trips",
}));
vi.mock("@/app/actions/trips", () => ({
  createTrip: mocks.create,
  respondToTripInvite: vi.fn(),
}));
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
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue({ success: true });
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

  it("opens straight into the manual form and submits all entered details", async () => {
    const success = vi.fn();
    render(<CreateTripModal userId="owner" onSuccess={success} />);
    await userEvent.type(screen.getByLabelText("Trip Name"), "Trail weekend");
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
  });

  it("keeps entered data and shows backend errors when creation fails", async () => {
    mocks.create.mockResolvedValue({
      success: false,
      error: "End date must be on or after the start date.",
    });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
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
    fireEvent.submit(screen.getByLabelText("Trip Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("try again");
  });

  it("opens PackBot only when requested", async () => {
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Plan with PackBot" }),
    );
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips?chat=open");
  });

  it("keeps route details optional and opens the created packing plan", async () => {
    mocks.create.mockResolvedValue({ success: true, data: { id: "new-trip" } });
    render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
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

  const gear = [
    {
      id: "row",
      tripId: "trip",
      gearId: "gear",
      isShared: true,
      isPacked: false,
      quantity: 1,
      carriedById: null,
      carrier: null,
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
        gearList={[{ ...gear[0], isPacked: true }]}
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
