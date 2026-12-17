import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SocialDashboardView } from "../SocialDashboardView";
const mocks = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("../UserSearch", () => ({
  UserSearch: () => <div>People search</div>,
}));
vi.mock("../FriendRequests", () => ({
  FriendRequests: () => <div>Received requests</div>,
}));
vi.mock("../SentRequests", () => ({
  SentRequests: () => <div>Sent requests</div>,
}));
beforeEach(() => vi.clearAllMocks());
it("writes the selected social view to its URL and restores it on reload", async () => {
  const props = {
    friends: [],
    requests: [],
    sentRequests: [],
    userId: "viewer",
  };
  const page = render(<SocialDashboardView {...props} />);
  await userEvent.click(screen.getByRole("button", { name: "Requests" }));
  expect(mocks.replace).toHaveBeenLastCalledWith(
    "/dashboard/social?view=requests",
    { scroll: false },
  );
  page.unmount();
  render(<SocialDashboardView {...props} initialView="requests" />);
  expect(screen.getByRole("button", { name: "Requests" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await userEvent.click(screen.getByRole("button", { name: "Find people" }));
  expect(mocks.replace).toHaveBeenLastCalledWith(
    "/dashboard/social?view=search",
    { scroll: false },
  );
  await userEvent.click(screen.getByRole("button", { name: "Closets" }));
  expect(mocks.replace).toHaveBeenLastCalledWith("/dashboard/social", {
    scroll: false,
  });
  await userEvent.click(screen.getByRole("button", { name: "Find a friend" }));
  expect(mocks.replace).toHaveBeenLastCalledWith(
    "/dashboard/social?view=search",
    { scroll: false },
  );
});
