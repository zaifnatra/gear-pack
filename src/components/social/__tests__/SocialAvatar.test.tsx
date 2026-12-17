import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SocialAvatar } from "../SocialAvatar";

describe("SocialAvatar", () => {
  it.each([
    ["sm", 32, "32w", "64w"],
    ["md", 36, "48w", "96w"],
    ["lg", 40, "48w", "96w"],
    ["xl", 64, "64w", "128w"],
    ["2xl", 80, "96w", "256w"],
  ] as const)(
    "requests bounded image candidates for %s avatars",
    (size, width, first, second) => {
      render(<SocialAvatar src="/avatar.jpg" name="Jane Hiker" size={size} />);
      const photo = screen.getByRole("img", { name: "Jane Hiker" });
      expect(photo).toHaveAttribute("width", String(width));
      expect(photo).toHaveAttribute("height", String(width));
      expect(photo).toHaveAttribute("loading", "lazy");
      expect(photo).toHaveAttribute(
        "srcset",
        expect.stringContaining(`w=${first.slice(0, -1)}&q=75 1x`),
      );
      expect(photo).toHaveAttribute(
        "srcset",
        expect.stringContaining(`w=${second.slice(0, -1)}&q=75 2x`),
      );
    },
  );

  it("optimizes configured hosts and renders unknown external URLs directly", () => {
    const view = render(
      <SocialAvatar src="https://images.unsplash.com/avatar.jpg" name="Jane" />,
    );
    expect(
      screen.getByRole("img", { name: "Jane" }).getAttribute("src"),
    ).toContain("/_next/image?");
    const external = "https://other.example/avatar.jpg";
    view.rerender(<SocialAvatar src={external} name="Jane" />);
    const photo = screen.getByRole("img", { name: "Jane" });
    expect(photo).toHaveAttribute("src", external);
    expect(photo).not.toHaveAttribute("srcset");
    expect(photo).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("keeps initials and a fixed avatar slot on failure, then recovers for a replacement URL", () => {
    const view = render(
      <SocialAvatar src="/avatar.jpg" name="Jane Hiker" size="xl" />,
    );
    const photo = screen.getByRole("img", { name: "Jane Hiker" });
    const slot = photo.parentElement;
    expect(slot).toHaveClass("h-16", "w-16", "shrink-0");
    fireEvent.error(photo);
    expect(screen.getByRole("img", { name: "Jane Hiker" }).tagName).toBe("DIV");
    expect(screen.getByText("JH")).toBeInTheDocument();
    expect(slot).toHaveClass("h-16", "w-16");
    view.rerender(
      <SocialAvatar src="/replacement.jpg" name="Jane Hiker" size="xl" />,
    );
    expect(screen.getByRole("img", { name: "Jane Hiker" }).tagName).toBe("IMG");
    expect(
      screen.getByRole("img", { name: "Jane Hiker" }).getAttribute("src"),
    ).toContain("replacement.jpg");
  });

  it("provides a named group fallback after photo failure", () => {
    render(<SocialAvatar src="/group.jpg" name="Trail crew" isGroup />);
    fireEvent.error(screen.getByRole("img", { name: "Trail crew" }));
    expect(
      screen.getByRole("img", { name: "Trail crew" }).querySelector("svg"),
    ).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByText("TC")).not.toBeInTheDocument();
  });
});
