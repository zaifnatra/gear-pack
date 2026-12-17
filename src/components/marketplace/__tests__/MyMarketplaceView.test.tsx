import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MyMarketplaceView } from "../MyMarketplaceView";
import type { PublicListing } from "@/lib/services/marketplace";
const mocks = vi.hoisted(() => ({ listings: vi.fn(), reservations: vi.fn() }));
vi.mock("@/app/actions/marketplace", () => ({
  getMyListings: mocks.listings,
  getMyReservations: mocks.reservations,
}));
vi.mock("../ReservationDeadline", () => ({ ReservationDeadline: () => null }));
const row = (id: string) =>
  ({
    id,
    title: id,
    description: "Gear",
    priceCents: 0,
    currency: "CAD",
    pickupArea: "Toronto",
    imageUrl: null,
    brand: null,
    weightGrams: null,
    categoryName: "Shelter",
    condition: "GOOD",
    status: "ACTIVE",
    reservedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    seller: { id: "owner", username: "owner", fullName: null, avatarUrl: null },
  }) as PublicListing;
const listings = {
  success: true,
  data: [row("Tent")],
  nextCursor: "list-page-2",
};
const reservations = {
  success: true,
  data: [row("Pack")],
  nextCursor: "reserve-page-2",
};
describe("private marketplace pages", () => {
  beforeEach(() => vi.clearAllMocks());
  it("loads independent pages once and deduplicates overlapping rows", async () => {
    let finish!: (value: {
      success: true;
      data: PublicListing[];
      nextCursor: null;
    }) => void;
    mocks.listings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <MyMarketplaceView
        viewerId="owner"
        listings={listings}
        reservations={reservations}
      />,
    );
    const button = screen.getByRole("button", { name: "Load more listings" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocks.listings).toHaveBeenCalledOnce();
    expect(mocks.listings).toHaveBeenCalledWith(
      { cursor: "list-page-2", limit: 30 },
      "owner",
    );
    expect(
      screen.getByRole("button", { name: "Load more reservations" }),
    ).toBeEnabled();
    await act(async () =>
      finish({
        success: true,
        data: [row("Tent"), row("Stove")],
        nextCursor: null,
      }),
    );
    expect(screen.getAllByRole("heading", { name: "Tent" })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Stove" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load more listings" }),
    ).not.toBeInTheDocument();
  });
  it.each(["offline", "Authentication provider unavailable"])("preserves both private streams and retries the same cursor after %s throws", async message => {
    mocks.listings
      .mockRejectedValueOnce(new Error(message))
      .mockResolvedValueOnce({
        success: true,
        data: [row("Stove")],
        nextCursor: null,
      });
    render(
      <MyMarketplaceView
        viewerId="owner"
        listings={listings}
        reservations={reservations}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more listings" }));
    expect(
      await screen.findByRole("button", { name: "Retry listings" }),
    ).toBeEnabled();
    expect(screen.getByRole("heading", { name: "Tent" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pack" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load more reservations" })).toBeEnabled();
    expect(mocks.reservations).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry listings" }));
    await screen.findByRole("heading", { name: "Stove" });
    expect(screen.getByRole("heading", { name: "Tent" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pack" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry listings" })).not.toBeInTheDocument();
    expect(mocks.listings.mock.calls).toEqual([
      [{ cursor: "list-page-2", limit: 30 }, "owner"],
      [{ cursor: "list-page-2", limit: 30 }, "owner"],
    ]);
  });
  it("ignores an old account page completion", async () => {
    let finish!: (value: {
      success: true;
      data: PublicListing[];
      nextCursor: null;
    }) => void;
    mocks.listings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <MyMarketplaceView
        viewerId="owner"
        listings={listings}
        reservations={reservations}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more listings" }));
    view.rerender(
      <MyMarketplaceView
        viewerId="other"
        listings={{
          success: true,
          data: [row("Other gear")],
          nextCursor: "other-cursor",
        }}
        reservations={{ success: true, data: [] }}
      />,
    );
    await act(async () =>
      finish({
        success: true,
        data: [row("Private old gear")],
        nextCursor: null,
      }),
    );
    expect(screen.queryByText("Private old gear")).not.toBeInTheDocument();
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Load more listings" }),
    ).toBeEnabled();
  });
  it("replaces the previous generation when server snapshots refresh", async () => {
    let finish!: (value: {
      success: true;
      data: PublicListing[];
      nextCursor: null;
    }) => void;
    mocks.listings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <MyMarketplaceView
        viewerId="owner"
        listings={listings}
        reservations={reservations}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more listings" }));
    view.rerender(
      <MyMarketplaceView
        viewerId="owner"
        listings={{
          success: true,
          data: [row("Fresh listing")],
          nextCursor: "fresh-cursor",
        }}
        reservations={reservations}
      />,
    );
    await act(async () =>
      finish({ success: true, data: [row("Old response")], nextCursor: null }),
    );
    expect(screen.queryByText("Old response")).not.toBeInTheDocument();
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Fresh listing" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Load more listings" }),
    ).toBeEnabled();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears both private streams and rejects another in-flight result on %s", async code => {
    let finish!: (value: {
      success: true;
      data: PublicListing[];
      nextCursor: null;
    }) => void;
    mocks.reservations.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mocks.listings.mockResolvedValueOnce({ success: false, code });
    render(
      <MyMarketplaceView
        viewerId="owner"
        listings={listings}
        reservations={reservations}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Load more reservations" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more listings" }));
    await screen.findByRole("alert");
    await act(async () =>
      finish({
        success: true,
        data: [row("Private reservation")],
        nextCursor: null,
      }),
    );
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(screen.queryByText("Pack")).not.toBeInTheDocument();
    expect(screen.queryByText("Private reservation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
