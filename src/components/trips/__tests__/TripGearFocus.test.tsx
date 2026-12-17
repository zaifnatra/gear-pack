import { act, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TripGearList } from "../TripGearList";
import { TripNextStep } from "../TripNextStep";
import { TRIP_GEAR_FOCUS_EVENT } from "@/lib/trip-next-step";
import type { TripGearDetails } from "@/types/entities";
import type { CrewGear } from "@/lib/crew-check";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: import("react").ComponentProps<"a">) => <a {...props}>{children}</a> }));
vi.mock("@/app/actions/tripGear", () => ({ updateTripGear: vi.fn(), setGearCommitment: vi.fn(), togglePacked: vi.fn(), removeGearFromTrip: vi.fn() }));
vi.mock("../AddTripGearModal", () => ({ AddTripGearModal: () => null }));
const members = [{ id: "owner", name: "Alex" }, { id: "sam", name: "Sam" }];
const entry = (id: string, isShared: boolean, owner = "owner") => ({ id, quantity: 1, gearId: id, isShared, isPacked: false, carriedById: owner, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED", gear: { name: id === "personal" ? "My pack" : "Shared tent", userId: owner, weightGrams: 1000, brand: null }, carrier: { id: owner, fullName: "Alex" } } as TripGearDetails);
const gearList = [entry("shared", true), entry("personal", false)];
const props = { tripId: "trip", currentUserId: "owner", organizerId: "owner", members, gearList };
const nextGear: CrewGear = { id: "personal", name: "My pack", ownerId: "owner", carriedById: "owner", quantity: 1, weightGrams: 1000, isShared: false, isPacked: false, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" };

it("renders the requested personal row in server HTML before hydration", () => {
  const html = renderToStaticMarkup(<TripGearList {...props} focusedGearId="personal" />);
  expect(html).toContain('id="trip-gear-personal"');
  expect(html).not.toContain('id="trip-gear-shared"');
  const link = renderToStaticMarkup(<TripNextStep tripId="trip" currentUserId="owner" members={members} gear={[nextGear]} />);
  expect(link).toContain('href="/dashboard/trips/trip?gear=personal#trip-gear-personal"');
});
it("selects the correct view and puts keyboard focus on the requested gear", async () => {
  render(<TripGearList {...props} focusedGearId="personal" />);
  expect(screen.getByRole("button", { name: /^My gear/ })).toHaveAttribute("aria-pressed", "true");
  expect(document.activeElement?.id).toBe("trip-gear-personal");
  await userEvent.tab();
  expect(screen.getByRole("checkbox", { name: "Mark My pack as packed" })).toHaveFocus();
});
it("opens and focuses the same next step again after switching views", async () => {
  render(<><TripNextStep tripId="trip" currentUserId="owner" members={members} gear={[nextGear]} /><TripGearList {...props} focusedGearId="personal" /></>);
  await userEvent.click(screen.getByRole("button", { name: /^Shared gear/ }));
  expect(screen.queryByText("My pack")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Open packing list" }));
  expect(screen.getByText("My pack")).toBeInTheDocument();
  expect(document.activeElement?.id).toBe("trip-gear-personal");
});
it("reveals packed gear when an exact handoff targets a hidden row", async () => {
  render(<TripGearList {...props} gearList={[{ ...gearList[0], isPacked: true }]} />);
  await userEvent.click(screen.getByRole("checkbox", { name: "Hide packed" }));
  expect(screen.queryByText("Shared tent")).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new CustomEvent(TRIP_GEAR_FOCUS_EVENT, { detail: { tripId: "trip", gearId: "shared" } })));
  expect(screen.getByText("Shared tent")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Hide packed" })).not.toBeChecked();
  expect(document.activeElement?.id).toBe("trip-gear-shared");
});
it("ignores targets belonging to another trip or another person's personal view", () => {
  render(<TripGearList {...props} gearList={[...gearList, entry("other-personal", false, "sam")]} focusedGearId="other-personal" />);
  expect(screen.getByRole("button", { name: /^Shared gear/ })).toHaveAttribute("aria-pressed", "true");
  act(() => window.dispatchEvent(new CustomEvent(TRIP_GEAR_FOCUS_EVENT, { detail: { tripId: "another-trip", gearId: "personal" } })));
  expect(screen.queryByText("My pack")).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new CustomEvent(TRIP_GEAR_FOCUS_EVENT, { detail: { tripId: "trip", gearId: "other-personal" } })));
  expect(document.getElementById("trip-gear-other-personal")).toBeNull();
});
