import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ListingForm } from "../ListingForm";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/marketplace", () => ({ createListing: mocks.create }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
const items = ["tent", "pack"].map((id) => ({
  id,
  name: id,
  brand: null,
  imageUrl: null,
  weightGrams: null,
  condition: "GOOD",
  category: null,
}));

describe("listing form sessions", () => {
  beforeEach(() => vi.clearAllMocks());
  it("selects the requested gear and clears the previous route draft", async () => {
    const view = render(
      <ListingForm actorId="seller" items={items} initialGearId="tent" />,
    );
    await userEvent.type(screen.getByLabelText("Description"), "Tent draft");
    view.rerender(
      <ListingForm actorId="seller" items={items} initialGearId="pack" />,
    );
    expect(screen.getByLabelText("Closet item")).toHaveValue("pack");
    expect(screen.getByLabelText("Listing title")).toHaveValue("pack");
    expect(screen.getByLabelText("Description")).toHaveValue("");
  });
  it.each(["account", "gear"])(
    "ignores a publication from the previous %s session",
    async (change) => {
      let finish!: (value: { success: true; data: { id: string } }) => void;
      mocks.create.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      const view = render(
        <ListingForm actorId="seller" items={items} initialGearId="tent" />,
      );
      await userEvent.type(screen.getByLabelText("Description"), "Tent draft");
      await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
      await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
      fireEvent.submit(screen.getByLabelText("Description").closest("form")!);
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ gearId: "tent" }),
        "seller",
      );
      view.rerender(
        <ListingForm
          actorId={change === "account" ? "other" : "seller"}
          items={items}
          initialGearId={change === "gear" ? "pack" : "tent"}
        />,
      );
      await userEvent.type(screen.getByLabelText("Description"), "New draft");
      await act(async () =>
        finish({ success: true, data: { id: "old-listing" } }),
      );
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.refresh).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Description")).toHaveValue("New draft");
      expect(
        screen.getByRole("button", { name: "Publish listing" }),
      ).toBeEnabled();
    },
  );
});
