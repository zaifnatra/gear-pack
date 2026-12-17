import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateTripModal } from "../CreateTripModal";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  friends: vi.fn(),
  invite: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/trips", () => ({
  createTrip: mocks.create,
  inviteUserToTrip: mocks.invite,
}));
vi.mock("@/app/actions/social", () => ({ getFriends: mocks.friends }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
const place = {
  id: "toronto",
  kind: "place",
  name: "Toronto",
  location: "Toronto, Ontario, Canada",
  latitude: 43.65,
  longitude: -79.38,
  source: "GeoNames",
};
const gpx =
  '<gpx><metadata><name>Ravine loop</name><link href="https://www.alltrails.com/trail/canada/ontario/ravine-loop" /></metadata><trk><trkseg><trkpt lat="43.65" lon="-79.38"><ele>100</ele></trkpt><trkpt lat="43.66" lon="-79.38"><ele>125</ele></trkpt></trkseg></trk></gpx>';
async function openDetails() {
  render(<CreateTripModal userId="owner" onSuccess={vi.fn()} />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Continue on my own" }),
  );
  await userEvent.click(screen.getByText("Add a hike or place"));
  fireEvent.change(screen.getByLabelText("Start Date"), {
    target: { value: "2027-02-01" },
  });
}
async function importRoute() {
  await userEvent.click(screen.getByText("Import a GPX route"));
  const file = new File([gpx], "route.gpx", { type: "application/gpx+xml" });
  Object.defineProperty(file, "text", { value: async () => gpx });
  await userEvent.upload(screen.getByLabelText("GPX route file"), file);
  await waitFor(() =>
    expect(screen.getByLabelText("Trip Name")).toHaveValue("Ravine loop"),
  );
}
describe("destination-backed trip creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.friends.mockResolvedValue({ success: true, data: [] });
    mocks.create.mockResolvedValue({
      success: false,
      error: "Stay on the form",
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({ success: true, data: [place] }),
        }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  it("saves a selected place's coordinates while preserving a custom trip name", async () => {
    await openDetails();
    await userEvent.type(screen.getByLabelText("Trip Name"), "Friends weekend");
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(mocks.create).toHaveBeenCalledWith(
      "owner",
      expect.objectContaining({
        name: "Friends weekend",
        location: "Toronto, Ontario, Canada",
        latitude: 43.65,
        longitude: -79.38,
      }),
    );
  });
  it("fills measured GPX route details and carries the route source into the trip", async () => {
    await openDetails();
    await importRoute();
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    const payload = mocks.create.mock.calls[0][1];
    expect(payload).toMatchObject({
      name: "Ravine loop",
      latitude: 43.65,
      longitude: -79.38,
      elevationGain: 25,
      externalUrl: "https://www.alltrails.com/trail/canada/ontario/ravine-loop",
    });
    expect(payload.distance).toBeGreaterThan(1);
  });
  it("clears stale coordinates and measured stats when the route location is manually replaced", async () => {
    await openDetails();
    await importRoute();
    fireEvent.change(screen.getByLabelText(/Location/), {
      target: { value: "New campsite" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    const payload = mocks.create.mock.calls[0][1];
    expect(payload.location).toBe("New campsite");
    expect(payload.latitude).toBeUndefined();
    expect(payload.longitude).toBeUndefined();
    expect(payload.distance).toBeUndefined();
    expect(payload.elevationGain).toBeUndefined();
    expect(payload.externalUrl).toBeUndefined();
  });
  it("drops the previous hike's measured stats when a place replaces it", async () => {
    await openDetails();
    await importRoute();
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    const payload = mocks.create.mock.calls[0][1];
    expect(payload.name).toBe("Toronto");
    expect(payload.distance).toBeUndefined();
    expect(payload.elevationGain).toBeUndefined();
    expect(payload.externalUrl).toBeUndefined();
  });
  it("preserves manual route metrics including zero when selecting the first place", async () => {
    await openDetails();
    await userEvent.click(screen.getByText("Route details (optional)"));
    fireEvent.change(screen.getByLabelText("Distance (km)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Elevation (m)"), { target: { value: "300" } });
    await userEvent.type(screen.getByLabelText("Find a hike or place"), "Toronto");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }));
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    expect(mocks.create.mock.calls[0][1]).toMatchObject({
      location: place.location, latitude: place.latitude, longitude: place.longitude,
      distance: 0, elevationGain: 300,
    });
  });
  it("preserves corrected GPX metrics including zero when a place replaces the hike", async () => {
    await openDetails();
    await importRoute();
    await userEvent.click(screen.getByText("Route details (optional)"));
    fireEvent.change(screen.getByLabelText("Distance (km)"), { target: { value: "12.5" } });
    fireEvent.change(screen.getByLabelText("Elevation (m)"), { target: { value: "0" } });
    await userEvent.type(screen.getByLabelText("Find a hike or place"), "Toronto");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }));
    await userEvent.click(screen.getByRole("button", { name: "Create Trip" }));
    const payload = mocks.create.mock.calls[0][1];
    expect(payload).toMatchObject({
      name: place.name, location: place.location, latitude: place.latitude, longitude: place.longitude,
      distance: 12.5, elevationGain: 0,
    });
    expect(payload.externalUrl).toBeUndefined();
  });
  it("searches with Enter without creating the trip", async () => {
    await openDetails();
    await userEvent.type(screen.getByLabelText("Trip Name"), "Friends weekend");
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto{Enter}",
    );
    expect(
      await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }),
    ).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("prevents creating a trip while a route is still being read", async () => {
    await openDetails();
    await userEvent.type(screen.getByLabelText("Trip Name"), "Friends weekend");
    let finish!: (value: string) => void;
    const file = new File([gpx], "route.gpx", { type: "application/gpx+xml" });
    Object.defineProperty(file, "text", {
      value: () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    });
    await userEvent.click(screen.getByText("Import a GPX route"));
    await userEvent.upload(screen.getByLabelText("GPX route file"), file);
    expect(screen.getByRole("button", { name: "Create Trip" })).toBeDisabled();
    fireEvent.submit(
      screen.getByRole("button", { name: "Create Trip" }).closest("form")!,
    );
    expect(mocks.create).not.toHaveBeenCalled();
    finish(gpx);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create Trip" })).toBeEnabled(),
    );
  });
});
