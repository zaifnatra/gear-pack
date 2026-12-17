import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoApp } from "../DemoApp";
import { DemoClosets } from "../DemoClosets";
import { clearSampleGear } from "@/lib/demo-sample-state";
import { clearDemoSession } from "@/lib/demo-session";
import { saveDemoTrip } from "@/lib/demo-trip";
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

describe("interactive demo", () => {
  beforeEach(() => {
    clearDemoSession();
    saveDemoTrip(null);
    clearSampleGear();
    replace.mockClear();
  });
  it("keeps keyboard focus through closet entry, return, and trip planning", async () => {
    render(<DemoApp initialView="Friends" />);
    screen.getByRole("button", { name: "Open Alex's closet" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "All friends" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Open Alex's closet" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "All friends" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Plan a trip with Alex" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Who’s coming?" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "Invite Alex" })).toBeChecked();
  });
  it("keeps the opening card focused when a featured closet mounts already selected", async () => {
    const view = render(<button>Featured closet</button>);
    screen.getByRole("button", { name: "Featured closet" }).focus();
    view.rerender(<><button>Featured closet</button><DemoClosets initialFriend="Alex" onPlan={vi.fn()} /></>);
    expect(screen.getByRole("button", { name: "Featured closet" })).toHaveFocus();
    screen.getByRole("button", { name: "All friends" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Open Alex's closet" })).toHaveFocus();
  });
  it("keeps keyboard focus in the trip builder while changing steps and preserves gear choices", async () => {
    render(<DemoApp />);
    await userEvent.click(screen.getByRole("button", { name: "Open Alex's closet" }));
    await userEvent.click(screen.getByRole("button", { name: "Plan a trip with Alex" }));
    expect(screen.getByRole("heading", { name: "Who’s coming?" })).toHaveFocus();
    screen.getByRole("button", { name: "Browse their gear" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Choose from their closets" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("checkbox", { name: "Take Two-person tent" })).toHaveFocus();
    await userEvent.keyboard(" ");
    await userEvent.click(screen.getByRole("button", { name: "Change friends" }));
    expect(screen.getByRole("heading", { name: "Who’s coming?" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "Invite Alex" })).toBeChecked();
    screen.getByRole("button", { name: "Browse their gear" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Choose from their closets" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "Take Two-person tent" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Create trip with 1 item" })).toBeEnabled();
  });
  it("retains day-hike packing across reloads and resets only sample plans", async () => {
    const first = render(<DemoApp initialView="Trips" initialTrip="bruce" />);
    await userEvent.click(screen.getByLabelText("Packed Headlamp"));
    first.unmount();
    render(<DemoApp initialView="Trips" initialTrip="bruce" />);
    expect(screen.getByLabelText("Packed Headlamp")).toBeChecked();
    expect(screen.getByText(/Your closet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    await userEvent.click(
      screen.getByRole("button", { name: /A day on the Bruce Trail/ }),
    );
    expect(screen.getByLabelText("Packed Headlamp")).not.toBeChecked();
  });
  it("gives a saved crew plan priority on Basecamp without losing its packed state", async () => {
    saveDemoTrip({
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "You", packed: true }],
    });
    render(<DemoApp />);
    expect(
      screen.getByRole("progressbar", { name: "Listed gear packed" }),
    ).toHaveAttribute("aria-valuenow", "1");
    await userEvent.click(
      screen.getByRole("button", { name: "Continue your demo trip" }),
    );
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    expect(replace).toHaveBeenLastCalledWith("/try?view=trips&trip=custom", {
      scroll: false,
    });
    await userEvent.click(
      within(
        screen.getByRole("navigation", { name: "Demo navigation" }),
      ).getByRole("button", { name: "Friends" }),
    );
    expect(replace).toHaveBeenLastCalledWith("/try?view=friends", {
      scroll: false,
    });
  });
  it("provides a working day-hike kit isolated from the overnight plan", async () => {
    render(<DemoApp initialView="Trips" initialTrip="bruce" />);
    expect(screen.getByText("0 of 2 packed")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Packed Headlamp"));
    expect(screen.getByText("1 of 2 packed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Alpine weekend/ }),
    );
    expect(screen.getByText("2 of 4 packed")).toBeInTheDocument();
    expect(screen.queryByLabelText("Packed Headlamp")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /A day on the Bruce Trail/ }),
    );
    expect(screen.getByLabelText("Packed Headlamp")).toBeChecked();
    expect(replace).toHaveBeenLastCalledWith("/try?view=trips&trip=bruce", {
      scroll: false,
    });
  });
  it("keeps five mobile destinations and a reachable marketplace outside the primary bar", async () => {
    render(<DemoApp />);
    const mobile = within(
      screen.getByRole("navigation", { name: "Mobile demo navigation" }),
    );
    expect(mobile.getAllByRole("button")).toHaveLength(5);
    expect(
      mobile.queryByRole("button", { name: "Used gear" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole("banner")).getByRole("button", {
        name: "Used gear",
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Used gear", level: 1 }),
    ).toBeInTheDocument();
  });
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
    expect(
      screen.getByRole("link", { name: "Create account" }),
    ).toHaveAttribute(
      "href",
      "/login?view=signup&next=%2Fdashboard%2Ftrips%2Fimport&demo=trip",
    );
    expect(replace).toHaveBeenCalledWith("/try?view=trips&trip=custom", {
      scroll: false,
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Carry Water filter" }),
    );
    expect(
      screen.getByRole("button", { name: "Release Water filter" }),
    ).toBeInTheDocument();
  });
  it("retains a created trip after leaving for signup and returning, with ownership and packed state", async () => {
    saveDemoTrip({
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "You", packed: true }],
    });
    const first = render(<DemoApp initialView="Trips" resumeTrip />);
    expect(
      screen.getByRole("heading", { name: "Weekend with the crew" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    expect(screen.getByText(/Alex’s closet/)).toBeInTheDocument();
    first.unmount();
    render(<DemoApp initialView="Trips" resumeTrip />);
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    expect(screen.getByText("1.80")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    expect(
      screen.getByRole("heading", { name: "Crew activity" }),
    ).toBeInTheDocument();
  });
  it("keeps a newly created trip and its own messages when opening crew chat and returning", async () => {
    render(<DemoApp />);
    await userEvent.click(
      screen.getByRole("button", { name: "Open Alex's closet" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Plan a trip with Alex" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Browse their gear" }),
    );
    await userEvent.click(screen.getByLabelText("Take Two-person tent"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create trip with 1 item" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "You planned a trip using the crew’s gear.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(
      screen.getByRole("heading", { name: "Weekend with the crew" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/I’ve got the stove/)).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the crew" }),
      "I’ll carry the tent.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "You sent a message to the crew.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Open trip" }));
    expect(
      screen.getByRole("heading", { name: "Weekend with the crew", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Packed Two-person tent")).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "All trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Alpine weekend/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(
      screen.getByRole("heading", { name: "Alpine weekend" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/I’ve got the stove/)).toBeInTheDocument();
    expect(screen.queryByText("I’ll carry the tent.")).not.toBeInTheDocument();
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    await userEvent.click(nav.getByRole("button", { name: "Trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Weekend with the crew/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(screen.getByText("I’ll carry the tent.")).toBeInTheDocument();
  });
  it("retains gear choices when adding a friend and removes only the departing friend's gear", async () => {
    render(<DemoApp />);
    await userEvent.click(screen.getByRole("button", { name: "Plan a trip" }));
    await userEvent.click(screen.getByLabelText("Invite Alex"));
    await userEvent.click(
      screen.getByRole("button", { name: "Browse their gear" }),
    );
    await userEvent.click(screen.getByLabelText("Take Two-person tent"));
    await userEvent.click(
      screen.getByRole("button", { name: "Change friends" }),
    );
    await userEvent.click(screen.getByLabelText("Invite Sam"));
    await userEvent.click(
      screen.getByRole("button", { name: "Browse their gear" }),
    );
    expect(screen.getByLabelText("Take Two-person tent")).toBeChecked();
    await userEvent.click(screen.getByLabelText("Take Water filter"));
    await userEvent.click(
      screen.getByRole("button", { name: "Change friends" }),
    );
    await userEvent.click(screen.getByLabelText("Invite Alex"));
    await userEvent.click(
      screen.getByRole("button", { name: "Browse their gear" }),
    );
    expect(
      screen.queryByLabelText("Take Two-person tent"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Take Water filter")).toBeChecked();
  });
  it("requires a carrier before packing and clears packing on reassignment", async () => {
    render(<DemoApp initialView="Trips" />);
    await userEvent.click(
      screen.getByRole("button", { name: /Alpine weekend/ }),
    );
    expect(screen.getByLabelText("Packed Water filter")).toBeDisabled();
    expect(screen.getByLabelText("Packed Two-person tent")).toBeChecked();
    await userEvent.click(
      screen.getByRole("button", { name: "Carry Two-person tent" }),
    );
    expect(screen.getByLabelText("Packed Two-person tent")).not.toBeChecked();
    expect(screen.getByText("1 of 4 packed")).toBeInTheDocument();
  });
  it("keeps unsent drafts isolated between crew trips and seller chats", async () => {
    render(<DemoApp initialView="Messages" />);
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the crew" }),
      "Alpine draft",
    );
    await userEvent.click(nav.getByRole("button", { name: "Trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /A day on the Bruce Trail/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(
      screen.getByRole("textbox", { name: "Message the crew" }),
    ).toHaveValue("");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the crew" }),
      "Bruce draft",
    );
    await userEvent.click(nav.getByRole("button", { name: "Used gear" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(
      screen.getByRole("textbox", { name: "Message the seller" }),
    ).toHaveValue("");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the seller" }),
      "Tent draft",
    );
    await userEvent.click(nav.getByRole("button", { name: "Messages" }));
    expect(
      screen.getByRole("textbox", { name: "Message the crew" }),
    ).toHaveValue("Bruce draft");
    await userEvent.click(nav.getByRole("button", { name: "Trips" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Alpine weekend/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Crew chat" }));
    expect(
      screen.getByRole("textbox", { name: "Message the crew" }),
    ).toHaveValue("Alpine draft");
    await userEvent.click(nav.getByRole("button", { name: "Used gear" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(
      screen.getByRole("textbox", { name: "Message the seller" }),
    ).toHaveValue("Tent draft");
  });
  it("retains each seller history when opening another listing", async () => {
    render(<DemoApp initialView="Used gear" />);
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the seller" }),
      "Tent message",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.click(screen.getByRole("button", { name: "Open listing" }));
    await userEvent.click(screen.getByRole("button", { name: "All listings" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Weekend backpack" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(screen.queryByText("Tent message")).not.toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: "Basecamp" }));
    expect(
      screen.getByRole("button", { name: "Open Alpine weekend" }),
    ).toHaveTextContent("Open trip");
    await userEvent.click(nav.getByRole("button", { name: "Used gear" }));
    await userEvent.click(screen.getByRole("button", { name: "All listings" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(screen.getByText("Tent message")).toBeInTheDocument();
  });
  it("keeps branding and all primary demo sections in the guest app", async () => {
    render(<DemoApp />);
    const nav = within(
      screen.getByRole("navigation", { name: "Demo navigation" }),
    );
    for (const [name, heading] of [
      ["Friends", "Friends’ closets"],
      ["Trips", "Trips"],
      ["Gear closet", "Gear closet"],
      ["Messages", "Messages"],
      ["Used gear", "Used gear"],
      ["Basecamp", "See you outside."],
    ]) {
      await userEvent.click(nav.getByRole("button", { name }));
      expect(
        screen.getByRole("heading", { name: heading, level: 1 }),
      ).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("link", { name: "GearPack" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Make your own packing plan" }),
    ).not.toBeInTheDocument();
  });
  it("follows changed route props without losing stored packing", () => {
    const view = render(<DemoApp />);
    view.rerender(<DemoApp initialView="Trips" initialTrip="bruce" />);
    expect(
      screen.getByRole("heading", { name: "A day on the Bruce Trail" }),
    ).toBeInTheDocument();
    view.rerender(<DemoApp initialView="Friends" />);
    expect(
      screen.getByRole("heading", { name: "Friends’ closets" }),
    ).toBeInTheDocument();
  });
  it("opens the saved trip's crew chat from its featured Basecamp card", async () => {
    saveDemoTrip({
      sessionId: "11111111-1111-4111-8111-111111111111",
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "You", packed: false }],
    });
    render(<DemoApp />);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Open crew chat" })[0],
    );
    expect(
      screen.getByRole("heading", { name: "Weekend with the crew" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Algonquin overnight" }),
    ).not.toBeInTheDocument();
  });

  it("retains sent crew messages and drafts across reloads and isolates custom trips", async () => {
    const firstTrip = {
      sessionId: "11111111-1111-4111-8111-111111111111",
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "You", packed: false }],
    };
    saveDemoTrip(firstTrip);
    const first = render(<DemoApp initialView="Trips" resumeTrip />);
    await userEvent.click(
      within(
        screen.getByRole("navigation", { name: "Demo navigation" }),
      ).getByRole("button", { name: "Messages" }),
    );
    await userEvent.type(
      screen.getByLabelText("Message the crew"),
      "Bring spare stakes",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.type(
      screen.getByLabelText("Message the crew"),
      "Unsaved compose text",
    );
    first.unmount();
    const second = render(<DemoApp initialView="Trips" resumeTrip />);
    await userEvent.click(
      within(
        screen.getByRole("navigation", { name: "Demo navigation" }),
      ).getByRole("button", { name: "Messages" }),
    );
    expect(screen.getByText("Bring spare stakes")).toBeInTheDocument();
    expect(screen.getByLabelText("Message the crew")).toHaveValue(
      "Unsaved compose text",
    );
    second.unmount();
    saveDemoTrip({
      ...firstTrip,
      sessionId: "22222222-2222-4222-8222-222222222222",
    });
    render(<DemoApp initialView="Trips" resumeTrip />);
    await userEvent.click(
      within(
        screen.getByRole("navigation", { name: "Demo navigation" }),
      ).getByRole("button", { name: "Messages" }),
    );
    expect(screen.queryByText("Bring spare stakes")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message the crew")).toHaveValue("");
  });

  it("retains seller messages and reservations across reload without sharing seller drafts", async () => {
    const first = render(<DemoApp initialView="Used gear" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Reserve item" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    await userEvent.type(
      screen.getByLabelText("Message the seller"),
      "Is Saturday pickup okay?",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.type(
      screen.getByLabelText("Message the seller"),
      "Tent draft",
    );
    first.unmount();
    render(<DemoApp initialView="Messages" />);
    expect(screen.getByText("Is Saturday pickup okay?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open listing" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Two-person tent" }),
    );
    expect(
      screen.getByRole("button", { name: "Cancel reservation" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(screen.getByText("Is Saturday pickup okay?")).toBeInTheDocument();
    expect(screen.getByLabelText("Message the seller")).toHaveValue(
      "Tent draft",
    );
    await userEvent.click(screen.getByRole("button", { name: "Open listing" }));
    await userEvent.click(screen.getByRole("button", { name: "All listings" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Open Pocket stove" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Contact seller" }),
    );
    expect(screen.getByLabelText("Message the seller")).toHaveValue("");
    expect(
      screen.queryByText("Is Saturday pickup okay?"),
    ).not.toBeInTheDocument();
  });

  it("keeps the interactive trip builder open when its navigation props arrive", async () => {
    const view = render(<DemoApp />);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Plan a trip" })[0],
    );
    expect(screen.getByText("Who’s coming?")).toBeInTheDocument();
    view.rerender(<DemoApp initialView="Trips" />);
    expect(screen.getByText("Who’s coming?")).toBeInTheDocument();
  });
});
