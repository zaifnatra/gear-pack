import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PublicAppShell } from "../PublicAppShell";
import { Sidebar } from "../Sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

it("keeps signed-in marketplace branding inside the real app", () => {
  render(
    <PublicAppShell active="Used gear" context="Used gear" signedIn>
      <p>Listings</p>
    </PublicAppShell>,
  );
  for (const brand of screen.getAllByRole("link", { name: "GearPack" }))
    expect(brand).toHaveAttribute("href", "/dashboard");
  const nav = within(
    screen.getByRole("navigation", { name: "Mobile app navigation" }),
  );
  expect(nav.getAllByRole("link")).toHaveLength(5);
  expect(nav.getByRole("link", { name: "Friends" })).toHaveAttribute(
    "href",
    "/dashboard/social",
  );
});

it("keeps unsigned marketplace branding and navigation inside the demo", () => {
  render(
    <PublicAppShell active="Used gear" context="Used gear">
      <p>Listings</p>
    </PublicAppShell>,
  );
  for (const brand of screen.getAllByRole("link", { name: "GearPack" }))
    expect(brand).toHaveAttribute("href", "/try");
  expect(
    within(
      screen.getByRole("navigation", { name: "Mobile app navigation" }),
    ).getByRole("link", { name: "Friends" }),
  ).toHaveAttribute("href", "/try?view=friends");
});

it("does not advertise the deferred assistant in the app shell", () => {
  render(<Sidebar />);
  expect(
    screen.queryByRole("link", { name: "AI Assistant" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Friends" })).toHaveAttribute(
    "href",
    "/dashboard/social",
  );
});
