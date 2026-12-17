import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { DashboardView } from "../DashboardView";
import type { BasecampData } from "@/lib/services/basecamp";
afterEach(cleanup);
const data: BasecampData = {
  gearCount: 10,
  friends: [],
  actions: [],
  hasMoreActions: false,
  upcomingTrips: [
    {
      id: "trip-1",
      name: "Weekend",
      location: "Algonquin",
      imageUrl: null,
      startDate: new Date("2027-01-01"),
      _count: { gearList: 4, participants: 3 },
    },
  ],
};

it("offers a useful next-trip packing action without claiming readiness", () => {
  render(<DashboardView name="Alex" {...data} />);
  expect(
    screen.getByRole("link", { name: "Open packing plan" }),
  ).toHaveAttribute("href", "/dashboard/trips/trip-1#trip-packing-list");
  expect(screen.getByRole("link", { name: "Open Weekend" })).toHaveAttribute(
    "href",
    "/dashboard/trips/trip-1",
  );
  expect(screen.getByText("3 joined · 4 gear entries")).toBeInTheDocument();
  expect(
    screen.queryByText(/all done|ready to go|100%/i),
  ).not.toBeInTheDocument();
});
it("starts empty accounts with their crew and a clear trip creation path", () => {
  render(
    <DashboardView name="Alex" {...data} gearCount={0} upcomingTrips={[]} />,
  );
  expect(screen.getByRole("link", { name: "Create a trip" })).toHaveAttribute(
    "href",
    "/dashboard/trips?create=true",
  );
  expect(screen.getByRole("link", { name: "Browse friends" })).toHaveAttribute(
    "href",
    "/dashboard/social",
  );
  expect(screen.queryByText("Recent activity")).not.toBeInTheDocument();
});
it("links the personal action inbox to exact items instead of generic trip lists", () => {
  const action = {
    id: "gear:tent-row",
    kind: "return_confirmation" as const,
    title: "Confirm Tent is back",
    detail: "Weekend",
    tripId: "trip-1",
    tripName: "Weekend",
    href: "/dashboard/trips/trip-1?gear=tent-row#trip-gear-tent-row",
  };
  render(<DashboardView name="Alex" {...data} actions={[action]} />);
  const inbox = screen.getByRole("region", { name: "Your next move" });
  expect(
    within(inbox).getByRole("link", { name: /Confirm Tent is back/ }),
  ).toHaveAttribute("href", action.href);
  expect(
    screen.queryByText("Continue your packing plan"),
  ).not.toBeInTheDocument();
});
it("keeps friends' closet cards ahead of the action inbox and shows actual inventory counts", () => {
  render(
    <DashboardView
      name="Alex"
      {...data}
      friends={[
        {
          id: "sam",
          username: "sam",
          fullName: "Sam",
          avatarUrl: null,
          _count: { gearCloset: 2 },
          gearCloset: [{ id: "stove", name: "Stove", imageUrl: null }],
        },
      ]}
    />,
  );
  const closets = screen.getByRole("region", { name: "Your friends’ closets" });
  const inbox = screen.getByRole("region", { name: "Your next move" });
  expect(
    closets.compareDocumentPosition(inbox) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    within(closets).getByRole("link", { name: "Sam 2 items" }),
  ).toHaveAttribute("href", "/dashboard/social/sam/closet");
});
it("discloses bounded results instead of claiming the task list is complete", () => {
  render(<DashboardView name="Alex" {...data} hasMoreActions />);
  expect(
    screen.getByText(/More trip tasks may be available/),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open all trips" })).toHaveAttribute(
    "href",
    "/dashboard/trips",
  );
});
