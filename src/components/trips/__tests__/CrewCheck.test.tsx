import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CrewCheck } from "../CrewCheck";
afterEach(cleanup);
const members = [{ id: "alex", name: "Alex" }];
const gear = [
  {
    id: "filter",
    name: "Water filter",
    weightGrams: null,
    quantity: 1,
    carriedById: null,
    isShared: true,
    isPacked: false,
  },
];
it("explains incomplete weights and unresolved carriers", () => {
  render(<CrewCheck members={members} gear={gear} />);
  expect(screen.getByText("1 entry needs a carrier.")).toBeInTheDocument();
  expect(screen.getByText("1 weight is missing.")).toBeInTheDocument();
  expect(screen.getByText("No assigned gear")).toBeInTheDocument();
  expect(screen.getByText(/0 of 1 gear entries packed/)).toBeInTheDocument();
});
it("labels partially known loads explicitly", () => {
  render(
    <CrewCheck
      members={members}
      gear={[{ ...gear[0], carriedById: "alex" }]}
    />,
  );
  expect(screen.getByText("0.00 kg + unknown")).toBeInTheDocument();
});
it("gives empty trips an actionable starting point", () => {
  render(<CrewCheck members={members} gear={[]} />);
  expect(
    screen.getByText(
      "Add gear to the trip to see assignments and listed weights.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Every listed entry/)).not.toBeInTheDocument();
});
it("requests a handoff confirmation without claiming packed gear is unavailable", () => {
  render(
    <CrewCheck
      members={members}
      gear={[
        {
          ...gear[0],
          ownerId: "former-member",
          carriedById: "alex",
          weightGrams: 200,
          isPacked: true,
        },
      ]}
    />,
  );
  expect(screen.getByText("Confirm gear availability.")).toBeInTheDocument();
  expect(
    screen.getByText(/Check borrowing or handoff plans/),
  ).toBeInTheDocument();
  expect(screen.getByText("Listed gear packed")).toBeInTheDocument();
});
it("shows owner and carrier decisions instead of claiming a proposed kit is ready", () => {
  render(<CrewCheck members={members} gear={[{ ...gear[0], ownerId: "alex", carriedById: "alex", weightGrams: 1000, ownerApproval: "PENDING", carrierAcceptance: "DECLINED" }]} />);
  expect(screen.getByText("Owner approval needed.")).toBeInTheDocument();
  expect(screen.getByText("Carrier confirmation needed.")).toBeInTheDocument();
  expect(screen.getByText("1 need confirmation")).toBeInTheDocument();
  expect(screen.getByText("1 pending · 0.00 kg confirmed")).toBeInTheDocument();
  expect(screen.queryByText(/Every listed entry/)).not.toBeInTheDocument();
});
it("keeps physical pickup distinct from an accepted borrowing proposal", () => {
  render(<CrewCheck members={members} gear={[{ ...gear[0], ownerId: "sam", carriedById: "alex", weightGrams: 1000, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" }]} />);
  expect(screen.getByText("Confirm pickup.")).toBeInTheDocument();
  expect(screen.queryByText("Confirm gear availability.")).not.toBeInTheDocument();
  expect(screen.getByText("1 awaiting pickup")).toBeInTheDocument();
});
