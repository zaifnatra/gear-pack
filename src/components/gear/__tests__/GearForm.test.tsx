import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { GearForm } from "@/components/gear/GearForm";

vi.mock("@/app/actions/gear", () => ({
  createGearItem: vi
    .fn()
    .mockResolvedValue({ success: true, data: { id: "1" } }),
  updateGearItem: vi
    .fn()
    .mockResolvedValue({ success: true, data: { id: "1" } }),
  deleteGearItem: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/app/actions/categories", () => ({
  getCategories: vi.fn().mockResolvedValue({
    success: true,
    data: [
      {
        id: "parent-1",
        name: "Shelter",
        children: [{ id: "child-1", name: "Tent" }],
      },
    ],
  }),
}));

vi.mock("@/components/ui/ImageUpload", () => ({
  ImageUpload: ({
    onUploadComplete,
  }: {
    onUploadComplete: (url: string) => void;
  }) => (
    <button
      type="button"
      onClick={() => onUploadComplete("https://example.com/img.jpg")}
    >
      Upload Image
    </button>
  ),
}));

describe("GearForm", () => {
  it.each(["create", "update", "delete"] as const)("clears private gear fields after explicit %s denial", async operation => {
    const actions = await import("@/app/actions/gear");
    const action = operation === "create" ? actions.createGearItem : operation === "update" ? actions.updateGearItem : actions.deleteGearItem;
    vi.mocked(action).mockResolvedValueOnce({ success: false, error: "Access lost", code: "UNAUTHENTICATED" } as never);
    const deny = vi.fn();
    render(<GearForm userId="user-1" onSuccess={onSuccess} onDenied={deny} initialData={operation === "create" ? undefined : { id: "tent", name: "Private tent", brand: "", categoryId: "child-1", condition: "GOOD", imageUrl: null, weightGrams: 500 }} />);
    await screen.findByText("Tent", { selector: "option" });
    if (operation === "delete") {
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      await userEvent.click(screen.getByRole("button", { name: "Yes, Delete" }));
    } else fireEvent.submit(screen.getByLabelText("Item Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in again");
    expect(screen.queryByLabelText("Item Name")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fdashboard%2Fgear");
    expect(deny).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
  });
  it("clears a lifecycle-forbidden draft but preserves a thrown provider outage draft", async () => {
    const { createGearItem } = await import("@/app/actions/gear");
    vi.mocked(createGearItem).mockRejectedValueOnce(new Error("Authentication temporarily unavailable")).mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Deleting account" } as never);
    const deny = vi.fn();
    render(<GearForm userId="user-1" onSuccess={onSuccess} onDenied={deny} />);
    await screen.findByText("Tent", { selector: "option" });
    await userEvent.type(screen.getByLabelText("Item Name"), "Private draft");
    fireEvent.submit(screen.getByLabelText("Item Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Please try again");
    expect(screen.getByLabelText("Item Name")).toHaveValue("Private draft");
    expect(deny).not.toHaveBeenCalled();
    fireEvent.submit(screen.getByLabelText("Item Name").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in again");
    expect(screen.queryByLabelText("Item Name")).not.toBeInTheDocument();
    expect(deny).toHaveBeenCalledOnce();
  });
  it("focuses safe cancellation and restores the delete trigger without losing the gear draft", async () => {
    render(<GearForm userId="user-1" onSuccess={onSuccess} initialData={{ id: "tent", name: "Tent", brand: "", categoryId: "child-1", condition: "GOOD", imageUrl: null, weightGrams: 500 }} />);
    await screen.findByText("Tent", { selector: "option" });
    await userEvent.clear(screen.getByLabelText("Item Name"));
    await userEvent.type(screen.getByLabelText("Item Name"), "Edited tent");
    await userEvent.clear(screen.getByLabelText("Weight (g)"));
    await userEvent.type(screen.getByLabelText("Weight (g)"), "600");
    screen.getByRole("button", { name: "Delete" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Yes, Delete" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();
    expect(screen.getByLabelText("Item Name")).toHaveValue("Edited tent");
    expect(screen.getByLabelText("Weight (g)")).toHaveValue(600);
    const { deleteGearItem } = await import("@/app/actions/gear");
    expect(deleteGearItem).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
  it("ignores an old save completion after switching accounts and keeps the new draft", async () => {
    const { createGearItem } = await import("@/app/actions/gear");
    let finish!: (value: Awaited<ReturnType<typeof createGearItem>>) => void;
    vi.mocked(createGearItem).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const busy = vi.fn();
    const view = render(
      <GearForm userId="user-1" onSuccess={onSuccess} onBusyChange={busy} />,
    );
    await screen.findByText("Tent");
    await user.type(screen.getByLabelText("Item Name"), "Old account tent");
    fireEvent.submit(screen.getByLabelText("Item Name").closest("form")!);
    view.rerender(
      <GearForm userId="user-2" onSuccess={onSuccess} onBusyChange={busy} />,
    );
    await screen.findByText("Tent");
    expect(screen.getByLabelText("Item Name")).toHaveValue("");
    await user.type(screen.getByLabelText("Item Name"), "New account pack");
    busy.mockClear();
    await act(async () =>
      finish({ success: true, data: { id: "old-item" } } as Awaited<
        ReturnType<typeof createGearItem>
      >),
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(busy).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Item Name")).toHaveValue("New account pack");
    expect(screen.getByRole("button", { name: "Add to Closet" })).toBeEnabled();
  });

  it("ignores an old deletion completion after opening a different gear item", async () => {
    const { deleteGearItem } = await import("@/app/actions/gear");
    let finish!: (value: Awaited<ReturnType<typeof deleteGearItem>>) => void;
    vi.mocked(deleteGearItem).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const initialData = {
      id: "old-item",
      name: "Old tent",
      brand: "",
      categoryId: "",
      condition: "GOOD",
      imageUrl: null,
      weightGrams: null,
    };
    const view = render(
      <GearForm
        userId="user-1"
        onSuccess={onSuccess}
        initialData={initialData}
      />,
    );
    await screen.findByText("Tent");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Yes, Delete" }));
    view.rerender(
      <GearForm
        userId="user-1"
        onSuccess={onSuccess}
        initialData={{ ...initialData, id: "new-item", name: "New pack" }}
      />,
    );
    await act(async () => finish({ success: true }));
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Item Name")).toHaveValue("New pack");
  });
  it("retries category loading without requiring the draft to be reopened", async () => {
    const { getCategories } = await import("@/app/actions/categories");
    vi.mocked(getCategories).mockResolvedValueOnce({
      success: false,
      error: "Unavailable.",
    });
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);
    await user.type(
      screen.getByPlaceholderText("e.g. Zpacks Duplex"),
      "My draft tent",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load categories",
    );
    await user.click(
      screen.getByRole("button", { name: "Retry loading categories" }),
    );
    await screen.findByText("Tent");
    expect(screen.getByLabelText("Item Name")).toHaveValue("My draft tent");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("locks fields while saving and restores the failed draft for retry", async () => {
    const { createGearItem } = await import("@/app/actions/gear");
    let finish!: (value: Awaited<ReturnType<typeof createGearItem>>) => void;
    vi.mocked(createGearItem).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);
    await screen.findByText("Tent");
    const name = screen.getByLabelText("Item Name");
    await user.type(name, "My draft tent");
    fireEvent.submit(name.closest("form")!);
    expect(name).toBeDisabled();
    await act(async () =>
      finish({
        success: false,
        error: "Try again.",
        code: "BAD_REQUEST",
        data: undefined,
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
    expect(name).toBeEnabled();
    expect(name).toHaveValue("My draft tent");
  });
  const onSuccess = vi.fn();
  const user = userEvent.setup();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the Item Name input", async () => {
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);
    await screen.findByText("Tent");
    expect(
      screen.getByPlaceholderText("e.g. Zpacks Duplex"),
    ).toBeInTheDocument();
  });

  it("loads and renders categories from the action", async () => {
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);
    expect(await screen.findByText("Tent")).toBeInTheDocument();
  });

  it('shows "Add to Closet" button when no initialData', async () => {
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);
    await screen.findByText("Tent");
    expect(screen.getByText("Add to Closet")).toBeInTheDocument();
  });

  it('shows "Save Changes" and "Delete" button when editing', async () => {
    render(
      <GearForm
        userId="user-1"
        onSuccess={onSuccess}
        initialData={{
          id: "gear-1",
          name: "Old Tent",
          brand: "",
          weightGrams: 500,
          categoryId: "child-1",
          condition: "GOOD",
        }}
      />,
    );
    await screen.findByText("Tent");
    expect(screen.getByText("Save Changes")).toBeInTheDocument();
    expect(screen.getByText("Delete")).toBeInTheDocument();
  });

  it("calls createGearItem with correct name on submit", async () => {
    const { createGearItem } = await import("@/app/actions/gear");
    render(<GearForm userId="user-1" onSuccess={onSuccess} />);

    await user.type(
      screen.getByPlaceholderText("e.g. Zpacks Duplex"),
      "Zpacks Duplex",
    );
    fireEvent.submit(
      screen.getByPlaceholderText("e.g. Zpacks Duplex").closest("form")!,
    );

    await waitFor(() => {
      expect(createGearItem).toHaveBeenCalledWith(
        "user-1",
        expect.objectContaining({ name: "Zpacks Duplex" }),
      );
    });
  });

  it("shows delete confirmation screen when Delete is clicked", async () => {
    render(
      <GearForm
        userId="user-1"
        onSuccess={onSuccess}
        initialData={{
          id: "gear-1",
          name: "My Tent",
          brand: "",
          weightGrams: 500,
          categoryId: "child-1",
          condition: "GOOD",
        }}
      />,
    );
    fireEvent.click(screen.getByText("Delete"));
    expect(await screen.findByText(/Delete "My Tent"\?/)).toBeInTheDocument();
    expect(screen.getByText("Yes, Delete")).toBeInTheDocument();
  });
});
