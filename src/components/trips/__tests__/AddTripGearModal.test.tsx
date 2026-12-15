import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  add: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/gear", () => ({ getGearItems: mocks.get }));
vi.mock("@/app/actions/tripGear", () => ({ addMultipleGearToTrip: mocks.add }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
import { AddTripGearModal } from "../AddTripGearModal";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    success: true,
    data: [
      { id: "tent", name: "Existing tent", brand: null, weightGrams: 1800 },
      { id: "stove", name: "New stove", brand: null, weightGrams: 300 },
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
    await screen.findByRole("link", { name: "Add gear to your closet →" }),
  ).toHaveAttribute("href", "/dashboard/gear");
  expect(screen.getByRole("button", { name: "Add 0 Items" })).toBeDisabled();
});
