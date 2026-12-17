import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  auth: vi.fn(),
  visible: vi.fn(),
  trip: vi.fn(),
  gear: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/services/tripAccess", () => ({ canViewTrip: mocks.visible }));
vi.mock("@/lib/services/trips", () => ({ getTrip: mocks.trip }));
vi.mock("@/lib/services/tripGear", () => ({ getTripGear: mocks.gear }));
vi.mock("next/navigation", async () => ({
  ...await vi.importActual<typeof import("next/navigation")>("next/navigation"),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("next/link", () => ({ default: "a" }));
vi.mock("next/image", () => ({ default: "img" }));
vi.mock("@/components/trips/TripInviteResponse", () => ({
  TripInviteResponse: "div",
}));
vi.mock("@/components/trips/TripActions", () => ({ TripActions: "div" }));
vi.mock("@/components/trips/TripGearList", () => ({ TripGearList: "div" }));
vi.mock("@/components/trips/WeatherWidget", () => ({ WeatherWidget: "div" }));
vi.mock("@/components/trips/CrewCheck", () => ({ CrewCheck: "div" }));
vi.mock("@/components/safety/ReportDialog", () => ({ ReportButton: "button" }));
vi.mock("@/app/dashboard/trips/[id]/TripDetailsHeader", () => ({
  TripDetailsHeader: "header",
}));
import TripDetailsPage from "@/app/dashboard/trips/[id]/page";

const trip = {
  id: "trip",
  organizerId: "owner",
  type: "DAY_HIKE",
  difficulty: "EASY",
  startDate: new Date("2027-01-01"),
  participants: [
    {
      userId: "viewer",
      status: "ACCEPTED",
      user: { username: "viewer", fullName: null },
    },
  ],
};
const render = () =>
  TripDetailsPage({
    params: Promise.resolve({ id: "trip" }),
    searchParams: Promise.resolve({}),
  });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  mocks.client.mockResolvedValue({ auth: { getUser: mocks.auth } });
  mocks.auth.mockResolvedValue({
    data: { user: { id: "viewer" } },
    error: null,
  });
  mocks.visible.mockResolvedValue(true);
  mocks.trip.mockResolvedValue({ success: true, trip });
  mocks.gear.mockResolvedValue({ success: true, data: [] });
});

afterEach(() => vi.unstubAllGlobals());

it("authenticates once and directly loads authorized participant data", async () => {
  expect(await render()).toBeTruthy();
  expect(mocks.client).toHaveBeenCalledTimes(1);
  expect(mocks.auth).toHaveBeenCalledTimes(1);
  expect(mocks.visible).not.toHaveBeenCalled();
  expect(mocks.trip).toHaveBeenCalledExactlyOnceWith("trip", "viewer");
  expect(mocks.gear).toHaveBeenCalledExactlyOnceWith("trip", "viewer");
});
it("redirects unsigned visitors before any trip queries", async () => {
  mocks.auth.mockResolvedValue({ data: { user: null }, error: null });
  await expect(render()).rejects.toThrow("redirect:/login?next=%2Fdashboard%2Ftrips%2Ftrip");
  expect(mocks.visible).not.toHaveBeenCalled();
  expect(mocks.trip).not.toHaveBeenCalled();
  expect(mocks.gear).not.toHaveBeenCalled();
});
it("rejects an auth response that contains both a user and an error", async () => {
  mocks.auth.mockResolvedValue({
    data: { user: { id: "viewer" } },
    error: { name: "AuthApiError", status: 401 },
  });
  await expect(render()).rejects.toThrow("redirect:/login?next=%2Fdashboard%2Ftrips%2Ftrip");
  expect(mocks.visible).not.toHaveBeenCalled();
  expect(mocks.trip).not.toHaveBeenCalled();
  expect(mocks.gear).not.toHaveBeenCalled();
});
it.each([{ gear: "tent & tarp" }, { gear: ["tent & tarp", "ignored"] }])(
  "preserves the selected gear in an unsigned trip destination",
  async ({ gear }) => {
    mocks.auth.mockResolvedValue({ data: { user: null }, error: null });
    await expect(
      TripDetailsPage({
        params: Promise.resolve({ id: "trip" }),
        searchParams: Promise.resolve({ gear }),
      }),
    ).rejects.toThrow(
      "redirect:/login?next=%2Fdashboard%2Ftrips%2Ftrip%3Fgear%3Dtent%2B%2526%2Btarp",
    );
    expect(mocks.trip).not.toHaveBeenCalled();
    expect(mocks.gear).not.toHaveBeenCalled();
  },
);
it("does not read packing gear when the authorized detail snapshot denies access", async () => {
  mocks.trip.mockResolvedValue({ success: true, trip: null });
  await expect(render()).rejects.toThrow("not-found");
  expect(mocks.trip).toHaveBeenCalledExactlyOnceWith("trip", "viewer");
  expect(mocks.gear).not.toHaveBeenCalled();
});
it("offers error-boundary recovery for an unavailable trip read", async () => {
  mocks.trip.mockResolvedValue({ success: false, trip: null, code: "UNAVAILABLE" });
  await expect(render()).rejects.toThrow("Could not load this trip.");
  expect(mocks.gear).not.toHaveBeenCalled();
});
it.each(["FORBIDDEN", "UNAUTHENTICATED"])(
  "keeps an inaccessible trip hidden for %s",
  async (code) => {
    mocks.trip.mockResolvedValue({ success: false, trip: null, code });
    await expect(render()).rejects.toThrow("not-found");
    expect(mocks.gear).not.toHaveBeenCalled();
  },
);
it.each(["INVITED", "DECLINED"])(
  "does not request the packing list for a %s observer",
  async (status) => {
    mocks.trip.mockResolvedValue({
      success: true,
      trip: {
        ...trip,
        participants: [{ ...trip.participants[0], status }],
      },
    });
    expect(await render()).toBeTruthy();
    expect(mocks.gear).not.toHaveBeenCalled();
  },
);
it("surfaces a failed packing read instead of rendering a false empty list", async () => {
  mocks.gear.mockResolvedValue({
    success: false,
    error: "Membership changed.",
  });
  await expect(render()).rejects.toThrow(
    "Could not load the trip packing list.",
  );
});

it('keeps trip authentication outages retryable before private reads', async () => {
  mocks.auth.mockRejectedValue(new Error('private transport failure'));
  await expect(render()).rejects.toThrow('Authentication is temporarily unavailable. Please try again.');
  expect(mocks.trip).not.toHaveBeenCalled();
  expect(mocks.gear).not.toHaveBeenCalled();
});
