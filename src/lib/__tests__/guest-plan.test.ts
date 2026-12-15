import { describe, expect, it } from "vitest";
import { createGuestPlan, parseGuestPlan, packingCsv } from "@/lib/guest-plan";

describe("browser packing plans", () => {
  it("starts with a usable empty trip without an account", () => {
    const plan = createGuestPlan();
    expect(parseGuestPlan(JSON.stringify(plan))).toEqual(plan);
    expect(plan.trips[0].entries).toEqual([]);
  });
  it("round-trips unicode names, shared gear, quantities, zero weight, and packing state", () => {
    const plan = createGuestPlan();
    plan.trips[0].entries.push({
      id: "gear",
      name: "Réchaud 🔥",
      carrier: "Sam",
      shared: true,
      packed: true,
      quantity: 2,
      weightGrams: 0,
    });
    expect(parseGuestPlan(JSON.stringify(plan))).toEqual(plan);
  });
  it.each([
    ["invalid JSON", "{"],
    ["unknown version", JSON.stringify({ ...createGuestPlan(), version: 99 })],
    ["no trips", JSON.stringify({ ...createGuestPlan(), trips: [] })],
    [
      "unknown selected trip",
      JSON.stringify({ ...createGuestPlan(), activeTripId: "unknown" }),
    ],
  ])("rejects %s without accepting a corrupt backup", (_, value) => {
    expect(() => parseGuestPlan(value)).toThrow();
  });
  it("rejects duplicate IDs and invalid quantities or measurements", () => {
    const plan = createGuestPlan();
    const entry = {
      id: "gear",
      name: "Tent",
      carrier: "",
      shared: true,
      packed: false,
      quantity: 1,
      weightGrams: null,
    };
    plan.trips[0].entries = [entry, entry];
    expect(() => parseGuestPlan(JSON.stringify(plan))).toThrow();
    plan.trips[0].entries = [{ ...entry, quantity: 0 }];
    expect(() => parseGuestPlan(JSON.stringify(plan))).toThrow();
    plan.trips[0].entries = [{ ...entry, weightGrams: -1 }];
    expect(() => parseGuestPlan(JSON.stringify(plan))).toThrow();
  });
  it("quotes CSV delimiters and neutralizes spreadsheet formulas", () => {
    const plan = createGuestPlan();
    plan.trips[0].entries = [
      {
        id: "gear",
        name: '=HYPERLINK("bad")',
        carrier: "Alex, Sam",
        shared: true,
        packed: true,
        quantity: 2,
        weightGrams: null,
      },
    ];
    const csv = packingCsv(plan.trips[0]);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"Alex, Sam"');
    expect(csv).toContain('"Yes","2","","Yes"');
  });
});
