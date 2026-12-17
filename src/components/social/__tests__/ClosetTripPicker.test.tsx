import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ClosetTripPicker } from "../ClosetTripPicker";

const mocks = vi.hoisted(() => ({ trips: vi.fn(), add: vi.fn() }));
vi.mock("@/app/actions/sharedTripChoices", () => ({
  getSharedOngoingTripChoices: mocks.trips,
}));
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
  mocks.trips.mockResolvedValue({
    success: true,
    data: [trip],
    nextCursor: null,
    total: 1,
  });
  mocks.add.mockResolvedValue({ success: true, count: 1 });
});

it("uses the server's shared ongoing trip page before selecting gear", async () => {
  render(<ClosetTripPicker {...props} />);
  expect(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(1);
  expect(mocks.trips).toHaveBeenCalledWith("me", "alex");
  expect(screen.getByRole("button", { name: "Add 1 item" })).toBeDisabled();
  expect(mocks.add).not.toHaveBeenCalled();
});

it("loads more shared trips without losing the selection and retries a failed page", async () => {
  mocks.trips.mockResolvedValueOnce({
    success: true,
    data: [trip],
    nextCursor: "page-two",
    total: 2,
  });
  mocks.trips.mockRejectedValueOnce(new Error("offline"));
  mocks.trips.mockResolvedValueOnce({
    success: true,
    data: [trip, { ...trip, id: "later", name: "Later weekend" }],
    nextCursor: null,
    total: 2,
  });
  render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Load more trips" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load more trips",
  );
  expect(screen.getByRole("radio", { name: /Crew weekend/ })).toBeChecked();
  await userEvent.click(
    screen.getByRole("button", { name: "Retry more trips" }),
  );
  expect(
    await screen.findByRole("radio", { name: /Later weekend/ }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  expect(screen.getByRole("radio", { name: /Crew weekend/ })).toBeChecked();
  expect(mocks.trips).toHaveBeenLastCalledWith("me", "alex", {
    cursor: "page-two",
  });
});

it("clears selection and private trips when another page denies access", async () => {
  mocks.trips.mockResolvedValueOnce({
    success: true,
    data: [trip],
    nextCursor: "page-two",
    total: 2,
  });
  mocks.trips.mockResolvedValueOnce({
    success: false,
    code: "FORBIDDEN",
    error: "Friendship changed",
  });
  render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Load more trips" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Friendship changed",
  );
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Add 1 item" }),
  ).not.toBeInTheDocument();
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

it("refreshes an expired page cursor and keeps a still-valid selected trip", async () => {
  mocks.trips.mockResolvedValueOnce({
    success: true,
    data: [trip],
    nextCursor: "old-day",
    total: 2,
  });
  mocks.trips.mockResolvedValueOnce({
    success: false,
    code: "CONFLICT",
    error: "Refresh trips",
  });
  mocks.trips.mockResolvedValueOnce({
    success: true,
    data: [trip],
    nextCursor: "new-day",
    total: 2,
  });
  render(<ClosetTripPicker {...props} />);
  await userEvent.click(
    await screen.findByRole("radio", { name: /Crew weekend/ }),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Load more trips" }),
  );
  await waitFor(() => expect(mocks.trips).toHaveBeenCalledTimes(3));
  expect(mocks.trips).toHaveBeenLastCalledWith("me", "alex");
  expect(screen.getByRole("radio", { name: /Crew weekend/ })).toBeChecked();
});
