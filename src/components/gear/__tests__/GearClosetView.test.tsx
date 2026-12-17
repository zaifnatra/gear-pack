import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GearClosetView } from "@/components/gear/GearClosetView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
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
vi.mock("@/components/gear/GearForm", () => ({
  GearForm: ({ onDenied }: { onDenied: () => void }) => <div>Gear editor<button onClick={onDenied}>Deny editor access</button></div>,
}));
const items = [
  {
    id: "tent",
    name: "Trail tent",
    brand: "Brand A",
    weightGrams: 1200,
    condition: "GOOD",
    category: { id: "shelter", name: "Shelter" },
    imageUrl: null,
  },
  {
    id: "pack",
    name: "Day pack",
    brand: "Brand B",
    weightGrams: null,
    condition: "NEW",
    category: { id: "packs", name: "Packs" },
    imageUrl: null,
  },
];
describe("gear closet controls", () => {
  it("clears the private closet and editor after a mutation denial until the account changes", async () => {
    const view = render(<GearClosetView userId="owner" initialItems={items} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit Trail tent" }));
    await userEvent.click(screen.getByRole("button", { name: "Deny editor access" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Sign in again");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Trail tent")).not.toBeInTheDocument();
    expect(screen.queryByText("Day pack")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    view.rerender(<GearClosetView userId="owner" initialItems={[...items]} />);
    expect(screen.queryByText("Trail tent")).not.toBeInTheDocument();
    view.rerender(<GearClosetView userId="other" initialItems={[items[1]]} />);
    expect(screen.getByText("Day pack")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Item" })).toBeEnabled();
  });
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:export");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("closes the previous account editor and resets filters on account changes", async () => {
    const view = render(<GearClosetView userId="owner" initialItems={items} />);
    await userEvent.type(screen.getByLabelText("Search gear"), "Tent");
    await userEvent.click(
      screen.getByRole("button", { name: "Edit Trail tent" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Edit gear");
    view.rerender(<GearClosetView userId="other" initialItems={[items[1]]} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search gear")).toHaveValue("");
    expect(screen.getByText("Day pack")).toBeInTheDocument();
  });

  it("filters by search and category and clears an empty result", async () => {
    render(<GearClosetView userId="owner" initialItems={items} />);
    await userEvent.type(screen.getByLabelText("Search gear"), "Tent");
    expect(screen.getByText("Trail tent")).toBeInTheDocument();
    expect(screen.queryByText("Day pack")).not.toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByLabelText("Filter by category"),
      "packs",
    );
    expect(screen.getByText("No matching gear")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Clear filters" }),
    );
    expect(screen.getByText("Day pack")).toBeInTheDocument();
  });

  it("exports the filtered inventory and creates a CSV download", async () => {
    render(<GearClosetView userId="owner" initialItems={items} />);
    await userEvent.type(screen.getByLabelText("Search gear"), "Tent");
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const blob = vi.mocked(URL.createObjectURL).mock.calls.at(-1)![0] as Blob;
    const csv = await blob.text();
    expect(csv).toContain("Trail tent");
    expect(csv).not.toContain("Day pack");
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();
  });

  it("opens and closes the gear editor from add and edit controls", async () => {
    render(<GearClosetView userId="owner" initialItems={items} />);
    await userEvent.click(screen.getByRole("button", { name: "Add Item" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Gear editor");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Edit Trail tent" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Edit gear");
  });

  it("discloses unknown weights and supports sorting", async () => {
    render(<GearClosetView userId="owner" initialItems={items} />);
    expect(
      screen.getByText(/Totals include known weights only/),
    ).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByLabelText("Sort gear"),
      "lightest",
    );
    const cards = screen.getAllByRole("button", { name: /^Edit / });
    expect(cards[0]).toHaveAccessibleName("Edit Trail tent");
  });
});
