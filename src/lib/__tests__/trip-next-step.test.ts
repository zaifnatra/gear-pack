import { expect, it } from "vitest";
import { getTripNextStep } from "../trip-next-step";
import type { CrewGear } from "../crew-check";

const members = [{ id: "alex", name: "Alex" }, { id: "sam", name: "Sam" }];
const item: CrewGear = { id: "tent", name: "Tent", ownerId: "alex", carriedById: "sam", quantity: 1, weightGrams: 1000, isShared: true, isPacked: false, ownerApproval: "ACCEPTED", carrierAcceptance: "ACCEPTED" };
const next = (gear: CrewGear[], currentUserId = "alex", tripEnded = false, organizerId = "alex") => getTripNextStep({ members, gear, currentUserId, organizerId, tripEnded });

it("starts empty trips with closet selection rather than readiness", () => {
  expect(next([])).toMatchObject({ title: "Build your crew’s kit", action: "Choose gear" });
});
it("assigns a joined carrier before requesting approval", () => {
  expect(next([{ ...item, carriedById: "left-crew", ownerApproval: "PENDING" }]).title).toBe("Choose a carrier");
});
it("distinguishes owner decisions from carrier decisions", () => {
  const proposed = { ...item, ownerApproval: "PENDING" as const, carrierAcceptance: "PENDING" as const };
  expect(next([proposed]).title).toBe("Review your gear assignment");
  expect(next([proposed], "sam").title).toBe("Confirm what you’ll carry");
  expect(next([proposed], "observer").title).toBe("Waiting for gear confirmations");
});
it("never asks a carrier to confirm an owner's physical handoff", () => {
  expect(next([item]).title).toBe("Confirm a pickup");
  expect(next([item], "sam").title).toBe("Waiting for pickup confirmations");
});
it("requires a pickup before suggesting packing borrowed gear", () => {
  expect(next([{ ...item, handedOverAt: "2026-01-01" }], "sam").title).toBe("Pack your listed gear");
  expect(next([item], "sam").title).not.toBe("Pack your listed gear");
});
it("prioritizes actual return requests over unfinished planning", () => {
  const returning = { ...item, handedOverAt: "2026-01-01", returnRequestedAt: "2026-01-03" };
  expect(next([{ ...item, id: "pending", ownerApproval: "PENDING" }, returning]).title).toBe("Confirm a return");
  expect(next([returning], "sam").title).toBe("Waiting for a return confirmation");
});
it("suggests borrowed gear returns after the trip, not before departure", () => {
  const borrowed = { ...item, handedOverAt: "2026-01-01", isPacked: true };
  expect(next([borrowed], "sam", true).title).toBe("Return borrowed gear");
  expect(next([borrowed], "sam", false).title).toBe("Listed gear is packed");
  expect(next([borrowed], "alex", true).title).toBe("Arrange gear returns");
});
it("does not ask an organizer to pack someone else's hidden personal gear", () => {
  const personal = { ...item, isShared: false, ownerId: "sam", carriedById: "sam" };
  expect(next([personal], "alex").title).toBe("The crew is packing");
  expect(next([personal], "sam")).toMatchObject({ title: "Pack your listed gear", view: "mine" });
});
it("excludes returned gear from active next steps", () => {
  expect(next([{ ...item, returnedAt: "2026-01-04" }]).title).toBe("Borrowed gear returned");
  expect(next([{ ...item, returnedAt: "2026-01-04" }, { ...item, id: "mug", ownerId: "sam", carriedById: "sam", isPacked: true }], "sam").title).toBe("Listed gear is packed");
});
it.each([
  ["empty", []],
  ["unpacked own gear", [{ ...item, carriedById: "alex" }]],
  ["accepted borrowing without a recorded pickup", [item]],
  ["unconfirmed borrowing", [{ ...item, ownerApproval: "PENDING" as const }]],
  ["unassigned gear", [{ ...item, carriedById: null }]],
])("suggests review for an ended trip with %s and no recorded loan", (_label, gear) => {
  expect(next(gear as CrewGear[], "alex", true)).toMatchObject({
    title: "Review your trip kit",
    detail: "No recorded loans are awaiting return. Review the list before planning another trip.",
    action: "Review packing list",
  });
});
it("prioritizes recorded loans over stale planning tasks after the trip ends", () => {
  const pending = { ...item, id: "pending", ownerApproval: "PENDING" as const, carrierAcceptance: "PENDING" as const };
  const loan = { ...item, handedOverAt: "2026-01-01" };
  expect(next([pending, loan], "alex", true).title).toBe("Arrange gear returns");
  expect(next([pending, loan], "sam", true).title).toBe("Return borrowed gear");
  expect(next([pending, { ...loan, returnRequestedAt: "2026-01-03" }], "sam", true).title).toBe("Waiting for a return confirmation");
});
