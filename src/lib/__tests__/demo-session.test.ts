import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearDemoSession,
  getDemoSessionSnapshot,
  readDemoSession,
  updateDemoSession,
} from "../demo-session";
afterEach(() => {
  vi.unstubAllGlobals();
  clearDemoSession();
});
describe("validated demo session", () => {
  it("ignores corrupt, foreign, excessive and fabricated messages", () => {
    for (const raw of [
      "bad",
      JSON.stringify({
        messages: { "private-backend-id": [] },
        drafts: {},
        reservations: {},
      }),
      JSON.stringify({
        messages: {
          "crew:algonquin": [{ person: "Sam", text: "Invented response" }],
        },
        drafts: {},
        reservations: {},
      }),
      JSON.stringify({
        messages: {},
        drafts: { "crew:x": "x".repeat(2001) },
        reservations: {},
      }),
    ])
      expect(readDemoSession(raw)).toEqual({
        messages: {},
        drafts: {},
        reservations: {},
      });
  });
  it("uses latest memory state when storage writes fail and reset clears only demo session", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("quota");
      },
    });
    updateDemoSession((previous) => ({
      ...previous,
      drafts: { 'seller:["Alex","tent"]': "Pickup?" },
      reservations: { tent: true },
    }));
    expect(readDemoSession(getDemoSessionSnapshot())).toMatchObject({
      drafts: { 'seller:["Alex","tent"]': "Pickup?" },
      reservations: { tent: true },
    });
    clearDemoSession();
    expect(readDemoSession(getDemoSessionSnapshot())).toEqual({
      messages: {},
      drafts: {},
      reservations: {},
    });
  });
});
