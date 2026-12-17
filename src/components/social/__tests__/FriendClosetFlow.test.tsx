import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FRIEND_CLOSET_IMAGE_SIZES } from "@/lib/card-image-sizes";
import { FriendList } from "../FriendList";
import { FriendClosetView } from "../FriendClosetView";
import { SocialDashboardView } from "../SocialDashboardView";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  send: vi.fn(),
  trips: vi.fn(),
  add: vi.fn(),
}));
vi.mock("@/app/actions/social", () => ({
  searchUsers: mocks.search,
  sendFriendRequest: mocks.send,
  respondToFriendRequest: vi.fn(),
  cancelFriendRequest: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/app/actions/sharedTripChoices", () => ({
  getSharedOngoingTripChoices: mocks.trips,
}));
vi.mock("@/app/actions/tripGear", () => ({ addMultipleGearToTrip: mocks.add }));
const alex = {
  id: "alex",
  username: "alexhikes",
  fullName: "Alex Hiker",
  avatarUrl: null,
};
const sam = {
  id: "sam",
  username: "sam",
  fullName: "Sam Walker",
  avatarUrl: null,
};
const items = [
  {
    id: "tent",
    name: "Trail tent",
    brand: "MSR",
    imageUrl: null,
    weightGrams: 1200,
    condition: "GOOD",
    category: { id: "shelter", name: "Shelter" },
  },
  {
    id: "jacket",
    name: "Rain jacket",
    brand: null,
    imageUrl: null,
    weightGrams: 300,
    condition: "GOOD",
    category: { id: "clothing", name: "Clothing" },
  },
];

