import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { FriendClosetView } from "../FriendClosetView";
const mocks = vi.hoisted(() => ({ page: vi.fn() }));
vi.mock("@/app/actions/gear", () => ({ getFriendClosetPage: mocks.page }));
vi.mock("@/components/safety/UserSafetyControls", () => ({
  UserSafetyControls: () => null,
}));
vi.mock("../ClosetTripPicker", () => ({
  ClosetTripPicker: ({ gearIds }: { gearIds: string[] }) => (
    <div>Selected IDs: {gearIds.join(",")}</div>
  ),
}));
const item = (id: string) => ({
  id,
  name: id,
  brand: null,
  weightGrams: 100,
  imageUrl: null,
  condition: "GOOD",
  category: { id: "gear", name: "Gear" },
  marketplaceStatus: null,
});
const props = {
  profile: {
    id: "friend",
    username: "friend",
    fullName: "Friend",
    avatarUrl: null,
  },
  viewerId: "viewer",
  items: [item("Tent")],
  nextCursor: "page2",
};
beforeEach(() => mocks.page.mockReset());
it("appends bounded pages, deduplicates and preserves selection across pages", async () => {
  mocks.page.mockResolvedValue({
    success: true,
    data: [item("Tent"), item("Stove")],
    nextCursor: null,
  });
  render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByLabelText("Select Stove");
  expect(screen.getAllByLabelText("Select Tent")).toHaveLength(1);
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
  await userEvent.click(screen.getByLabelText("Select Stove"));
  await userEvent.click(screen.getByRole("button", { name: "Add to a trip" }));
  expect(screen.getByText("Selected IDs: Tent,Stove")).toBeInTheDocument();
  expect(mocks.page).toHaveBeenCalledWith("friend", "page2");
});
it("keeps loaded selection on transient failure and retries the same cursor", async () => {
  mocks.page.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    success: true,
    data: [item("Stove")],
    nextCursor: null,
  });
  render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
  await userEvent.click(
    screen.getByRole("button", { name: "Try loading more gear again" }),
  );
  await screen.findByLabelText("Select Stove");
  expect(mocks.page.mock.calls).toEqual([
    ["friend", "page2"],
    ["friend", "page2"],
  ]);
});
it.each(["FORBIDDEN", "NOT_FOUND", "UNAUTHENTICATED"])(
  "clears private gear and selection on %s",
  async (code) => {
    mocks.page.mockResolvedValue({
      success: false,
      code,
      error: "This closet is unavailable.",
    });
    render(<FriendClosetView {...props} />);
    await userEvent.click(screen.getByLabelText("Select Tent"));
    await userEvent.click(
      screen.getByRole("button", { name: "Load more gear" }),
    );
    await screen.findByRole("alert");
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load more gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Plan a trip together" }),
    ).not.toBeInTheDocument();
  },
);
it("ignores the previous account page and clears its selection on account switch", async () => {
  let finish!: (value: unknown) => void;
  mocks.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  fireEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  page.rerender(<FriendClosetView {...props} viewerId="new-viewer" />);
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  await act(async () =>
    finish({
      success: true,
      data: [item("Old private gear")],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("Old private gear")).not.toBeInTheDocument();
});

it("does not append an old page after a fresh authorized snapshot arrives", async () => {
  let finish!: (value: unknown) => void;
  mocks.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const page = render(<FriendClosetView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Fresh gear")]}
      nextCursor="new-page"
    />,
  );
  await act(async () =>
    finish({
      success: true,
      data: [item("Old private gear")],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("Old private gear")).not.toBeInTheDocument();
  expect(screen.getByText("Fresh gear")).toBeInTheDocument();
});

it("allows the fresh snapshot to load while an old page hangs and ignores its finalizer", async () => {
  let oldFinish!: (value: unknown) => void;
  let newFinish!: (value: unknown) => void;
  mocks.page
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          oldFinish = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          newFinish = resolve;
        }),
    );
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Fresh gear")]}
      nextCursor="fresh-page"
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  expect(mocks.page).toHaveBeenCalledTimes(2);
  await act(async () =>
    oldFinish({ success: true, data: [item("Old gear")], nextCursor: null }),
  );
  expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();
  await act(async () =>
    newFinish({ success: true, data: [item("New gear")], nextCursor: null }),
  );
  expect(screen.getByText("New gear")).toBeInTheDocument();
  expect(screen.queryByText("Old gear")).not.toBeInTheDocument();
});
it("restores access for a fresh authorized snapshot without resurrecting old selection", async () => {
  mocks.page.mockResolvedValueOnce({
    success: false,
    code: "FORBIDDEN",
    error: "Unavailable",
  });
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByRole("alert");
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Tent")]}
      nextCursor="fresh-page"
    />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Load more gear" }),
  ).not.toBeDisabled();
  await userEvent.click(screen.getByLabelText("Select Tent"));
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
});
it("prunes removed or retired selected gear so readding it does not restore old choices", async () => {
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Add to a trip" }));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[{ ...item("Tent"), condition: "RETIRED" }]}
      nextCursor={null}
    />,
  );
  expect(screen.queryByText("Selected IDs: Tent")).not.toBeInTheDocument();
  page.rerender(
    <FriendClosetView {...props} items={[item("Tent")]} nextCursor={null} />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  await userEvent.click(screen.getByLabelText("Select Tent"));
  page.rerender(<FriendClosetView {...props} items={[]} nextCursor={null} />);
  page.rerender(
    <FriendClosetView {...props} items={[item("Tent")]} nextCursor={null} />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
});
