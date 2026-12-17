import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TripPlanReview } from "@/components/trips/TripPlanReview";
import { saveDemoTrip, getDemoTripSnapshot } from "@/lib/demo-trip";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  apply: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/tripPlans", () => ({
  createReviewedTrip: mocks.create,
  applyPlannedKit: mocks.apply,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
const ownerId = "b2907228-8fd2-4117-b2ee-3122c5a3fe60";
const gearId = "3a2afcce-cd5a-4939-8b9c-cc8f6972de59";
const friendId = "a8e9ae3c-d714-4240-a4fd-6d82e38a15d7";
const base = {
  actorId: ownerId,
  success: true as const,
  mode: "demo" as const,
  source: null,
  friends: [
    { id: friendId, username: "maya", fullName: "Maya", avatarUrl: null },
  ],
  items: [
    {
      gearId,
      name: "My real tent",
      ownerId,
      ownerName: "You",
      quantity: 1,
      isShared: true,
      joined: true,
    },
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  saveDemoTrip(null);
  mocks.create.mockResolvedValue({ success: true, tripId: "created-trip" });
  mocks.apply.mockResolvedValue({ success: true, tripId: "kit-trip" });
});
describe("trip plan review", () => {
  it("requires choosing the gear owner before selecting their reused kit", async () => {
    const context = {
      ...base, mode: "reuse" as const, source: { id: "source-trip", name: "Old weekend" },
      items: [{ ...base.items[0], ownerId: friendId, ownerName: "Maya", name: "Maya's tent", joined: false }],
    };
    render(<TripPlanReview context={context} />);
    const friend = screen.getByRole("checkbox", { name: "Maya" });
    await userEvent.click(friend);
    const gear = screen.getByRole("checkbox", { name: /Maya's tent/ });
    expect(gear).toBeDisabled();
    expect(gear).not.toBeChecked();
    expect(screen.getByText(/choose this friend first/)).toBeInTheDocument();
    await userEvent.click(friend);
    expect(gear).toBeEnabled();
    await userEvent.click(gear);
    expect(gear).toBeChecked();
    await userEvent.click(friend);
    expect(gear).toBeDisabled();
    expect(gear).not.toBeChecked();
  });
  const route = {
    id: "route",
    kind: "hike",
    name: "Ravine loop",
    location: "43, -79",
    latitude: 43,
    longitude: -79,
    distanceKm: 2.5,
    elevationGainMeters: 30,
    source: "GPX file",
  };
  it("includes the reviewed demo destination and route measurements in the real trip", async () => {
    saveDemoTrip({
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "Alex", packed: true }],
      destination: route,
    });
    render(<TripPlanReview context={base} />);
    expect(screen.getByLabelText("Trip name")).toHaveValue("Ravine loop");
    expect(
      screen.getByText("Your destination will be included in this trip."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        trip: expect.objectContaining({
          name: "Ravine loop",
          location: "43, -79",
          latitude: 43,
          longitude: -79,
          distance: 2.5,
          elevationGain: 30,
        }),
      }),
      ownerId,
    );
    expect(getDemoTripSnapshot()).toBeNull();
  });
  it("does not clear a replacement demo or navigate when an older demo save finishes", async () => {
    let finish!: (value: { success: true; tripId: string }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const trip = {
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "Alex", packed: false }],
      destination: route,
    };
    saveDemoTrip(trip);
    render(<TripPlanReview context={base} />);
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    act(() =>
      saveDemoTrip({
        ...trip,
        destination: { ...route, name: "Mountain day" },
      }),
    );
    await act(async () => finish({ success: true, tripId: "old-demo-trip" }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(getDemoTripSnapshot()).toContain("Mountain day");
    expect(screen.getByLabelText("Trip name")).toHaveValue("Mountain day");
    expect(screen.getByLabelText("Trip name")).toBeEnabled();
  });
  it("ignores a previous source review completion after opening a different source trip", async () => {
    let finish!: (value: { success: true; tripId: string }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const context = {
      ...base,
      mode: "reuse" as const,
      source: { id: "first-source", name: "First weekend" },
    };
    const view = render(<TripPlanReview context={context} />);
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    view.rerender(
      <TripPlanReview
        context={{
          ...context,
          source: { id: "second-source", name: "Second weekend" },
        }}
      />,
    );
    await act(async () => finish({ success: true, tripId: "first-created" }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Trip name")).toHaveValue("Second weekend");
    expect(screen.getByLabelText("Trip name")).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Saved" }),
    ).not.toBeInTheDocument();
  });
  it("locks review choices while saving and preserves the submitted draft after failure", async () => {
    let finish!: (value: { success: false; error: string }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const context = {
      ...base,
      mode: "reuse" as const,
      source: { id: "source-trip", name: "Old weekend" },
    };
    const view = render(<TripPlanReview context={context} />);
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("checkbox", { name: /My real tent/ }),
    );
    const form = view.container.querySelector("form")!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Trip name")).toBeDisabled();
    expect(screen.getByLabelText("New trip date")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Maya" })).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: /My real tent/ }),
    ).toBeDisabled();
    await act(async () => finish({ success: false, error: "Try again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(screen.getByLabelText("Trip name")).toHaveValue("Old weekend");
    expect(
      screen.getByRole("checkbox", { name: /My real tent/ }),
    ).toBeChecked();
    expect(screen.getByLabelText("Trip name")).toBeEnabled();
  });
  it("maps demo labels explicitly to real gear and clears the demo only after successful creation", async () => {
    saveDemoTrip({
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "Alex", packed: true }],
    });
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: "Friendship changed. Review again.",
    });
    render(<TripPlanReview context={base} />);
    expect(
      screen.getByRole("combobox", { name: "Match Two-person tent" }),
    ).toHaveValue("");
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Match Two-person tent" }),
      gearId,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Maya" }));
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-03-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Friendship changed",
    );
    expect(getDemoTripSnapshot()).not.toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Match Two-person tent" }),
    ).toHaveValue(gearId);
    const submitted = mocks.create.mock.calls[0][0];
    expect(submitted).toMatchObject({
      friendIds: [friendId],
      gearIds: [gearId],
    });
    expect(JSON.stringify(submitted)).not.toMatch(/Alex|packed|tent"/);
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/created-trip"),
    );
    expect(mocks.create.mock.calls[1][0].importKey).toBe(submitted.importKey);
    expect(getDemoTripSnapshot()).toBeNull();
  });
  it("retains the import key when the review page remounts", async () => {
    mocks.create.mockResolvedValue({
      success: false,
      error: "Connection interrupted",
    });
    saveDemoTrip({
      friends: ["Alex"],
      items: [{ id: "tent", carrier: "Alex", packed: false }],
    });
    const first = render(<TripPlanReview context={base} />);
    await userEvent.clear(screen.getByLabelText("Trip name"));
    await userEvent.type(
      screen.getByLabelText("Trip name"),
      "Saved crew weekend",
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Maya" }));
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Match Two-person tent" }),
      gearId,
    );
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-03-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    const key = mocks.create.mock.calls[0][0].importKey;
    first.unmount();
    render(<TripPlanReview context={base} />);
    expect(screen.getByLabelText("Trip name")).toHaveValue(
      "Saved crew weekend",
    );
    expect(screen.getByLabelText("New trip date")).toHaveValue("2027-03-01");
    expect(screen.getByRole("checkbox", { name: "Maya" })).toBeChecked();
    expect(
      screen.getByRole("combobox", { name: "Match Two-person tent" }),
    ).toHaveValue(gearId);
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    expect(mocks.create.mock.calls[1][0].importKey).toBe(key);
    expect(mocks.create.mock.calls[1][0]).toMatchObject({
      trip: { name: "Saved crew weekend", startDate: "2027-03-01" },
      friendIds: [friendId],
      gearIds: [gearId],
    });
  });
  it("restores reviewed kit selections and drops unavailable gear or former friends", async () => {
    const source = { id: "source-trip", name: "Old weekend" };
    const context = { ...base, mode: "reuse" as const, source };
    const first = render(<TripPlanReview context={context} />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: /My real tent/ }),
    );
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    first.unmount();
    const second = render(<TripPlanReview context={context} />);
    expect(
      screen.getByRole("checkbox", { name: /My real tent/ }),
    ).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Maya" })).toBeChecked();
    second.unmount();
    render(<TripPlanReview context={{ ...context, friends: [], items: [] }} />);
    expect(screen.getByLabelText("New trip date")).toHaveValue("2027-04-01");
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      friendIds: [],
      gearIds: [],
    });
  });
  it("offers a real item only once across demo mappings and restores it after removal", async () => {
    saveDemoTrip({
      friends: ["Alex"],
      items: [
        { id: "tent", carrier: "Alex", packed: false },
        { id: "headlamp", carrier: "Alex", packed: false },
      ],
    });
    render(<TripPlanReview context={base} />);
    const tent = screen.getByRole("combobox", {
      name: "Match Two-person tent",
    });
    const lamp = screen.getByRole("combobox", { name: "Match Headlamp" });
    await userEvent.selectOptions(tent, gearId);
    expect(tent.querySelector(`option[value="${gearId}"]`)).not.toBeNull();
    expect(lamp.querySelector(`option[value="${gearId}"]`)).toBeNull();
    await userEvent.selectOptions(tent, "");
    expect(lamp.querySelector(`option[value="${gearId}"]`)).not.toBeNull();
  });
  it("requires selection and a fresh joined owner before proposing kit gear", async () => {
    const context = {
      ...base,
      mode: "kit" as const,
      source: { id: "kit-trip", name: "Next trip" },
      items: [
        {
          ...base.items[0],
          ownerId: friendId,
          ownerName: "Maya",
          joined: false,
        },
      ],
    };
    const { rerender } = render(<TripPlanReview context={context} />);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Propose selected gear" }),
    ).toBeDisabled();
    rerender(
      <TripPlanReview
        context={{ ...context, items: [{ ...context.items[0], joined: true }] }}
      />,
    );
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Propose selected gear" }),
    );
    await waitFor(() =>
      expect(mocks.apply).toHaveBeenCalledWith("kit-trip", [gearId], ownerId),
    );
  });
  it("isolates saved choices and pending completions by authenticated account", async () => {
    let finish!: (value: { success: true; tripId: string }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const context = {
      ...base,
      mode: "reuse" as const,
      source: { id: "shared-source", name: "Shared weekend" },
    };
    const page = render(<TripPlanReview context={context} />);
    await userEvent.clear(screen.getByLabelText("Trip name"));
    await userEvent.type(
      screen.getByLabelText("Trip name"),
      "First account private draft",
    );
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    const firstKey = mocks.create.mock.calls[0][0].importKey;
    page.rerender(
      <TripPlanReview context={{ ...context, actorId: friendId }} />,
    );
    expect(screen.getByLabelText("Trip name")).toHaveValue("Shared weekend");
    expect(screen.getByLabelText("New trip date")).toHaveValue("");
    await act(async () =>
      finish({ success: true, tripId: "old-account-trip" }),
    );
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("New trip date"), {
      target: { value: "2027-04-01" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Create reviewed trip" }),
    );
    expect(mocks.create.mock.calls[1][0].importKey).not.toBe(firstKey);
  });
});
