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
  it("keeps working if tab storage is blocked", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } });
    saveDemoTrip(trip);
    expect(readDemoTrip(getDemoTripSnapshot())).toEqual(trip);
    saveDemoTrip(null);
    expect(getDemoTripSnapshot()).toBeNull();
  });
});