describe("friends closet flow", () => {
  it("opens requests directly when following an invitation notification", () => {
    render(
      <SocialDashboardView
        userId="me"
        friends={[]}
        requests={[]}
        sentRequests={[]}
        initialView="requests"
      />,
    );
    expect(screen.getByRole("button", { name: "Requests" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("heading", { name: "Received" }),
    ).toBeInTheDocument();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.search.mockResolvedValue({ success: true, data: [alex] });
    mocks.send.mockResolvedValue({ success: true });
  });
  it("filters existing friends and opens the selected friend's authorized closet route", async () => {
    render(<FriendList friends={[alex, sam]} />);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search friends" }),
      "alex",
    );
    expect(
      screen.getByRole("link", { name: "Open Alex Hiker’s closet" }),
    ).toHaveAttribute("href", "/dashboard/social/alex/closet");
    expect(screen.queryByText("Sam Walker")).not.toBeInTheDocument();
  });
  it("takes an empty friends list directly to working people search", async () => {
    render(
      <SocialDashboardView
        userId="me"
        friends={[]}
        requests={[]}
        sentRequests={[]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Find a friend" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Search people" }),
      "alex",
    );
    expect(await screen.findByText("Alex Hiker")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add Friend" }));
    expect(mocks.send).toHaveBeenCalledWith("me", "alex");
  });
  it("lets you inspect and filter a friend's gear without offering ownership changes", async () => {
    render(<FriendClosetView profile={alex} items={items} />);
    expect(
      screen.getByRole("link", { name: "Plan a trip together" }),
    ).toHaveAttribute("href", "/dashboard/trips?create=true&friend=alex");
    expect(
      screen.queryByRole("button", { name: /Edit / }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sell this item" }),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search closet" }),
      "tent",
    );
    expect(screen.getByText("Trail tent")).toBeInTheDocument();
    expect(screen.queryByText("Rain jacket")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clothing 0" }));
    expect(screen.getByText("No matching gear.")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Clear filters" }),
    );
    expect(screen.getByText("Rain jacket")).toBeInTheDocument();
    expect(screen.getByText("Trail tent")).toBeInTheDocument();
  });
  it("preserves selected gear across filters and distinguishes unknown weights", async () => {
    render(
      <FriendClosetView
        viewerId="me"
        profile={alex}
        items={[items[0], { ...items[1], weightGrams: null }]}
      />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Rain jacket" }),
    );
    const selection = screen.getByRole("region", { name: "Selected gear" });
    expect(within(selection).getByText("2 items selected")).toBeInTheDocument();
    expect(
      within(selection).getByText("1.20 kg known weight · 1 weight missing"),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search closet" }),
      "tent",
    );
    expect(within(selection).getByText("2 items selected")).toBeInTheDocument();
    await userEvent.click(within(selection).getByText("Review selected gear"));
    await userEvent.click(
      within(selection).getByRole("button", {
        name: "Remove Rain jacket from selection",
      }),
    );
    expect(within(selection).getByText("1 item selected")).toBeInTheDocument();
    expect(within(selection).getByText("1.20 kg total")).toBeInTheDocument();
  });
  it("clears filters and selections when opening another owner's closet", async () => {
    const view = render(
      <FriendClosetView viewerId="me" profile={alex} items={items} />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search closet" }),
      "tent",
    );
    view.rerender(
      <FriendClosetView viewerId="me" profile={sam} items={items} />,
    );
    expect(
      screen.getByRole("searchbox", { name: "Search closet" }),
    ).toHaveValue("");
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    ).not.toBeChecked();
  });
  it("does not submit selected gear without an explicit trip choice", async () => {
    mocks.trips.mockResolvedValue({ success: true, data: [] });
    render(<FriendClosetView viewerId="me" profile={alex} items={items} />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to a trip" }),
    );
    expect(await screen.findByText("No shared trips yet")).toBeInTheDocument();
    expect(mocks.add).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Plan with Alex Hiker" }),
    ).toHaveAttribute("href", "/dashboard/trips?create=true&friend=alex");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    ).toBeChecked();
  });
  it("keeps retired gear visible but drops it from the selection after refresh", async () => {
    const view = render(
      <FriendClosetView viewerId="me" profile={alex} items={items} />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    view.rerender(
      <FriendClosetView
        viewerId="me"
        profile={alex}
        items={[{ ...items[0], condition: "RETIRED" }, items[1]]}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Trail tent" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    ).not.toBeChecked();
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Rain jacket" }),
    );
    expect(screen.getByText("1 item selected")).toBeInTheDocument();
  });
  it("unlocks browsing when refresh removes the last item from an open trip picker", async () => {
    mocks.trips.mockResolvedValue({ success: true, data: [] });
    const view = render(
      <FriendClosetView viewerId="me" profile={alex} items={items} />,
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to a trip" }),
    );
    expect(await screen.findByText("No shared trips yet")).toBeInTheDocument();
    view.rerender(
      <FriendClosetView
        viewerId="me"
        profile={alex}
        items={[{ ...items[0], condition: "RETIRED" }, items[1]]}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Rain jacket" }),
    ).toBeEnabled();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Rain jacket" }),
    );
    expect(screen.getByText("1 item selected")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it.each(["ACTIVE", "RESERVED", "SOLD"] as const)(
    "keeps %s marketplace gear visible without offering it for trips",
    (status) => {
      render(
        <FriendClosetView
          viewerId="me"
          profile={alex}
          items={[
            { ...items[0], marketplaceStatus: status },
            { ...items[1], marketplaceStatus: "WITHDRAWN" },
          ]}
        />,
      );
      expect(
        screen.getByRole("heading", { name: "Trail tent" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("checkbox", { name: "Select Trail tent" }),
      ).toBeDisabled();
      expect(screen.getByText(/unavailable for trips/)).toBeInTheDocument();
      expect(
        screen.getByRole("checkbox", { name: "Select Rain jacket" }),
      ).toBeEnabled();
    },
  );
  it("lets keyboard users select gear without triggering a trip action", async () => {
    render(<FriendClosetView viewerId="me" profile={alex} items={items} />);
    const checkbox = screen.getByRole("checkbox", {
      name: "Select Trail tent",
    });
    checkbox.focus();
    await userEvent.keyboard(" ");
    expect(checkbox).toBeChecked();
    expect(checkbox).toHaveFocus();
    expect(
      screen.getByRole("region", { name: "Selected gear" }),
    ).toBeInTheDocument();
    expect(mocks.add).not.toHaveBeenCalled();
    expect(
      screen.getByRole("img", { name: "Shelter example image" }),
    ).toHaveAttribute("sizes", FRIEND_CLOSET_IMAGE_SIZES);
    await userEvent.keyboard(" ");
    expect(checkbox).not.toBeChecked();
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
  });
  it("replaces failed photos with an honest category image without cropping it", () => {
    render(
      <FriendClosetView
        viewerId="me"
        profile={alex}
        items={[{ ...items[0], imageUrl: "https://example.com/tent.jpg" }]}
      />,
    );
    fireEvent.error(screen.getByRole("img", { name: "Trail tent" }));
    expect(
      screen.getByRole("img", { name: "Shelter example image" }),
    ).toHaveClass("object-contain");
    expect(screen.getByText("Category image")).toBeInTheDocument();
    fireEvent.error(screen.getByRole("img", { name: "Shelter example image" }));
    expect(
      screen.queryByRole("img", { name: "Shelter example image" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Category image")).not.toBeInTheDocument();
    expect(screen.getByText("Photo unavailable")).toBeInTheDocument();
  });
  it("hands off selected gear through the real trip action and clears it only after success", async () => {
    mocks.trips.mockResolvedValue({
      success: true,
      data: [
        {
          id: "trip",
          name: "Crew weekend",
          location: "Algonquin",
          startDate: "2099-01-01",
          endDate: null,
          participants: [
            { user: { id: "me" }, status: "ACCEPTED" },
            { user: { id: "alex" }, status: "ACCEPTED" },
          ],
        },
      ],
    });
    mocks.add
      .mockResolvedValueOnce({
        success: false,
        error: "Gear is no longer available.",
      })
      .mockResolvedValueOnce({ success: true, count: 1 });
    render(<FriendClosetView viewerId="me" profile={alex} items={items} />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to a trip" }),
    );
    await userEvent.click(
      await screen.findByRole("radio", { name: /Crew weekend/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Gear is no longer available.",
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent", hidden: true }),
    ).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Add 1 item" }));
    expect(mocks.add).toHaveBeenLastCalledWith("trip", ["tent"], "me", true);
    expect(
      await screen.findByRole("link", { name: "Open trip" }),
    ).toHaveAttribute("href", "/dashboard/trips/trip");
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Trail tent" }),
    ).not.toBeChecked();
  });
});
