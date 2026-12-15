import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GuestPlanner } from "@/components/guest/GuestPlanner";
import {
  GUEST_STORAGE_KEY,
  parseGuestPlan,
  createGuestPlan,
} from "@/lib/guest-plan";

const add = async (name = "Group tent") => {
  await userEvent.type(await screen.findByLabelText("Item name"), name);
  await userEvent.type(
    screen.getByLabelText("Who brings it? (optional)"),
    "Sam",
  );
  await userEvent.click(screen.getByRole("button", { name: "Add item" }));
};
describe("signup-free planner", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it("adds, edits, packs, filters, and removes gear with explicit confirmation", async () => {
    render(<GuestPlanner />);
    await add();
    await waitFor(() =>
      expect(
        parseGuestPlan(localStorage.getItem(GUEST_STORAGE_KEY)!).trips[0]
          .entries[0].carrier,
      ).toBe("Sam"),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Edit Group tent" }),
    );
    await userEvent.clear(screen.getByLabelText("Item name"));
    await userEvent.type(screen.getByLabelText("Item name"), "Crew shelter");
    await userEvent.click(screen.getByRole("button", { name: "Save item" }));
    await userEvent.click(screen.getByLabelText("Packed Crew shelter"));
    await userEvent.click(screen.getByLabelText("Hide packed"));
    expect(
      screen.queryByLabelText("Packed Crew shelter"),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Hide packed"));
    await userEvent.click(
      screen.getByRole("button", { name: "Remove Crew shelter" }),
    );
    expect(screen.getByLabelText("Packed Crew shelter")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep item" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Remove Crew shelter" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Remove item" }));
    expect(
      screen.queryByLabelText("Packed Crew shelter"),
    ).not.toBeInTheDocument();
  });
  it("persists a real plan across unmount/remount", async () => {
    const view = render(<GuestPlanner />);
    await add();
    view.unmount();
    render(<GuestPlanner />);
    expect(
      await screen.findByLabelText("Packed Group tent"),
    ).toBeInTheDocument();
    expect(screen.getByText("Saved in this browser")).toBeInTheDocument();
  });
  it("keeps personal and shared gear in separate views", async () => {
    render(<GuestPlanner />);
    await add();
    await userEvent.click(screen.getByRole("button", { name: "My gear" }));
    expect(
      screen.queryByLabelText("Packed Group tent"),
    ).not.toBeInTheDocument();
    await add("Sleeping bag");
    expect(screen.getByLabelText("Packed Sleeping bag")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Shared gear" }));
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Packed Sleeping bag"),
    ).not.toBeInTheDocument();
  });
  it("creates a second trip and switches back to its saved gear", async () => {
    render(<GuestPlanner />);
    await add();
    await userEvent.click(screen.getByText("Trip details and saved plans"));
    await userEvent.click(screen.getByRole("button", { name: "New trip" }));
    expect(
      screen.queryByLabelText("Packed Group tent"),
    ).not.toBeInTheDocument();
    const plans = parseGuestPlan(localStorage.getItem(GUEST_STORAGE_KEY)!);
    await userEvent.selectOptions(
      screen.getByLabelText("Open saved plan"),
      plans.trips[0].id,
    );
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
  });
  it("retains corrupt original data until the user explicitly replaces it", async () => {
    localStorage.setItem(GUEST_STORAGE_KEY, "{broken");
    render(<GuestPlanner />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "original data has been kept",
    );
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBe("{broken");
    await userEvent.click(
      screen.getByRole("button", { name: "Start a new browser plan" }),
    );
    expect(() =>
      parseGuestPlan(localStorage.getItem(GUEST_STORAGE_KEY)!),
    ).not.toThrow();
  });
  it("continues in memory and explains failed browser persistence", async () => {
    const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    render(<GuestPlanner />);
    await add();
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Download a backup");
    write.mockRestore();
  });
  it("ignores malformed cross-tab updates and accepts a valid external plan", async () => {
    render(<GuestPlanner />);
    await add();
    fireEvent(
      window,
      new StorageEvent("storage", { key: GUEST_STORAGE_KEY, newValue: "bad" }),
    );
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
    const plan = createGuestPlan();
    plan.trips[0].name = "Another tab";
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: GUEST_STORAGE_KEY,
        newValue: JSON.stringify(plan),
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Another tab" }),
    ).toBeInTheDocument();
  });
  it("asks for an account only when online collaboration is requested", async () => {
    render(<GuestPlanner />);
    await add();
    expect(
      screen.queryByRole("link", { name: "Create account for collaboration" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Invite your crew" }),
    );
    expect(
      screen.getByRole("link", { name: "Create account for collaboration" }),
    ).toHaveAttribute("href", "/login?view=signup");
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
  });
  it("restores a backup only after explicit replacement and preserves a plan on invalid input", async () => {
    render(<GuestPlanner />);
    await add();
    await userEvent.click(screen.getByText("Backup and restore"));
    const file = new File(["invalid"], "bad.json", {
      type: "application/json",
    });
    Object.defineProperty(file, "text", { value: async () => "invalid" });
    fireEvent.change(screen.getByLabelText("Restore a GearPack backup"), {
      target: { files: [file] },
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Replace with backup" }),
    );
    expect(
      await screen.findByText(/Your current plan has been kept/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
    const backup = createGuestPlan();
    backup.trips[0].name = "Restored crew trip";
    const valid = new File([JSON.stringify(backup)], "good.json", {
      type: "application/json",
    });
    Object.defineProperty(valid, "text", {
      value: async () => JSON.stringify(backup),
    });
    fireEvent.change(screen.getByLabelText("Restore a GearPack backup"), {
      target: { files: [valid] },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Replace with backup" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Packed Group tent")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Replace with backup" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Restored crew trip" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Packed Group tent"),
    ).not.toBeInTheDocument();
  });
});
