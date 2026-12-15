import { afterEach, describe, expect, it, vi } from "vitest";
import { getDemoTripSnapshot, readDemoTrip, saveDemoTrip } from "../demo-trip";
const trip = { friends: ["Alex"], items: [{ id: "tent", carrier: "You", packed: true }] };
afterEach(() => { vi.unstubAllGlobals(); saveDemoTrip(null); });
describe("demo trip retention", () => {
  it("retains only validated demo data", () => {
    saveDemoTrip(trip);
    expect(readDemoTrip(getDemoTripSnapshot())).toEqual(trip);
  });
  it("ignores corrupt data and unsupported gear", () => {
    expect(readDemoTrip("invalid")).toBeNull();
    expect(readDemoTrip(JSON.stringify({ ...trip, items: [{ id: "private-gear", carrier: "You", packed: false }] }))).toBeNull();
  });
  it("keeps the latest edits when storage reads work but writes fail", () => {
    const older = JSON.stringify(trip);
    vi.stubGlobal("sessionStorage", { getItem: () => older, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("quota"); } });
    const latest = { ...trip, items: [{ id: "tent", carrier: "Alex", packed: false }] };
    saveDemoTrip(latest);
    expect(readDemoTrip(getDemoTripSnapshot())).toEqual(latest);
    saveDemoTrip(null);
    expect(getDemoTripSnapshot()).toBeNull();
  });
  it.each([
    { friends: ["Alex", "Alex"], items: trip.items },
    { ...trip, items: [trip.items[0], trip.items[0]] },
    { friends: ["Sam"], items: trip.items },
    { ...trip, items: [{ id: "tent", carrier: "Sam", packed: false }] },
    { ...trip, items: [{ id: "tent", carrier: "", packed: true }] },
  ])("rejects inconsistent saved crew assignments %#", invalid => {
    expect(readDemoTrip(JSON.stringify(invalid))).toBeNull();
  });
  it("keeps working if tab storage is blocked", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } });
    saveDemoTrip(trip);
    expect(readDemoTrip(getDemoTripSnapshot())).toEqual(trip);
    saveDemoTrip(null);
    expect(getDemoTripSnapshot()).toBeNull();
  });
});
