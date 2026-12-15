import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FriendList } from "../FriendList";
import { FriendClosetView } from "../FriendClosetView";
import { SocialDashboardView } from "../SocialDashboardView";

const mocks = vi.hoisted(() => ({ search: vi.fn(), send: vi.fn() }));
vi.mock("@/app/actions/social", () => ({ searchUsers: mocks.search, sendFriendRequest: mocks.send, respondToFriendRequest: vi.fn(), cancelFriendRequest: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const alex = { id: "alex", username: "alexhikes", fullName: "Alex Hiker", avatarUrl: null };
const sam = { id: "sam", username: "sam", fullName: "Sam Walker", avatarUrl: null };
const items = [
  { id: "tent", name: "Trail tent", brand: "MSR", imageUrl: null, weightGrams: 1200, condition: "GOOD", category: { id: "shelter", name: "Shelter" } },
  { id: "jacket", name: "Rain jacket", brand: null, imageUrl: null, weightGrams: 300, condition: "GOOD", category: { id: "clothing", name: "Clothing" } },
];

describe("friends closet flow", () => {
  it("opens requests directly when following an invitation notification", () => {
    render(<SocialDashboardView userId="me" friends={[]} requests={[]} sentRequests={[]} initialView="requests" />);
    expect(screen.getByRole("button", { name: "Requests" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: "Received" })).toBeInTheDocument();
  });
  beforeEach(() => { vi.clearAllMocks(); mocks.search.mockResolvedValue({ success: true, data: [alex] }); mocks.send.mockResolvedValue({ success: true }); });
  it("filters existing friends and opens the selected friend's authorized closet route", async () => {
    render(<FriendList friends={[alex, sam]} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Search friends" }), "alex");
    expect(screen.getByRole("link", { name: "Open Alex Hiker’s closet" })).toHaveAttribute("href", "/dashboard/social/alex/closet");
    expect(screen.queryByText("Sam Walker")).not.toBeInTheDocument();
  });
  it("takes an empty friends list directly to working people search", async () => {
    render(<SocialDashboardView userId="me" friends={[]} requests={[]} sentRequests={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "Find a friend" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Search people" }), "alex");
    expect(await screen.findByText("Alex Hiker")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add Friend" }));
    expect(mocks.send).toHaveBeenCalledWith("me", "alex");
  });
  it("lets you inspect and filter a friend's gear without offering ownership changes", async () => {
    render(<FriendClosetView profile={alex} items={items} />);
    expect(screen.getByRole("link", { name: "Choose a trip" })).toHaveAttribute("href", "/dashboard/trips?create=true&friend=alex");
    expect(screen.queryByRole("button", { name: /Edit / })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sell this item" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Search closet" }), "tent");
    expect(screen.getByText("Trail tent")).toBeInTheDocument();
    expect(screen.queryByText("Rain jacket")).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Filter closet by category" }), "clothing");
    expect(screen.getByText("No matching gear.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Rain jacket")).toBeInTheDocument();
    expect(screen.getByText("Trail tent")).toBeInTheDocument();
  });
});
