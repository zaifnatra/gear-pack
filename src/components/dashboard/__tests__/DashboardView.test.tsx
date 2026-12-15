import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DashboardView } from "../DashboardView";
afterEach(cleanup);
it("takes a returning organizer directly to their next packing plan", () => {
  render(
    <DashboardView
      name="Alex"
      gearCount={10}
      inviteCount={0}
      upcomingTrips={[
        {
          id: "trip-1",
          name: "Weekend",
          location: "Algonquin",
          startDate: new Date("2027-01-01"),
          _count: { gearList: 4, participants: 3 },
        },
      ]}
    />,
  );
  expect(
    screen.getByRole("link", { name: "Open packing plan" }),
  ).toHaveAttribute("href", "/dashboard/trips/trip-1");
  expect(screen.getByText("3 joined · 4 gear entries")).toBeInTheDocument();
});
it("starts an empty account at trip creation rather than an inventory setup task", () => {
  render(
    <DashboardView
      name="Alex"
      gearCount={0}
      inviteCount={2}
      upcomingTrips={[]}
    />,
  );
  expect(screen.getByRole("link", { name: "Create a trip" })).toHaveAttribute(
    "href",
    "/dashboard/trips?create=true",
  );
  expect(screen.getByText("2 trip invitations to review")).toBeInTheDocument();
});
