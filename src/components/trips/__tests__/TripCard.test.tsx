import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { TRIP_CARD_IMAGE_SIZES } from "@/lib/card-image-sizes";
import { TripCard } from "@/components/trips/TripCard";
import { getTripWeather } from "@/app/actions/weather";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: import("react").ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/app/actions/weather", () => ({
  getTripWeather: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/app/actions/trips", () => ({
  updateTripImage: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/components/trips/InviteFriendModal", () => ({
  InviteFriendModal: () => null,
}));

vi.mock("@/components/ui/ImageUpload", () => ({
  ImageUpload: () => null,
}));

const baseTrip = {
  id: "trip-1",
  name: "PCT Section J",
  location: "Sierra Nevada",
  startDate: new Date("2026-08-01"),
  endDate: new Date("2026-08-05"),
  type: "MULTI_DAY",
  difficulty: "HARD",
  distance: 50,
  elevationGain: 2000,
  organizerId: "user-1",
  participants: [
    { user: { id: "user-1", fullName: "Jane Hiker", avatarUrl: null } },
  ],
  _count: { gearList: 3 },
};

describe("TripCard", () => {
  it("opens the cover editor with a keyboard action separate from trip navigation", async () => {
    render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    const edit = screen.getByRole("button", {
      name: "Change cover for PCT Section J",
    });
    expect(edit.closest("a")).toBeNull();
    expect(edit).toHaveClass("h-11", "w-11");
    edit.focus();
    await userEvent.keyboard("{Enter}");
    expect(
      screen.getByRole("dialog", { name: "Change trip cover" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/dashboard/trips/trip-1",
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(edit).toHaveFocus();
  });
  it("uses responsive cover candidates and recovers after replacing a failed photo", () => {
    const view = render(
      <TripCard
        trip={{ ...baseTrip, imageUrl: "/header2.jpg" }}
        currentUserId="user-1"
      />,
    );
    const photo = screen.getByRole("img", { name: baseTrip.name });
    expect(photo).toHaveAttribute("sizes", TRIP_CARD_IMAGE_SIZES);
    expect(photo.getAttribute("srcset")).toContain("640w");
    fireEvent.error(photo);
    expect(
      screen.queryByRole("img", { name: baseTrip.name }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: baseTrip.name }),
    ).toBeInTheDocument();
    view.rerender(
      <TripCard
        trip={{ ...baseTrip, imageUrl: "/replacement.jpg" }}
        currentUserId="user-1"
      />,
    );
    expect(screen.getByRole("img", { name: baseTrip.name })).toHaveAttribute(
      "src",
      expect.stringContaining("replacement.jpg"),
    );
  });

  it("passes saved route coordinates to the forecast action", async () => {
    const getWeather = vi.mocked(getTripWeather);
    getWeather.mockClear();
    render(
      <TripCard
        trip={{ ...baseTrip, latitude: 43, longitude: -79 }}
        currentUserId="user-1"
      />,
    );
    expect(getWeather).toHaveBeenCalledWith(
      "Sierra Nevada",
      "2026-08-01",
      "2026-08-05",
      { latitude: 43, longitude: -79 },
    );
  });
  it("reuses forecasts for equivalent Date objects and refetches for a changed day", async () => {
    const getWeather = vi.mocked(getTripWeather);
    getWeather.mockClear().mockResolvedValue({ tempMin: 2, tempMax: 12 });
    const view = render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(await screen.findByText("2° - 12°C")).toBeInTheDocument();
    view.rerender(
      <TripCard
        trip={{
          ...baseTrip,
          startDate: new Date("2026-08-01T12:00:00Z"),
          endDate: new Date("2026-08-05T12:00:00Z"),
        }}
        currentUserId="user-1"
      />,
    );
    expect(getWeather).toHaveBeenCalledTimes(1);
    expect(screen.getByText("2° - 12°C")).toBeInTheDocument();
    view.rerender(
      <TripCard
        trip={{ ...baseTrip, endDate: new Date("2026-08-06") }}
        currentUserId="user-1"
      />,
    );
    expect(getWeather).toHaveBeenCalledTimes(2);
    expect(getWeather).toHaveBeenLastCalledWith(
      "Sierra Nevada",
      "2026-08-01",
      "2026-08-06",
      undefined,
    );
    expect(await screen.findByText("2° - 12°C")).toBeInTheDocument();
    getWeather.mockResolvedValue({});
  });
  it("hides old forecasts while a new destination is loading and ignores late results", async () => {
    let finish!: (value: { tempMin: number; tempMax: number }) => void;
    const getWeather = vi.mocked(getTripWeather);
    getWeather
      .mockResolvedValueOnce({ tempMin: 2, tempMax: 12 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValueOnce({ tempMin: 10, tempMax: 20 });
    const view = render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(await screen.findByText("2° - 12°C")).toBeInTheDocument();
    view.rerender(
      <TripCard
        trip={{ ...baseTrip, location: "Ottawa" }}
        currentUserId="user-1"
      />,
    );
    expect(screen.queryByText("2° - 12°C")).not.toBeInTheDocument();
    view.rerender(
      <TripCard
        trip={{ ...baseTrip, location: "Toronto" }}
        currentUserId="user-1"
      />,
    );
    expect(await screen.findByText("10° - 20°C")).toBeInTheDocument();
    await act(async () => finish({ tempMin: -5, tempMax: 0 }));
    expect(screen.queryByText("-5° - 0°C")).not.toBeInTheDocument();
    expect(screen.getByText("10° - 20°C")).toBeInTheDocument();
  });
  it("renders trip name and location", () => {
    render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(screen.getByText("PCT Section J")).toBeInTheDocument();
    expect(screen.getByText("Sierra Nevada")).toBeInTheDocument();
  });

  it("renders distance and elevation when provided", () => {
    render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(screen.getByText("50km")).toBeInTheDocument();
    expect(screen.getByText("2000m")).toBeInTheDocument();
  });

  it("shows dash when distance and elevation are null", () => {
    render(
      <TripCard
        trip={{ ...baseTrip, distance: null, elevationGain: null }}
        currentUserId="user-1"
      />,
    );
    const dashes = screen.getAllByText("-");
    expect(dashes.length).toBeGreaterThanOrEqual(2);
  });

  it('shows "Invite Friends" button for the organizer', () => {
    render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(screen.getByText("Invite Friends")).toBeInTheDocument();
  });

  it('hides "Invite Friends" button for non-organizer', () => {
    render(<TripCard trip={baseTrip} currentUserId="other-user" />);
    expect(screen.queryByText("Invite Friends")).not.toBeInTheDocument();
  });

  it("renders the HARD difficulty badge", () => {
    render(<TripCard trip={baseTrip} currentUserId="user-1" />);
    expect(screen.getByText("HARD")).toBeInTheDocument();
  });

  it("renders the EASY difficulty badge", () => {
    render(
      <TripCard
        trip={{ ...baseTrip, difficulty: "EASY" }}
        currentUserId="user-1"
      />,
    );
    expect(screen.getByText("EASY")).toBeInTheDocument();
  });
});

it('labels partial forecast aggregates with the covered trip dates', async () => {
  vi.mocked(getTripWeather).mockResolvedValueOnce({ tempMax: 12, tempMin: 2, forecastWindow: 'Forecast covers 2026-12-17 to 2027-01-01 only; other trip days are unavailable.' });
  render(<TripCard trip={{ ...baseTrip, location: 'Park' }} currentUserId="user-1" />);
  expect(await screen.findByText('Forecast covers 2026-12-17 to 2027-01-01 only; other trip days are unavailable.')).toBeInTheDocument();
});
