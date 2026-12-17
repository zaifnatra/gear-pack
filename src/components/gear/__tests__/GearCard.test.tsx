import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { GEAR_CARD_IMAGE_SIZES } from "@/lib/card-image-sizes";
import { GearCard } from "@/components/gear/GearCard";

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

vi.mock("@/lib/constants/category-images", () => ({
  getCategoryDefaultImage: () => "/placeholder.png",
}));

const mockItem = {
  id: "gear-1",
  name: "Big Agnes Copper Spur HV UL2",
  brand: "Big Agnes",
  weightGrams: 1060,
  imageUrl: null,
  condition: "GOOD",
  category: { id: "cat-1", name: "Shelter" },
};

describe("GearCard", () => {
  it("lets keyboard users edit and sell through separate controls", async () => {
    const onEdit = vi.fn();
    const onSell = vi.fn();
    render(<GearCard item={mockItem} onEdit={onEdit} onSell={onSell} />);
    const edit = screen.getByRole("button", { name: `Edit ${mockItem.name}` });
    edit.focus();
    await userEvent.keyboard("{Enter}");
    expect(onEdit).toHaveBeenCalledWith(mockItem);
    await userEvent.tab();
    expect(
      screen.getByRole("button", { name: "Sell this item" }),
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onSell).toHaveBeenCalledWith(mockItem);
    expect(onEdit).toHaveBeenCalledOnce();
  });
  it("labels category photos honestly and stops rendering a failed fallback", () => {
    const view = render(
      <GearCard item={{ ...mockItem, imageUrl: "/tent.jpg" }} />,
    );
    const photo = screen.getByRole("img", { name: mockItem.name });
    expect(photo).toHaveAttribute("sizes", GEAR_CARD_IMAGE_SIZES);
    expect(photo.getAttribute("srcset")).toContain("384w");
    fireEvent.error(photo);
    const example = screen.getByRole("img", { name: "Shelter example image" });
    expect(example).toHaveClass("object-contain");
    expect(screen.getByText("Category image")).toBeInTheDocument();
    fireEvent.error(example);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Photo unavailable")).toBeInTheDocument();
    view.rerender(
      <GearCard item={{ ...mockItem, imageUrl: "/new-tent.jpg" }} />,
    );
    expect(
      screen.getByRole("img", { name: mockItem.name }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Category image")).not.toBeInTheDocument();
  });

  it("renders name, brand, and category", () => {
    render(<GearCard item={mockItem} />);
    expect(
      screen.getByText("Big Agnes Copper Spur HV UL2"),
    ).toBeInTheDocument();
    expect(screen.getByText("Big Agnes")).toBeInTheDocument();
    expect(screen.getByText("Shelter")).toBeInTheDocument();
  });

  it("shows weight badge by default", () => {
    render(<GearCard item={mockItem} />);
    expect(screen.getByText("1060g")).toBeInTheDocument();
  });

  it("hides weight badge when showWeight is false", () => {
    render(<GearCard item={mockItem} showWeight={false} />);
    expect(screen.queryByText("1060g")).not.toBeInTheDocument();
  });

  it("calls onEdit with the item when clicked and not readOnly", () => {
    const onEdit = vi.fn();
    render(<GearCard item={mockItem} onEdit={onEdit} />);
    fireEvent.click(screen.getByText("Big Agnes Copper Spur HV UL2"));
    expect(onEdit).toHaveBeenCalledWith(mockItem);
  });

  it("does NOT call onEdit when readOnly is true", () => {
    const onEdit = vi.fn();
    render(<GearCard item={mockItem} onEdit={onEdit} readOnly />);
    fireEvent.click(screen.getByText("Big Agnes Copper Spur HV UL2"));
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("shows Unknown Brand when brand is null", () => {
    render(<GearCard item={{ ...mockItem, brand: null }} />);
    expect(screen.getByText("Unknown Brand")).toBeInTheDocument();
  });
  it("keeps selling separate from editing and hides it on readonly cards", () => {
    const onEdit = vi.fn();
    const onSell = vi.fn();
    const item = {
      id: "sell-gear",
      name: "Tent",
      brand: null,
      weightGrams: null,
      imageUrl: null,
      condition: "GOOD",
      category: null,
    };
    const { rerender } = render(
      <GearCard item={item} onEdit={onEdit} onSell={onSell} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Sell this item" }));
    expect(onSell).toHaveBeenCalledWith(item);
    expect(onEdit).not.toHaveBeenCalled();
    rerender(<GearCard item={item} onEdit={onEdit} onSell={onSell} readOnly />);
    expect(
      screen.queryByRole("button", { name: "Sell this item" }),
    ).not.toBeInTheDocument();
  });
});
