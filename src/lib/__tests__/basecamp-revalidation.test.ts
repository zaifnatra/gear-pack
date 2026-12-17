import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  member: vi.fn(),
  accessible: vi.fn(),
  revalidate: vi.fn(),
  create: vi.fn(),
  removeTrip: vi.fn(),
  image: vi.fn(),
  add: vi.fn(),
  addMultiple: vi.fn(),
  packed: vi.fn(),
  removeGear: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/action-auth", () => ({
  getActionUserId: mocks.auth,
  unauthorizedAction: { success: false, error: "Sign in." },
}));
vi.mock("@/lib/services/trips", () => ({
  createTrip: mocks.create,
  deleteTrip: mocks.removeTrip,
  updateTripImage: mocks.image,
  isTripParticipant: mocks.member,
}));
vi.mock("@/lib/services/tripGear", () => ({
  addGearToTrip: mocks.add,
  addMultipleGearToTrip: mocks.addMultiple,
  togglePacked: mocks.packed,
  removeGearFromTrip: mocks.removeGear,
  isTripGearAccessible: mocks.accessible,
}));
import { createTrip, deleteTrip, updateTripImage } from "@/app/actions/trips";
import {
  addGearToTrip,
  addMultipleGearToTrip,
  togglePacked,
  removeGearFromTrip,
} from "@/app/actions/tripGear";

const mutations = [
  [
    "create trip",
    mocks.create,
    () =>
      createTrip("owner", {
        name: "Trip",
        startDate: "2027-02-01",
        type: "OVERNIGHT",
        difficulty: "MODERATE",
      }),
  ],
  ["delete trip", mocks.removeTrip, () => deleteTrip("trip", "owner")],
  [
    "replace trip cover",
    mocks.image,
    () => updateTripImage("trip", "https://example.com/photo.jpg", "owner", null),
  ],
  ["add gear", mocks.add, () => addGearToTrip("trip", "gear", "owner")],
  [
    "add multiple gear entries",
    mocks.addMultiple,
    () => addMultipleGearToTrip("trip", ["gear"], "owner"),
  ],
  ["mark gear packed", mocks.packed, () => togglePacked("row", true)],
  ["remove gear", mocks.removeGear, () => removeGearFromTrip("row")],
] as const;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue("owner");
  mocks.member.mockResolvedValue(true);
  mocks.accessible.mockResolvedValue(true);
});
it.each(mutations)(
  "refreshes Basecamp after successful %s",
  async (_name, service, act) => {
    service.mockResolvedValue({ success: true, tripId: "trip" });
    expect((await act()).success).toBe(true);
    expect(mocks.revalidate).toHaveBeenCalledWith("/dashboard");
  },
);
it.each(mutations)(
  "keeps rejected %s from refreshing Basecamp as if it succeeded",
  async (_name, service, act) => {
    service.mockResolvedValue({ success: false, error: "Not allowed." });
    expect((await act()).success).toBe(false);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  },
);
it("does not refresh or mutate when the caller is unsigned", async () => {
  mocks.auth.mockResolvedValue(null);
  await togglePacked("row", true);
  expect(mocks.packed).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
