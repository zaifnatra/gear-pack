import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoApp } from "../DemoApp";
import { saveDemoTrip } from "@/lib/demo-trip";
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

describe("interactive demo", () => {
  beforeEach(() => { saveDemoTrip(null); replace.mockClear(); });
  it("opens with activity, connects a gear claim to the packing plan, and resets only the demo", async () => {
    render(<DemoApp />);
    expect(
      screen.getByRole("heading", { name: "Crew activity" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "I’ll bring it" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "claimed the water filter.",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Alpine weekend" }),
    );
    expect(
      screen.getByRole("button", { name: "Release Water filter" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0.92")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Packed Water filter"));
    expect(screen.getByText("3 of 4 packed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    expect(
      screen.getByRole("button", { name: "I’ll bring it" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Plan a trip" }),
    ).toBeInTheDocument();
  });
  it("keeps a demo chat across views without fabricating a response", async () => {
    render(<DemoApp />);
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    await userEvent.click(nav.getByRole("button", { name: "Messages" }));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the crew" }),
      "I can bring the filter.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(nav.getByRole("button", { name: "Gear closet" }));
    expect(
      screen.getByRole("heading", { name: "Water filter" }),
    ).toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: "Messages" }));
    expect(screen.getByText("I can bring the filter.")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Message the crew" }),
    ).toHaveValue("");
  });
  it("keeps a reservation inside the demo and opens the selected seller chat", async () => {
    render(<DemoApp />);
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    await userEvent.click(nav.getByRole("button", { name: "Used gear" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Reserve item" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(screen.getByRole("heading", { name: "Alex" })).toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the seller" }),
      "Can I pick it up Saturday?",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("Can I pick it up Saturday?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open listing" }));
    expect(
      screen.getByRole("button", { name: "Cancel reservation" }),
    ).toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: "Basecamp" }));
    await userEvent.click(nav.getByRole("button", { name: "Used gear" }));
    expect(
      screen.getByRole("button", { name: "Cancel reservation" }),
    ).toBeInTheDocument();
  });
  it("builds a trip by choosing friends before selecting from their closets", async () => {
    render(<DemoApp />);
    await userEvent.click(
      screen.getByRole("button", { name: "Open Alex's closet" }),
    );
    expect(
      screen.getByRole("heading", { name: "Two-person tent" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Camp stove" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Plan a trip with Alex" }),
    );
    expect(screen.getByLabelText("Invite Alex")).toBeChecked();
    expect(
      screen.queryByLabelText("Take Water filter"),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Invite Sam"));
    await userEvent.click(
      screen.getByRole("button", { name: "Browse their gear" }),
    );
    await userEvent.click(screen.getByLabelText("Take Two-person tent"));
    await userEvent.click(screen.getByLabelText("Take Water filter"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create trip with 2 items" }),
    );
    expect(
      screen.getByRole("heading", { name: "Weekend with the crew" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 of 2 packed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/login?view=signup&next=%2Fdashboard%2Ftrips%2Fimport&demo=trip");
    expect(replace).toHaveBeenCalledWith("/try?view=trips&trip=custom", { scroll: false });
    await userEvent.click(
      screen.getByRole("button", { name: "Carry Water filter" }),
    );
    expect(
      screen.getByRole("button", { name: "Release Water filter" }),
    ).toBeInTheDocument();
  });
  it("retains a created trip after leaving for signup and returning, with ownership and packed state", async () => {
    saveDemoTrip({ friends: ["Alex"], items: [{ id: "tent", carrier: "You", packed: true }] });
    const first = render(<DemoApp initialView="Trips" resumeTrip />);
    expect(screen.getByRole("heading", { name: "Weekend with the crew" })).toBeInTheDocument();
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    expect(screen.getByText(/Alex’s closet/)).toBeInTheDocument();
    first.unmount();
    render(<DemoApp initialView="Trips" resumeTrip />);
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    expect(screen.getByText("1.80")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    expect(screen.getByRole("heading", { name: "Crew activity" })).toBeInTheDocument();
  });
  it("keeps a newly created trip and its own messages when opening crew chat and returning", async () => {
    render(<DemoApp />);
    await userEvent.click(screen.getByRole("button", { name: "Open Alex's closet" }));
    await userEvent.click(screen.getByRole("button", { name: "Plan a trip with Alex" }));
    await userEvent.click(screen.getByRole("button", { name: "Browse their gear" }));
    await userEvent.click(screen.getByLabelText("Take Two-person tent"));
    await userEvent.click(screen.getByRole("button", { name: "Create trip with 1 item" }));
    expect(screen.getByRole("status")).toHaveTextContent("You planned a trip using the crew’s gear.");
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(screen.getByRole("heading", { name: "Weekend with the crew" })).toBeInTheDocument();
    expect(screen.queryByText(/I’ve got the stove/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Message the crew" }), "I’ll carry the tent.");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("status")).toHaveTextContent("You sent a message to the crew.");
    await userEvent.click(screen.getByRole("button", { name: "Open trip" }));
    expect(screen.getByRole("heading", { name: "Weekend with the crew", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Packed Two-person tent")).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "All trips" }));
    await userEvent.click(screen.getByRole("button", { name: /Alpine weekend/ }));
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(screen.getByRole("heading", { name: "Alpine weekend" })).toBeInTheDocument();
    expect(screen.getByText(/I’ve got the stove/)).toBeInTheDocument();
    expect(screen.queryByText("I’ll carry the tent.")).not.toBeInTheDocument();
    const nav = within(screen.getByRole("navigation", { name: "Demo navigation" }));
    await userEvent.click(nav.getByRole("button", { name: "Trips" }));
    await userEvent.click(screen.getByRole("button", { name: /Weekend with the crew/ }));
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(screen.getByText("I’ll carry the tent.")).toBeInTheDocument();
  });
  it("keeps branding and all primary demo sections in the guest app", async () => {
    render(<DemoApp />);
    const nav = within(screen.getByRole("navigation", { name: "Demo navigation" }));
    for (const [name, heading] of [["Friends", "Friends’ closets"], ["Trips", "Trips"], ["Gear closet", "Gear closet"], ["Messages", "Messages"], ["Used gear", "Used gear"], ["Basecamp", "See you outside."]]) {
      await userEvent.click(nav.getByRole("button", { name }));
      expect(screen.getByRole("heading", { name: heading, level: 1 })).toBeInTheDocument();
    }
    expect(screen.queryByRole("link", { name: "GearPack" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Make your own packing plan" })).not.toBeInTheDocument();
  });
});
