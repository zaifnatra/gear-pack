import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TripImportPage from "@/app/dashboard/trips/import/page";
import DashboardError from "@/app/dashboard/error";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  context: vi.fn(),
  redirect: vi.fn((value: string) => {
    throw new Error(value);
  }),
}));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.auth }));
vi.mock("@/lib/services/tripPlans", () => ({
  getTripPlanContext: mocks.context,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
it("routes unavailable reviews to the existing retry boundary and retains source parameters", async () => {
  mocks.auth.mockResolvedValue("authenticated-actor");
  mocks.context.mockResolvedValue({
    success: false,
    code: "UNAVAILABLE",
    error: "Database private error",
  });
  await expect(
    TripImportPage({
      searchParams: Promise.resolve({ source: "source-trip" }),
    }),
  ).rejects.toThrow("Could not load your trip review.");
  expect(mocks.context).toHaveBeenCalledWith(
    "authenticated-actor",
    "source-trip",
    undefined,
  );
  const retry = vi.fn();
  render(<DashboardError reset={retry} />);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledTimes(1);
});
it("keeps deliberate access denials in the review panel", async () => {
  mocks.auth.mockResolvedValue("authenticated-actor");
  mocks.context.mockResolvedValue({
    success: false,
    code: "FORBIDDEN",
    error: "This trip is unavailable.",
  });
  render(
    await TripImportPage({
      searchParams: Promise.resolve({ kit: "kit-trip" }),
    }),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "This trip is unavailable.",
  );
  expect(screen.getByRole("link", { name: "Back to trips" })).toHaveAttribute(
    "href",
    "/dashboard/trips",
  );
});
it("retains the review destination across session loss without trusting a client actor", async () => {
  mocks.auth.mockResolvedValue(null);
  await expect(
    TripImportPage({
      searchParams: Promise.resolve({ source: "source-trip" }),
    }),
  ).rejects.toThrow("/login?next=");
  expect(mocks.redirect).toHaveBeenLastCalledWith(
    "/login?next=%2Fdashboard%2Ftrips%2Fimport%3Fsource%3Dsource-trip",
  );
});
