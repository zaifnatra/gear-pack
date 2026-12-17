import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ListingCard } from "../ListingCard";
import { LISTING_CARD_IMAGE_SIZES } from "@/lib/card-image-sizes";
import type { PublicListing } from "@/lib/services/marketplace";

const listing: PublicListing = {
  id: "tent",
  title: "Trail tent",
  description: "Two person tent",
  priceCents: 4500,
  currency: "CAD",
  pickupArea: "Toronto",
  imageUrl: "/tent.jpg",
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

describe("listing card photos", () => {
  it("offers small responsive image candidates while reserving a square", () => {
    render(<ListingCard listing={listing} />);
    const photo = screen.getByRole("img", { name: "Trail tent" });
    expect(photo).toHaveAttribute("sizes", LISTING_CARD_IMAGE_SIZES);
    expect(photo.getAttribute("srcset")).toContain("384w");
    expect(photo.parentElement).toHaveClass("aspect-square");
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/marketplace/tent",
    );
  });

  it("keeps the listing usable after an image fails and loads a replacement URL", () => {
    const view = render(<ListingCard listing={listing} />);
    fireEvent.error(screen.getByRole("img", { name: "Trail tent" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Photo unavailable")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/marketplace/tent",
    );
    expect(
      screen.getByRole("heading", { name: "Trail tent" }),
    ).toBeInTheDocument();
    view.rerender(
      <ListingCard listing={{ ...listing, imageUrl: "/replacement.jpg" }} />,
    );
    expect(screen.getByRole("img", { name: "Trail tent" })).toHaveAttribute(
      "src",
      expect.stringContaining("replacement.jpg"),
    );
    expect(screen.queryByText("Photo unavailable")).not.toBeInTheDocument();
  });

  it("distinguishes an absent photo from a broken one without inventing a product photo", () => {
    render(
      <ListingCard
        listing={{ ...listing, imageUrl: null, status: "RESERVED" }}
      />,
    );
    expect(screen.getByText("No photo yet")).toBeInTheDocument();
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
