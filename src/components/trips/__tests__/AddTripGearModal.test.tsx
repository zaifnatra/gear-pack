import { beforeEach, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  add: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/tripGear", () => ({
  addMultipleGearToTrip: mocks.add,
  getTripClosetGear: mocks.get,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
import { AddTripGearModal } from "../AddTripGearModal";
it("keeps pending gear additions open and submits the selected gear only once", async () => {
  let finish!: (value: { success: false; error: string }) => void;
  mocks.add.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const close = vi.fn();
  render(
    <AddTripGearModal isOpen onClose={close} tripId="trip" userId="owner" />,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  const add = screen.getByRole("button", { name: "Add 1 Item" });
  act(() => {
    fireEvent.click(add);
    fireEvent.click(add);
  });
  expect(mocks.add).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Search crew closets")).toBeDisabled();
  await act(async () => finish({ success: false, error: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(screen.getByRole("button", { name: /New stove/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: "Add 1 Item" })).toBeEnabled();
});
it("retries a failed closet load without claiming the closet is empty", async () => {
  mocks.get.mockRejectedValueOnce(new Error("offline"));
  render(
    <AddTripGearModal isOpen onClose={vi.fn()} tripId="trip" userId="owner" />,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load");
  expect(
    screen.queryByText("No gear available from your crew yet."),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Add gear to your closet" }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Retry loading closets" }),
  );
  expect(
    await screen.findByRole("button", { name: /New stove/ }),
  ).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it("drops selections when the active trip changes", async () => {
  const props = { isOpen: true, onClose: vi.fn(), userId: "owner" };
  const view = render(<AddTripGearModal {...props} tripId="first" />);
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  let finish!: (value: unknown) => void;
  mocks.get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  view.rerender(<AddTripGearModal {...props} tripId="second" />);
  await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("second", true));
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: /New stove/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Loading crew closets");
  await act(async () =>
    finish({
      success: true,
      data: [
        {
          id: "stove",
          name: "New stove",
          brand: null,
          weightGrams: 300,
          userId: "owner",
          user: { id: "owner", username: "Me" },
        },
      ],
    }),
  );
  expect(
    await screen.findByRole("button", { name: /New stove/ }),
  ).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
});
it("removes selections already added by refreshed trip data", async () => {
  const props = {
    isOpen: true,
    onClose: vi.fn(),
    userId: "owner",
    tripId: "trip",
  };
  const view = render(<AddTripGearModal {...props} />);
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  view.rerender(<AddTripGearModal {...props} existingGearIds={["stove"]} />);
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: /New stove/ }),
  ).not.toBeInTheDocument();
  view.rerender(<AddTripGearModal {...props} existingGearIds={[]} />);
  expect(screen.getByRole("button", { name: /New stove/ })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
  expect(mocks.add).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: /New stove/ }));
  expect(screen.getByRole("button", { name: "Add 1 Item" })).toBeEnabled();
});
it("does not let a previous trip's pending completion close the new trip picker", async () => {
  let finish!: (value: { success: true }) => void;
  mocks.add.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const props = { isOpen: true, onClose: vi.fn(), userId: "owner" };
  const view = render(<AddTripGearModal {...props} tripId="first" />);
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  view.rerender(<AddTripGearModal {...props} tripId="second" />);
  await act(async () => finish({ success: true }));
  expect(props.onClose).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    success: true,
    data: [
      {
        id: "tent",
        name: "Existing tent",
        brand: null,
        weightGrams: 1800,
        userId: "owner",
        user: { id: "owner", username: "Me" },
      },
      {
        id: "stove",
        name: "New stove",
        brand: null,
        weightGrams: 300,
        userId: "owner",
        user: { id: "owner", username: "Me" },
      },
    ],
  });
  mocks.add.mockResolvedValue({ success: true });
  HTMLDialogElement.prototype.showModal = vi.fn(function (
    this: HTMLDialogElement,
  ) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
});
it("hides already-listed equipment and preserves personal packing mode", async () => {
  const close = vi.fn();
  render(
    <AddTripGearModal
      isOpen
      onClose={close}
      tripId="trip"
      userId="owner"
      isShared={false}
      existingGearIds={["tent"]}
    />,
  );
  const stove = await screen.findByRole("button", { name: /New stove/ });
  expect(screen.queryByText("Existing tent")).not.toBeInTheDocument();
  await userEvent.click(stove);
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  expect(mocks.add).toHaveBeenCalledWith("trip", ["stove"], "owner", false);
  expect(close).toHaveBeenCalled();
});
it("keeps a failed selection available for retry", async () => {
  mocks.add.mockResolvedValue({ success: false, error: "Please retry." });
  const close = vi.fn();
  render(
    <AddTripGearModal isOpen onClose={close} tripId="trip" userId="owner" />,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Please retry.");
  expect(screen.getByRole("button", { name: /New stove/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(close).not.toHaveBeenCalled();
});
it("gives an empty closet a clear next action", async () => {
  mocks.get.mockResolvedValue({ success: true, data: [] });
  render(
    <AddTripGearModal isOpen onClose={vi.fn()} tripId="trip" userId="owner" />,
  );
  expect(
    await screen.findByRole("link", { name: "Add gear to your closet" }),
  ).toHaveAttribute("href", "/dashboard/gear");
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
});

it("browses accepted crew closets, filters by owner and selects friend gear as shared", async () => {
  mocks.get.mockResolvedValue({
    success: true,
    data: [
      {
        id: "mine",
        name: "My pack",
        userId: "owner",
        user: { id: "owner", username: "Me" },
      },
      {
        id: "friend-tent",
        name: "Rae tent",
        userId: "rae",
        user: { id: "rae", username: "Rae" },
      },
    ],
  });
  render(
    <AddTripGearModal isOpen onClose={vi.fn()} tripId="trip" userId="owner" />,
  );
  await screen.findByRole("button", { name: /Rae tent/ });
  expect(mocks.get).toHaveBeenCalledWith("trip", true);
  await userEvent.click(screen.getByRole("button", { name: "Rae’s closet" }));
  expect(screen.queryByText("My pack")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Rae tent/ }));
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  expect(mocks.add).toHaveBeenCalledWith(
    "trip",
    ["friend-tent"],
    "owner",
    true,
  );
});

it("reviews selections across closet filters and reports incomplete weights honestly", async () => {
  mocks.get.mockResolvedValue({
    success: true,
    data: [
      {
        id: "mine",
        name: "My pack",
        weightGrams: 1000,
        userId: "owner",
        user: { id: "owner", username: "Me" },
        category: { name: "Backpacks" },
      },
      {
        id: "friend-tent",
        name: "Rae tent",
        weightGrams: null,
        userId: "rae",
        user: { id: "rae", username: "Rae" },
        category: { name: "Shelter" },
      },
    ],
  });
  render(
    <AddTripGearModal isOpen onClose={vi.fn()} tripId="trip" userId="owner" />,
  );
  await userEvent.click(await screen.findByRole("button", { name: /My pack/ }));
  await userEvent.click(screen.getByRole("button", { name: "Rae’s closet" }));
  await userEvent.type(
    screen.getByLabelText("Search crew closets"),
    "  shelter  ",
  );
  await userEvent.click(screen.getByRole("button", { name: /Rae tent/ }));
  expect(
    screen.queryByRole("button", { name: /My pack/ }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Review 2 selected" }),
  );
  expect(screen.getByRole("button", { name: /My pack/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: /Rae tent/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    screen.getByText("1.00 kg known · 1 missing weight"),
  ).toBeInTheDocument();
});

it("ignores a previous session's completion after the same trip picker is reopened", async () => {
  let finish!: (value: { success: true }) => void;
  mocks.add.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const props = { onClose: vi.fn(), tripId: "trip", userId: "owner" };
  const view = render(<AddTripGearModal {...props} isOpen />);
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  view.rerender(<AddTripGearModal {...props} isOpen={false} />);
  view.rerender(<AddTripGearModal {...props} isOpen />);
  await userEvent.click(
    await screen.findByRole("button", { name: /Existing tent/ }),
  );
  await act(async () => finish({ success: true }));
  expect(props.onClose).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /Existing tent/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: "Add 1 Item" })).toBeEnabled();
});

it("clears failed selections and errors when reopened", async () => {
  mocks.add.mockResolvedValueOnce({ success: false, error: "Unavailable now" });
  const props = { onClose: vi.fn(), tripId: "trip", userId: "owner" };
  const view = render(<AddTripGearModal {...props} isOpen />);
  await userEvent.click(
    await screen.findByRole("button", { name: /New stove/ }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable now");
  view.rerender(<AddTripGearModal {...props} isOpen={false} />);
  view.rerender(<AddTripGearModal {...props} isOpen />);
  await screen.findByRole("button", { name: /New stove/ });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
});

it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears loaded crew gear and selection after %s", async code => {
  mocks.add.mockResolvedValueOnce({ success: false, code, error: "Closets unavailable" });
  render(<AddTripGearModal isOpen onClose={vi.fn()} tripId="trip" userId="owner" />);
  await userEvent.click(await screen.findByRole("button", { name: /New stove/ }));
  await userEvent.click(screen.getByRole("button", { name: "Add 1 Item" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Closets unavailable");
  expect(screen.queryByRole("button", { name: /New stove/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Add.*Item/ })).not.toBeInTheDocument();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
