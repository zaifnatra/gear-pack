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
  it.each(["UNAUTHENTICATED", "FORBIDDEN"])("clears private fields after %s and keeps the same session denied", async (code) => {
    mocks.create.mockResolvedValueOnce({ success: false, code, error: "Private provider detail" });
    const view = render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "Private tent draft");
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(screen.getByRole("button", { name: "Publish listing" }));
    expect(screen.getByRole("alert")).toHaveTextContent(code === "UNAUTHENTICATED" ? "Sign in again" : "no longer have access");
    expect(screen.getByRole("link", { name: code === "UNAUTHENTICATED" ? "Sign in" : "Try again" })).toHaveAttribute("href", code === "UNAUTHENTICATED" ? "/login?next=%2Fdashboard%2Fmarketplace%2Fnew" : "/dashboard/marketplace/new");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish listing" })).not.toBeInTheDocument();
    expect(screen.queryByText("Private provider detail")).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    view.rerender(<ListingForm actorId="seller" items={[...items]} initialGearId="tent" />);
    expect(screen.queryByLabelText("Description")).not.toBeInTheDocument();
    view.rerender(<ListingForm actorId="other" items={items} initialGearId="tent" />);
    expect(screen.getByLabelText("Description")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Publish listing" })).toBeEnabled();
  });
  it.each(["UNAUTHENTICATED", "FORBIDDEN"])("ignores a late %s response from the previous actor", async (code) => {
    let finish!: (value: { success: false; code: string }) => void;
    mocks.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "Old private draft");
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    fireEvent.submit(screen.getByLabelText("Description").closest("form")!);
    view.rerender(<ListingForm actorId="other" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "New private draft");
    await act(async () => finish({ success: false, code }));
    expect(screen.getByLabelText("Description")).toHaveValue("New private draft");
    expect(screen.getByRole("button", { name: "Publish listing" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it("preserves private draft fields after a temporary unavailable response", async () => {
    mocks.create.mockResolvedValueOnce({ success: false, code: "UNAVAILABLE", error: "Try shortly" });
    render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "Prepared draft");
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(screen.getByRole("button", { name: "Publish listing" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Try shortly");
    expect(screen.getByLabelText("Closet item")).toHaveValue("tent");
    expect(screen.getByLabelText("Description")).toHaveValue("Prepared draft");
    expect(screen.getByLabelText("Price (CAD)")).toHaveValue("45");
    expect(screen.getByLabelText("Pickup area")).toHaveValue("Toronto");
    expect(screen.getByRole("button", { name: "Publish listing" })).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("preserves an uncertain publication draft and retries identical details", async () => {
    mocks.create.mockRejectedValueOnce(new Error("Response lost")).mockResolvedValueOnce({ success: true, data: { id: "confirmed-listing" } });
    render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "Good condition tent");
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(screen.getByRole("button", { name: "Publish listing" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Retry with the same details to confirm your listing");
    expect(screen.getByLabelText("Closet item")).toHaveValue("tent");
    expect(screen.getByLabelText("Description")).toHaveValue("Good condition tent");
    expect(screen.getByLabelText("Price (CAD)")).toHaveValue("45");
    expect(screen.getByLabelText("Pickup area")).toHaveValue("Toronto");
    expect(mocks.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Publish listing" }));
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1]).toEqual(mocks.create.mock.calls[0]);
    expect(mocks.push).toHaveBeenCalledWith("/marketplace/confirmed-listing");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("clears removed gear without losing the listing draft or restoring old selection", async () => {
    mocks.create.mockResolvedValue({ success: true, data: { id: "pack-listing" } });
    const view = render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.type(screen.getByLabelText("Description"), "Prepared description");
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    view.rerender(<ListingForm actorId="seller" items={[items[1]]} initialGearId="tent" />);
    expect(screen.getByRole("alert")).toHaveTextContent("That item is no longer in your closet. Choose another item.");
    expect(screen.getByLabelText("Closet item")).toHaveValue("");
    expect(screen.getByLabelText("Listing title")).toHaveValue("");
    expect(screen.getByLabelText("Description")).toHaveValue("Prepared description");
    expect(screen.getByLabelText("Price (CAD)")).toHaveValue("45");
    expect(screen.getByLabelText("Pickup area")).toHaveValue("Toronto");
    fireEvent.submit(screen.getByLabelText("Description").closest("form")!);
    expect(mocks.create).not.toHaveBeenCalled();
    view.rerender(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    expect(screen.getByLabelText("Closet item")).toHaveValue("");
    await userEvent.selectOptions(screen.getByLabelText("Closet item"), "pack");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Listing title")).toHaveValue("pack");
    await userEvent.click(screen.getByRole("button", { name: "Publish listing" }));
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith({ gearId: "pack", title: "pack", description: "Prepared description", priceCents: 4500, currency: "CAD", pickupArea: "Toronto" }, "seller");
    expect(mocks.push).toHaveBeenCalledWith("/marketplace/pack-listing");
  });
  it("preserves selected gear and a customized title when owned gear refreshes", async () => {
    const view = render(<ListingForm actorId="seller" items={items} initialGearId="tent" />);
    await userEvent.click(screen.getByText("Customize title"));
    const title = screen.getByLabelText("Listing title");
    await userEvent.clear(title);
    await userEvent.type(title, "My trail tent");
    await userEvent.type(screen.getByLabelText("Description"), "Existing draft");
    view.rerender(<ListingForm actorId="seller" items={items.map(item => ({ ...item, name: `${item.name} updated` }))} initialGearId="tent" />);
    expect(screen.getByLabelText("Closet item")).toHaveValue("tent");
    expect(screen.getByLabelText("Listing title")).toHaveValue("My trail tent");
    expect(screen.getByLabelText("Description")).toHaveValue("Existing draft");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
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
