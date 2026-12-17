import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ClosetTripPicker } from "../ClosetTripPicker";

const mocks = vi.hoisted(() => ({ trips: vi.fn(), add: vi.fn() }));
vi.mock("@/app/actions/trips", () => ({ getTrips: mocks.trips }));
vi.mock("@/app/actions/tripGear", () => ({ addMultipleGearToTrip: mocks.add }));
const accepted = (id: string) => ({ user: { id }, status: "ACCEPTED" });
const trip = {
  id: "trip",
  name: "Crew weekend",
  location: "Algonquin",
  startDate: "2099-06-01",
  endDate: null,
  participants: [accepted("me"), accepted("alex")],
};
const props = {
  viewerId: "me",
  ownerId: "alex",
  ownerName: "Alex",
  gearIds: ["tent"],
  onClose: vi.fn(),
  onAdded: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.trips.mockResolvedValue({ success: true, data: [trip] });
  mocks.add.mockResolvedValue({ success: true, count: 1 });
});

it("offers only upcoming trips that both people have explicitly joined", async () => {
  mocks.trips.mockResolvedValue({
    success: true,
    data: [
      trip,
      {
        ...trip,
        id: "invited-owner",
        name: "Owner invited",
        participants: [
          accepted("me"),
          { user: { id: "alex" }, status: "INVITED" },
        ],
      },
      {
        ...trip,
        id: "invited-viewer",
        name: "Viewer invited",
        participants: [
          accepted("alex"),
          { user: { id: "me" }, status: "INVITED" },
        ],
      },
      { ...trip, id: "past", name: "Old trip", startDate: "2020-01-01" },
    ],
  });
  render(<ClosetTripPicker {...props} />);
  expect(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Add 1 item" })).toBeDisabled();
  expect(mocks.add).not.toHaveBeenCalled();
});

it("retries loading and keeps a failed addition selected for retry", async () => {
  mocks.trips.mockRejectedValueOnce(new Error("offline"));
  mocks.add.mockResolvedValueOnce({
    success: false,
    error: "The owner must rejoin this trip.",
  });
  render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Retry loading trips" }),
  );
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The owner must rejoin this trip.",
  );
  expect(screen.getByRole("radio", { name: /Crew weekend/ })).toBeChecked();
  expect(props.onAdded).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
  expect(mocks.add).toHaveBeenLastCalledWith("trip", ["tent"], "me", true);
  expect(props.onAdded).toHaveBeenCalledWith({
    id: "trip",
    name: "Crew weekend",
    count: 1,
  });
});

it("locks closing and duplicate additions while the save is pending", async () => {
  let finish!: (value: { success: true; count: number }) => void;
  mocks.add.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
  expect(screen.getByRole("button", { name: "Adding gear…" })).toBeDisabled();
  expect(screen.getByRole("radio", { name: /Crew weekend/ })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(props.onClose).not.toHaveBeenCalled();
  expect(mocks.add).toHaveBeenCalledTimes(1);
  await act(async () => finish({ success: true, count: 0 }));
  expect(props.onAdded).toHaveBeenCalledWith({
    id: "trip",
    name: "Crew weekend",
    count: 0,
  });
});

it("ignores old trip and save responses after switching closet owners", async () => {
  let finish!: (value: { success: true; count: number }) => void;
  mocks.add.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
  mocks.trips.mockResolvedValue({ success: true, data: [] });
  view.rerender(<ClosetTripPicker {...props} ownerId="sam" ownerName="Sam" />);
  await waitFor(() =>
    expect(screen.getByText("No shared trips yet")).toBeInTheDocument(),
  );
  await act(async () => finish({ success: true, count: 1 }));
  expect(props.onAdded).not.toHaveBeenCalled();
  expect(
    screen.getByRole("link", { name: "Plan with Sam" }),
  ).toBeInTheDocument();
});
