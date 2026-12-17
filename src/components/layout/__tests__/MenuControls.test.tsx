import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationDropdown } from "@/components/layout/NotificationDropdown";
import { ProfileDropdown } from "@/components/layout/ProfileDropdown";

const mocks = vi.hoisted(() => ({
  notifications: vi.fn(),
  count: vi.fn(),
  read: vi.fn(),
  readAll: vi.fn(),
  signOut: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/app/actions/notifications", () => ({
  getNotifications: mocks.notifications,
  getNotificationInbox: async (userId: string, input?: { cursor?: string }) => {
    const [notes, count] = await Promise.all([
      mocks.notifications(userId, input),
      mocks.count(),
    ]);
    return {
      success: notes.success && count.success,
      data: notes.data || [],
      count: count.count || 0,
      nextCursor: notes.nextCursor || null,
      ...(notes.code ? { code: notes.code } : {}),
    };
  },
  getUnreadCount: mocks.count,
  markAsRead: mocks.read,
  markAllAsRead: mocks.readAll,
}));
vi.mock("@/app/actions/auth", () => ({ signOut: mocks.signOut }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
describe("header menu controls", () => {
  it("ignores a rejected mark-all request from the previous account", async () => {
    let reject!: (error: Error) => void;
    mocks.readAll.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    const view = render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await screen.findByText("Trip invitation");
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    view.rerender(<NotificationDropdown userId="other" />);
    await act(async () => reject(new Error("offline")));
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it.each(["UNAUTHENTICATED", "FORBIDDEN"])("clears private notifications immediately when a mutation returns %s", async code => {
    mocks.readAll.mockResolvedValueOnce({ success: false, code, error: "Access lost" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await screen.findByText("Trip invitation");
    // Keep the refresh pending to prove clearing comes from the mutation result.
    mocks.notifications.mockImplementationOnce(() => new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(screen.queryByText("Trip invitation")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });
  it("announces unread notifications in the trigger's accessible name", async () => {
    render(<NotificationDropdown userId="owner" />);
    expect(
      await screen.findByRole("button", { name: "Notifications, 1 unread" }),
    ).toBeInTheDocument();
  });
  it("restores profile trigger focus after Escape and recovers from a rejected signout", async () => {
    mocks.signOut.mockRejectedValueOnce(new Error("Offline"));
    render(
      <ProfileDropdown
        user={{ username: "alex", fullName: "Alex", avatarUrl: null }}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Open profile menu" });
    await userEvent.click(trigger);
    screen.getByRole("link", { name: "Settings" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(
      screen.queryByRole("link", { name: "Settings" }),
    ).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith(
        "Could not sign out. Please try again.",
      ),
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
  const note = {
    id: "note",
    userId: "owner",
    message: "Trip invitation",
    type: "TRIP_INVITE",
    link: "/dashboard/trips",
    isRead: false,
    createdAt: new Date(),
  };

  it("loads older notifications once, deduplicates, and retries the same cursor", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ success: true, data: [note, { ...note, id: "older", message: "Older notification", isRead: true }], nextCursor: null });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    expect(await screen.findByText("Could not load older notifications. Try again.")).toBeInTheDocument();
    expect(screen.getByText("Trip invitation")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load older notifications" }));
    expect(await screen.findByText("Older notification")).toBeInTheDocument();
    expect(screen.getAllByText("Trip invitation")).toHaveLength(1);
    expect(mocks.notifications.mock.calls.slice(1).map(call => call[1])).toEqual([{ cursor: "page" }, { cursor: "page" }]);
  });
  it("retains older history during polling but resets on inbox changes and reopening", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: true, data: [{ ...note, id: "older", message: "Older notification", isRead: true }], nextCursor: null });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    await screen.findByText("Older notification");
    const calls = mocks.notifications.mock.calls.length;
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(mocks.count.mock.calls.length).toBeGreaterThan(2));
    expect(mocks.notifications).toHaveBeenCalledTimes(calls);
    expect(screen.getByText("Older notification")).toBeInTheDocument();
    fireEvent(window, new Event("gearpack:inbox-changed"));
    await waitFor(() => expect(screen.queryByText("Older notification")).not.toBeInTheDocument());
    expect(mocks.notifications).toHaveBeenCalledTimes(calls + 1);
  });
  it("reloads the first page after an ordering cursor becomes stale", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: false, code: "CONFLICT" })
      .mockResolvedValueOnce({ success: true, data: [{ ...note, message: "Newest notification" }], nextCursor: "fresh" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    expect(await screen.findByText("Newest notification")).toBeInTheDocument();
    expect(screen.getByText("Notifications changed. Showing the latest page.")).toBeInTheDocument();
    expect(mocks.notifications.mock.calls[2][1]).toBeUndefined();
  });
  it("ignores older page completion after an account switch", async () => {
    let finish!: (value: unknown) => void;
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    view.rerender(<NotificationDropdown userId="other" />);
    await act(async () => { finish({ success: true, data: [{ ...note, message: "Old account notification" }], nextCursor: null }); });
    expect(screen.queryByText("Old account notification")).not.toBeInTheDocument();
  });
  it("clears paged private notifications on authorization denial", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: false, code: "FORBIDDEN" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    expect(screen.queryByText("Trip invitation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load older notifications" })).not.toBeInTheDocument();
  });

  it("fences a pending older page when mark-all changes notification ordering", async () => {
    let finish!: (value: unknown) => void;
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [{ ...note, link: null }], nextCursor: "page" })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const older = await screen.findByRole("button", { name: "Load older notifications" });
    act(() => { fireEvent.click(older); fireEvent.click(older); });
    expect(mocks.notifications).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark all read" })).not.toBeInTheDocument());
    await act(async () => { finish({ success: true, data: [{ ...note, id: "late", message: "Stale older page" }], nextCursor: null }); });
    expect(screen.queryByText("Stale older page")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load older notifications" })).not.toBeInTheDocument();
  });

  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("shows an error when history badge polling returns %s", async code => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: true, data: [{ ...note, id: "older", message: "Older private notice", isRead: true }], nextCursor: "next" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    await screen.findByText("Older private notice");
    mocks.count.mockResolvedValue({ success: false, code, count: 0 });
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load notifications.");
    expect(screen.queryByText("Older private notice")).not.toBeInTheDocument();
    expect(screen.queryByText("You’re all caught up.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load older notifications" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("reports a failed stale-cursor reload and retries the latest page", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: false, code: "CONFLICT" })
      .mockResolvedValueOnce({ success: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ success: true, data: [{ ...note, message: "Latest notification" }], nextCursor: null });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    expect(await screen.findByText("Notifications changed. Try again to load the latest page.")).toBeInTheDocument();
    expect(screen.queryByText("Notifications changed. Showing the latest page.")).not.toBeInTheDocument();
    expect(screen.getByText("Trip invitation")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Latest notification")).toBeInTheDocument();
    expect(mocks.notifications.mock.calls[3][1]).toBeUndefined();
  });
  it("shows unread-count failures during history polling and clears only that error on recovery", async () => {
    mocks.notifications.mockResolvedValueOnce({ success: true, data: [note], nextCursor: "page" })
      .mockResolvedValueOnce({ success: true, data: [{ ...note, id: "older", message: "Older notice" }], nextCursor: null });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Load older notifications" }));
    mocks.count.mockResolvedValueOnce({ success: false });
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not update the unread count.");
    expect(screen.getByText("Older notice")).toBeInTheDocument();
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    mocks.notifications.mockResolvedValueOnce({ success: false });
    fireEvent(window, new Event("gearpack:inbox-changed"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load notifications.");
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(mocks.count.mock.calls.length).toBeGreaterThan(5));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load notifications.");
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.notifications.mockResolvedValue({ success: true, data: [note] });
    mocks.count.mockResolvedValue({ success: true, count: 1 });
    mocks.read.mockResolvedValue({ success: true });
    mocks.readAll.mockImplementation(async () => {
      mocks.notifications.mockResolvedValue({
        success: true,
        data: [{ ...note, isRead: true }],
      });
      mocks.count.mockResolvedValue({ success: true, count: 0 });
      return { success: true };
    });
    mocks.signOut.mockResolvedValue({
      success: false,
      error: "Could not sign out",
    });
  });
  it("opens notifications and marks all read after backend success", async () => {
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /Mark all/i }),
    );
    await waitFor(() => expect(mocks.readAll).toHaveBeenCalledWith("owner"));
    expect(
      screen.queryByRole("button", { name: /Mark all/i }),
    ).not.toBeInTheDocument();
  });
  it("keeps notifications unread on a failed mark-all request", async () => {
    mocks.readAll.mockResolvedValue({ success: false, error: "Unavailable" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /Mark all/i }),
    );
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Unavailable"),
    );
    expect(screen.getByRole("button", { name: /Mark all/i })).toBeEnabled();
  });
  it.each(["control", "disabled blur", "other focus", "outside pointer", "closed"])("respects mark-all focus ownership after %s", async scenario => {
    let finish!: (result: { success: boolean }) => void;
    mocks.readAll.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<><button>Outside control</button><NotificationDropdown userId="owner" /></>);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const mark = await screen.findByRole("button", { name: "Mark all read" });
    mark.focus();
    await userEvent.keyboard("{Enter}");
    expect(mark).toBeDisabled();
    if (scenario === "disabled blur" || scenario === "outside pointer") {
      document.body.tabIndex = -1;
      document.body.focus();
      document.body.removeAttribute("tabindex");
    }
    if (scenario === "other focus") screen.getByRole("button", { name: "Outside control" }).focus();
    if (scenario === "outside pointer") fireEvent.pointerDown(document.body);
    if (scenario === "closed") {
      await userEvent.keyboard("{Escape}");
      screen.getByRole("button", { name: "Outside control" }).focus();
    }
    const priorFocus = document.activeElement;
    mocks.notifications.mockResolvedValue({ success: true, data: [{ ...note, isRead: true }] });
    mocks.count.mockResolvedValue({ success: true, count: 0 });
    await act(async () => finish({ success: true }));
    expect(screen.queryByRole("button", { name: "Mark all read" })).not.toBeInTheDocument();
    if (scenario === "control" || scenario === "disabled blur") {
      expect(screen.getByRole("button", { name: "Notifications" })).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("region", { name: "Notification inbox" })).not.toBeInTheDocument();
    } else expect(document.activeElement).toBe(priorFocus);
  });
  it("keeps a failed mark-all control focused and available for keyboard retry", async () => {
    mocks.readAll.mockResolvedValueOnce({ success: false, error: "Try again" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const mark = await screen.findByRole("button", { name: "Mark all read" });
    mark.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Try again"));
    expect(mark).toHaveFocus();
    expect(mark).toBeEnabled();
  });
  it("ignores mark-all focus restoration after switching notification accounts", async () => {
    let finish!: (result: { success: boolean }) => void;
    mocks.readAll.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<><button>Outside control</button><NotificationDropdown userId="owner" /></>);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const mark = await screen.findByRole("button", { name: "Mark all read" });
    mark.focus();
    await userEvent.keyboard("{Enter}");
    view.rerender(<><button>Outside control</button><NotificationDropdown userId="other" /></>);
    screen.getByRole("button", { name: "Outside control" }).focus();
    await act(async () => finish({ success: true }));
    expect(screen.getByRole("button", { name: "Outside control" })).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Notification inbox" })).not.toBeInTheDocument();
  });
  it("shows a pending individual read and re-enables other mutations after failure", async () => {
    const other = { ...note, id: "other", message: "Other notification", link: null };
    mocks.notifications.mockResolvedValue({ success: true, data: [{ ...note, link: null }, other], nextCursor: "page" });
    let finish!: (result: { success: boolean; error: string }) => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue({ success: true });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const first = await screen.findByRole("button", { name: /Trip invitation/ });
    await userEvent.click(first);
    expect(screen.getByRole("status")).toHaveTextContent("Marking notification read");
    const otherButton = screen.getByRole("button", { name: /Other notification/ });
    expect(otherButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mark all read" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load older notifications" })).toBeDisabled();
    fireEvent.click(first); fireEvent.click(otherButton);
    expect(mocks.read).toHaveBeenCalledTimes(1);
    await act(async () => finish({ success: false, error: "Try again" }));
    await waitFor(() => expect(otherButton).toBeEnabled());
    expect(mocks.error).toHaveBeenCalledWith("Try again");
    await userEvent.click(otherButton);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
    expect(mocks.read).toHaveBeenLastCalledWith("other");
  });

  it("marks an individual notification read and exposes its destination", async () => {
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    const link = await screen.findByRole("link", { name: /View/ });
    expect(link).toHaveAttribute("href", "/dashboard/trips");
    await userEvent.click(screen.getByText("Trip invitation"));
    await waitFor(() => expect(mocks.read).toHaveBeenCalledWith("note"));
  });
  it.each([
    "/marketplace/listing-123",
    "/dashboard/social/friend/closet",
    "/dashboard/trips/123?chat=open",
  ])("opens supported notification destination %s", async (link) => {
    mocks.notifications.mockResolvedValue({
      success: true,
      data: [{ ...note, link }],
    });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    expect(
      await screen.findByRole("link", { name: /Trip invitation/ }),
    ).toHaveAttribute("href", link);
  });
  it.each([
    "https://outside.example/dashboard",
    "//outside.example/dashboard",
    "/dashboard\\outside",
    "/dashboard-other",
    "/marketplace-other",
    "/marketplace/id/../../login",
    "/dashboard/../../login",
    "/marketplace/id%2F..",
    "/dashboard\nunsafe",
    "/dashboard/../profile",
  ])(
    "keeps unsafe or unsupported notification destination %s as a read-only action",
    async (link) => {
      mocks.notifications.mockResolvedValue({
        success: true,
        data: [{ ...note, link }],
      });
      render(<NotificationDropdown userId="owner" />);
      await userEvent.click(
        screen.getByRole("button", { name: /^Notifications/ }),
      );
      const action = await screen.findByRole("button", {
        name: /Trip invitation/,
      });
      expect(
        screen.queryByRole("link", { name: /Trip invitation/ }),
      ).not.toBeInTheDocument();
      await userEvent.click(action);
      await waitFor(() => expect(mocks.read).toHaveBeenCalledWith("note"));
    },
  );
  it("shows notification load failures instead of treating them as an empty inbox", async () => {
    mocks.notifications.mockResolvedValue({ success: false });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load notifications",
    );
  });
  it("opens profile links, closes with Escape, and reports sign-out failures", async () => {
    render(
      <ProfileDropdown
        user={{ username: "explorer", fullName: null, avatarUrl: null }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open profile menu" }),
    );
    expect(screen.getByRole("link", { name: "Your Profile" })).toHaveAttribute(
      "href",
      "/dashboard/profile",
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/dashboard/settings",
    );
    await userEvent.keyboard("{Escape}");
    expect(
      screen.queryByRole("button", { name: "Sign out" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Open profile menu" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Could not sign out"),
    );
  });
  it("supports keyboard notification navigation and Escape dismissal", async () => {
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    const note = await screen.findByRole("link", { name: /Trip invitation/ });
    note.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(mocks.read).toHaveBeenCalledWith("note"));
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await userEvent.keyboard("{Escape}");
    expect(
      screen.queryByRole("region", { name: "Notification inbox" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Notifications/ }),
    ).toHaveFocus();
  });
  it("does not request notification bodies before the inbox is opened", async () => {
    render(<NotificationDropdown userId="owner" />);
    await waitFor(() => expect(mocks.count).toHaveBeenCalled());
    expect(mocks.notifications).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await waitFor(() => expect(mocks.notifications).toHaveBeenCalled());
  });
  it("keeps unread status after an individual mark-read failure", async () => {
    mocks.read.mockResolvedValue({ success: false, error: "Try later" });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await userEvent.click(
      await screen.findByRole("link", { name: /Trip invitation/ }),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Try later"));
    expect(
      screen.getByRole("button", { name: /^Notifications/ }),
    ).toHaveTextContent("1");
  });
  it("discards an older polling response after a manual retry", async () => {
    let finishOld!: (value: unknown) => void;
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await screen.findByText("Trip invitation");
    mocks.notifications.mockResolvedValueOnce({ success: false });
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByRole("alert");
    mocks.notifications.mockReturnValueOnce(
      new Promise((resolve) => {
        finishOld = resolve;
      }),
    );
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(finishOld).toBeTruthy());
    mocks.notifications.mockResolvedValueOnce({
      success: true,
      data: [{ ...note, message: "Newest notification" }],
    });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Newest notification");
    await act(async () =>
      finishOld({
        success: true,
        data: [{ ...note, message: "Stale notification" }],
      }),
    );
    expect(screen.queryByText("Stale notification")).not.toBeInTheDocument();
    expect(screen.getByText("Newest notification")).toBeInTheDocument();
  });
  it("prevents polling and individual reads from racing a mark-all mutation", async () => {
    let finish!: (value: unknown) => void;
    mocks.readAll.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mocks.notifications.mockResolvedValue({
      success: true,
      data: [{ ...note, link: null }],
    });
    render(<NotificationDropdown userId="owner" />);
    await userEvent.click(
      screen.getByRole("button", { name: /^Notifications/ }),
    );
    await screen.findByText("Trip invitation");
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all read" }),
    );
    const calls = mocks.notifications.mock.calls.length;
    fireEvent(document, new Event("visibilitychange"));
    await userEvent.click(
      screen.getByRole("button", { name: /Trip invitation/ }),
    );
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.notifications).toHaveBeenCalledTimes(calls);
    mocks.notifications.mockResolvedValue({
      success: true,
      data: [{ ...note, link: null, isRead: true }],
    });
    mocks.count.mockResolvedValue({ success: true, count: 0 });
    await act(async () => finish({ success: true }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/· Read/)).toBeInTheDocument();
  });
  it.each(["UNAUTHENTICATED", "FORBIDDEN"])(
    "clears loaded notification bodies and badge after %s",
    async (code) => {
      render(<NotificationDropdown userId="owner" />);
      await userEvent.click(
        screen.getByRole("button", { name: /^Notifications/ }),
      );
      await screen.findByText("Trip invitation");
      mocks.notifications.mockResolvedValue({
        success: false,
        code,
      });
      fireEvent(document, new Event("visibilitychange"));
      await screen.findByRole("alert");
      expect(screen.queryByText("Trip invitation")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument();
    },
  );
});
