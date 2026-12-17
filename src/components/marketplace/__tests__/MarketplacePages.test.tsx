import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MarketplacePage from "@/app/marketplace/page";
import ListingPage from "@/app/marketplace/[id]/page";
import MyMarketplacePage from "@/app/dashboard/marketplace/page";
import type { PublicListing } from "@/lib/services/marketplace";
const mocks = vi.hoisted(() => ({
  viewer: vi.fn(),
  browse: vi.fn(),
  listing: vi.fn(),
  ownReservation: vi.fn(),
  ownListings: vi.fn(),
  reservations: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.viewer }));
vi.mock("@/app/actions/marketplace", () => ({
  browseListings: mocks.browse,
  getListing: mocks.listing,
  getMyReservation: mocks.ownReservation,
  getSaleConfirmation: vi.fn().mockResolvedValue({ success: true, data: null }),
  getMyListings: mocks.ownListings,
  getMyReservations: mocks.reservations,
  reserveListing: vi.fn(),
  cancelReservation: vi.fn(),
  markSold: vi.fn(),
  withdrawListing: vi.fn(),
  openListingConversation: vi.fn(),
}));
vi.mock("next/navigation", async () => ({
  ...await vi.importActual<typeof import("next/navigation")>("next/navigation"),
  useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(path);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));
const listing: PublicListing = {
  id: "listing",
  title: "Trail tent",
  description: "Good condition tent",
  priceCents: 4500,
  currency: "CAD",
  pickupArea: "Toronto",
  imageUrl: null,
  brand: null,
  weightGrams: null,
  categoryName: "Shelter",
  condition: "GOOD",
  status: "ACTIVE",
  seller: { id: "seller", username: "seller", fullName: null, avatarUrl: null },
  reservedUntil: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};
describe("Marketplace routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.viewer.mockResolvedValue(null);
    mocks.browse.mockResolvedValue({
      success: true,
      data: [listing],
      nextCursor: null,
    });
    mocks.listing.mockResolvedValue({ success: true, data: listing });
  });
  it("shows the real gear feed and search without a signup wall", async () => {
    render(await MarketplacePage({ searchParams: Promise.resolve({}) }));
    expect(
      screen.getByRole("heading", { name: "Used gear", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Trail tent/ })).toHaveAttribute(
      "href",
      "/marketplace/listing",
    );
    expect(
      screen.getByRole("textbox", { name: "Search gear" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/create an account/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByText("Local pickup in Canada. Prices in CAD."),
    ).toBeInTheDocument();
  });
  it("shows an honest empty state with a way to clear category filters", async () => {
    mocks.browse.mockResolvedValue({
      success: true,
      data: [],
      nextCursor: null,
    });
    render(
      await MarketplacePage({
        searchParams: Promise.resolve({ category: "Shelter" }),
      }),
    );
    expect(
      screen.getByRole("heading", { name: "No matching gear" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "Clear filters" })[0],
    ).toHaveAttribute("href", "/marketplace");
    expect(screen.queryByText("Trail tent")).not.toBeInTheDocument();
  });
  it("keeps guest listing details public and checks no private reservations", async () => {
    render(await ListingPage({ params: Promise.resolve({ id: "listing" }) }));
    expect(
      screen.getByRole("heading", { name: "Trail tent", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sign in to reserve" }),
    ).toHaveAttribute("href", "/login?next=%2Fmarketplace%2Flisting");
    expect(mocks.ownReservation).not.toHaveBeenCalled();
  });
  it("gives each owned listing one management destination and preserves republishing", async () => {
    mocks.viewer.mockResolvedValue("seller");
    mocks.reservations.mockResolvedValue({ success: true, data: [] });
    mocks.ownListings.mockResolvedValue({
      success: true,
      data: [
        { ...listing, status: "WITHDRAWN", gearId: "gear", reservedBy: null },
      ],
    });
    render(await MyMarketplacePage());
    expect(
      screen.getByRole("link", { name: /Trail tent.*Republish item/ }),
    ).toHaveAttribute("href", "/dashboard/marketplace/new?gear=gear");
    expect(screen.getAllByRole("link", { name: /Trail tent/ })).toHaveLength(1);
  });
  it("prioritizes pickups and never offers to republish gear that was removed", async () => {
    mocks.viewer.mockResolvedValue("seller");
    mocks.reservations.mockResolvedValue({ success: true, data: [] });
    mocks.ownListings.mockResolvedValue({
      success: true,
      data: [
        {
          ...listing,
          id: "withdrawn",
          title: "Removed tent",
          status: "WITHDRAWN",
          gearId: null,
          reservedBy: null,
        },
        {
          ...listing,
          id: "available",
          title: "Available tent",
          gearId: "gear",
          reservedBy: null,
        },
        {
          ...listing,
          id: "reserved",
          title: "Reserved tent",
          status: "RESERVED",
          reservedUntil: new Date(Date.now() + 60000),
          gearId: "gear-2",
          reservedBy: { fullName: "Buyer" },
        },
      ],
    });
    render(await MyMarketplacePage());
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Reserved tent", "Available tent", "Removed tent"]);
    expect(
      screen.getByRole("link", { name: /Reserved tent.*Arrange pickup/ }),
    ).toHaveAttribute("href", "/marketplace/reserved");
    expect(
      screen.queryByRole("link", { name: /Removed tent/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Closet item removed")).toBeInTheDocument();
  });
});

it('keeps public browsing and offers account retry during authentication outage', async () => {
  mocks.viewer.mockRejectedValue(new Error('private provider failure'));
  mocks.browse.mockResolvedValue({ success: true, data: [listing], nextCursor: null });
  render(await MarketplacePage({ searchParams: Promise.resolve({}) }));
  expect(screen.getByRole('link', { name: /Trail tent/ })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Account options couldn’t load');
  expect(screen.queryByRole('link', { name: 'Sell an item' })).not.toBeInTheDocument();
});
it('keeps a public listing and disables actions while authentication is uncertain', async () => {
  mocks.viewer.mockRejectedValue(new Error('private provider failure'));
  mocks.listing.mockResolvedValue({ success: true, data: listing });
  render(await ListingPage({ params: Promise.resolve({ id: 'listing' }) }));
  expect(screen.getByRole('heading', { name: 'Trail tent' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Account options couldn’t load');
  expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/marketplace/listing');
});
it.each(['throws', 'fails'] as const)('keeps buyer actions unavailable until a reservation check that %s recovers', async (failure) => {
  const id = 'listing/with ?#';
  mocks.viewer.mockResolvedValue('buyer');
  mocks.listing.mockResolvedValue({ success: true, data: listing });
  mocks.ownReservation.mockResolvedValue({ success: true, data: null });
  if (failure === 'throws') {
    mocks.ownReservation.mockRejectedValueOnce(new Error('private provider failure'));
  } else {
    mocks.ownReservation.mockResolvedValueOnce({ success: false, data: null });
  }
  const { rerender } = render(await ListingPage({ params: Promise.resolve({ id }) }));
  expect(screen.getByRole('heading', { name: 'Trail tent' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('couldn’t check your reservation');
  expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/marketplace/listing%2Fwith%20%3F%23');
  expect(screen.queryByRole('button', { name: 'Reserve for 24 hours' })).not.toBeInTheDocument();

  rerender(await ListingPage({ params: Promise.resolve({ id }) }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reserve for 24 hours' })).toBeInTheDocument();
  expect(mocks.ownReservation).toHaveBeenLastCalledWith(id);
});


describe("Marketplace filter navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.viewer.mockResolvedValue(null);
    mocks.browse.mockResolvedValue({ success: true, data: [listing], nextCursor: "next-page" });
  });
  const filters = { q: "tent & stove", category: "Shelter", cursor: "current-page" };
  it("retries the same filtered page after a listing outage", async () => {
    mocks.browse.mockResolvedValue({ success: false, error: "Unavailable" });
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=current-page");
    expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute("href", "/marketplace");
  });
  it("preserves search and category when returning to newest or paging forward", async () => {
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Newest listings" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter");
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=next-page");
  });
  it("keeps the filtered page when retrying account options", async () => {
    mocks.viewer.mockRejectedValue(new Error("Unavailable"));
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=current-page");
  });
});


describe("Marketplace filter navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.viewer.mockResolvedValue(null);
    mocks.browse.mockResolvedValue({ success: true, data: [listing], nextCursor: "next-page" });
  });
  const filters = { q: "tent & stove", category: "Shelter", cursor: "current-page" };
  it("retries the same filtered page after a listing outage", async () => {
    mocks.browse.mockResolvedValue({ success: false, error: "Unavailable" });
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=current-page");
    expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute("href", "/marketplace");
  });
  it("preserves search and category when returning to newest or paging forward", async () => {
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Newest listings" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter");
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=next-page");
  });
  it("keeps the filtered page when retrying account options", async () => {
    mocks.viewer.mockRejectedValue(new Error("Unavailable"));
    render(await MarketplacePage({ searchParams: Promise.resolve(filters) }));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/marketplace?q=tent+%26+stove&category=Shelter&cursor=current-page");
  });
});
