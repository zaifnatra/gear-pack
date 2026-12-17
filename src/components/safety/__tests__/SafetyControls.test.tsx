import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReportButton, ReportDialog } from "../ReportDialog";
import { UserSafetyControls } from "../UserSafetyControls";
import { ModerationQueue } from "@/app/dashboard/moderation/ModerationQueue";
import ModerationPage from "@/app/dashboard/moderation/page";
import { BlockedUsersList } from "@/app/dashboard/settings/blocked/BlockedUsersList";
import BlockedUsersPage from "@/app/dashboard/settings/blocked/page";
import { FriendClosetView } from "@/components/social/FriendClosetView";

const mocks = vi.hoisted(() => ({
  report: vi.fn(),
  state: vi.fn(),
  block: vi.fn(),
  unblock: vi.fn(),
  update: vi.fn(),
  withdraw: vi.fn(),
  queue: vi.fn(),
  blocked: vi.fn(),
  actor: vi.fn(),
  moderator: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/moderation", () => ({
  createReport: mocks.report,
  getBlockState: mocks.state,
  blockUser: mocks.block,
  unblockUser: mocks.unblock,
  updateReportStatus: mocks.update,
  withdrawReportedListing: mocks.withdraw,
  getModerationReports: mocks.queue,
  getBlockedUsers: mocks.blocked,
}));
vi.mock("@/lib/action-auth", () => ({ getActionUserId: mocks.actor }));
vi.mock("@/lib/services/moderation", () => ({ isModerator: mocks.moderator }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  notFound: () => {
    throw new Error("not found");
  },
  redirect: (url: string) => {
    throw new Error(url);
  },
}));

describe("reports and user safety", () => {
  it("replaces stale blocking controls with refreshed server state", () => {
    const view = render(
      <UserSafetyControls userId="first" name="Alex" initialBlocked />,
    );
    expect(
      screen.getByRole("button", { name: "Unblock user" }),
    ).toBeInTheDocument();
    view.rerender(
      <UserSafetyControls userId="first" name="Alex" initialBlocked={false} />,
    );
    expect(screen.getByRole("button", { name: "Block user" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Unblock user" }),
    ).not.toBeInTheDocument();
  });
  it("closes a previous user's block confirmation when the target changes", async () => {
    const view = render(
      <UserSafetyControls userId="first" name="Alex" initialBlocked={false} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Block user" }));
    expect(
      screen.getByRole("dialog", { name: "Block Alex?" }),
    ).toBeInTheDocument();
    view.rerender(
      <UserSafetyControls userId="second" name="Sam" initialBlocked={false} />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.block).not.toHaveBeenCalled();
  });
  it("does not apply an old user's pending block result to the new target", async () => {
    let finish!: (value: { success: true }) => void;
    mocks.block.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const changed = vi.fn();
    const view = render(
      <UserSafetyControls
        userId="first"
        name="Alex"
        initialBlocked={false}
        onChanged={changed}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Block user" }));
    await userEvent.click(screen.getByRole("button", { name: "Block" }));
    view.rerender(
      <UserSafetyControls
        userId="second"
        name="Sam"
        initialBlocked={false}
        onChanged={changed}
      />,
    );
    await act(async () => finish({ success: true }));
    expect(changed).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Block user" })).toBeEnabled();
  });
  it("preserves a confirmed local block across unchanged server props", async () => {
    const props = { userId: "first", name: "Alex", initialBlocked: false };
    const view = render(<UserSafetyControls {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Block user" }));
    await userEvent.click(screen.getByRole("button", { name: "Block" }));
    expect(
      await screen.findByRole("button", { name: "Unblock user" }),
    ).toBeEnabled();
    view.rerender(<UserSafetyControls {...props} />);
    expect(screen.getByRole("button", { name: "Unblock user" })).toBeEnabled();
  });
  it("drops another target's report draft and requires reopening its report button", async () => {
    const view = render(
      <ReportButton
        targetType="MESSAGE"
        targetId="first"
        targetLabel="first message"
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Report" }));
    fireEvent.change(screen.getByLabelText("What happened?"), {
      target: { value: "First message issue" },
    });
    view.rerender(
      <ReportButton
        targetType="MESSAGE"
        targetId="second"
        targetLabel="second message"
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(screen.getByLabelText("What happened?")).toHaveValue("");
    expect(mocks.report).not.toHaveBeenCalled();
  });
  it("resets direct report drafts when the report target changes", () => {
    const view = render(
      <ReportDialog
        open
        onClose={vi.fn()}
        targetType="MESSAGE"
        targetId="first"
        targetLabel="first message"
      />,
    );
    fireEvent.change(screen.getByLabelText("What happened?"), {
      target: { value: "First message issue" },
    });
    view.rerender(
      <ReportDialog
        open
        onClose={vi.fn()}
        targetType="MESSAGE"
        targetId="second"
        targetLabel="second message"
      />,
    );
    expect(screen.getByLabelText("What happened?")).toHaveValue("");
    expect(
      screen.getByRole("dialog", { name: "Report second message" }),
    ).toBeInTheDocument();
  });
  it("does not show a previous report's success for a new target", async () => {
    const view = render(
      <ReportDialog
        open
        onClose={vi.fn()}
        targetType="MESSAGE"
        targetId="first"
        targetLabel="first message"
      />,
    );
    fireEvent.change(screen.getByLabelText("What happened?"), {
      target: { value: "Unwanted message" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("status")).toHaveTextContent("review queue");
    view.rerender(
      <ReportDialog
        open
        onClose={vi.fn()}
        targetType="MESSAGE"
        targetId="second"
        targetLabel="second message"
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Report second message" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("What happened?")).toHaveValue("");
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.report.mockResolvedValue({ success: true });
    mocks.state.mockResolvedValue({
      success: true,
      data: { blockedByYou: false, blockedByOther: false },
    });
    mocks.block.mockResolvedValue({ success: true });
    mocks.unblock.mockResolvedValue({ success: true });
  });
  it("preserves the report draft on failure and shows success only after confirmed retry", async () => {
    mocks.report.mockResolvedValueOnce({
      success: false,
      error: "Please try again later.",
    });
    render(
      <ReportButton
        targetType="MESSAGE"
        targetId="synthetic-message"
        targetLabel="this message"
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Report" }));
    fireEvent.change(screen.getByLabelText("What happened?"), {
      target: { value: "  Unwanted messages  " },
    });
    await userEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please try again later.",
    );
    expect(screen.getByLabelText("What happened?")).toHaveValue(
      "  Unwanted messages  ",
    );
    expect(screen.queryByText("Report sent")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("status")).toHaveTextContent("review queue");
    expect(mocks.report).toHaveBeenLastCalledWith({
      targetType: "MESSAGE",
      targetId: "synthetic-message",
      reason: "Unwanted messages",
    });
  });
  it("does not fetch collapsed options and lets an owner block then unblock after confirmation", async () => {
    render(<UserSafetyControls userId="synthetic-user" name="Alex" />);
    expect(mocks.state).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("Safety options"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Block user" })).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Block user" }));
    expect(
      screen.getByText(/Shared trip chats remain available/),
    ).toBeInTheDocument();
    expect(mocks.block).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Block" }));
    expect(
      await screen.findByRole("button", { name: "Unblock user" }),
    ).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Unblock user" }));
    await userEvent.click(screen.getByRole("button", { name: "Unblock" }));
    expect(
      await screen.findByRole("button", { name: "Block user" }),
    ).toBeEnabled();
    expect(mocks.block).toHaveBeenCalledWith("synthetic-user");
    expect(mocks.unblock).toHaveBeenCalledWith("synthetic-user");
  });
  it("keeps failed unblock recoverable without claiming the user is unblocked", async () => {
    mocks.unblock.mockResolvedValueOnce({
      success: false,
      error: "Connection failed.",
    });
    render(
      <UserSafetyControls userId="synthetic-user" name="Alex" initialBlocked />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Unblock user" }));
    await userEvent.click(screen.getByRole("button", { name: "Unblock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection failed.",
    );
    expect(
      screen.getByRole("button", { name: "Unblock user" }),
    ).toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Unblock" }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });
  it("ignores late blocking status from a previously displayed user", async () => {
    let finish!: (value: unknown) => void;
    mocks.state.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<UserSafetyControls userId="first" name="Alex" />);
    await userEvent.click(screen.getByText("Safety options"));
    await waitFor(() => expect(mocks.state).toHaveBeenCalledWith("first"));
    view.rerender(<UserSafetyControls userId="second" name="Sam" />);
    await userEvent.click(screen.getByText("Safety options"));
    await waitFor(() => expect(mocks.state).toHaveBeenCalledWith("second"));
    await act(async () =>
      finish({ success: true, data: { blockedByYou: true } }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Block user" })).toBeEnabled(),
    );
    expect(
      screen.queryByRole("button", { name: "Unblock user" }),
    ).not.toBeInTheDocument();
  });
  it("reports a friend's selected gear without changing ownership or the friends-first trip link", async () => {
    render(
      <FriendClosetView
        profile={{
          id: "synthetic-friend",
          username: "alex",
          fullName: "Alex",
          avatarUrl: null,
        }}
        items={[
          {
            id: "synthetic-tent",
            name: "Tent",
            brand: null,
            weightGrams: 1200,
            imageUrl: null,
            condition: "GOOD",
            category: null,
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Plan a trip together" }),
    ).toHaveAttribute(
      "href",
      "/dashboard/trips?create=true&friend=synthetic-friend",
    );
    await userEvent.click(screen.getByLabelText("Options for Tent"));
    await userEvent.click(screen.getByRole("button", { name: "Report gear" }));
    fireEvent.change(screen.getByLabelText("What happened?"), {
      target: { value: "Wrong photo" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(mocks.report).toHaveBeenCalledWith({
      targetType: "GEAR_ITEM",
      targetId: "synthetic-tent",
      reason: "Wrong photo",
    });
    expect(
      screen.queryByRole("button", { name: /Edit Tent|Sell this item/ }),
    ).not.toBeInTheDocument();
  });
});

describe("moderation queue and unblock destinations", () => {
  const report = {
    id: "synthetic-report",
    targetType: "MESSAGE",
    reason: "Unwanted messages",
    status: "OPEN" as const,
    createdAt: new Date(),
    preview: "Synthetic message",
    targetUrl: "//external.invalid",
    reporter: {
      id: "synthetic-reporter",
      username: "reporter",
      fullName: null,
      avatarUrl: null,
    },
  };
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.actor.mockResolvedValue("member");
    mocks.moderator.mockResolvedValue(false);
  });
  it("denies nonmoderators before querying report content", async () => {
    await expect(
      ModerationPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("not found");
    expect(mocks.queue).not.toHaveBeenCalled();
  });
  it("normalizes queue status and forwards opaque cursors only after moderator authorization", async () => {
    mocks.moderator.mockResolvedValue(true);
    mocks.queue.mockResolvedValue({
      success: true,
      data: [],
      nextCursor: null,
    });
    await ModerationPage({
      searchParams: Promise.resolve({
        status: "INVALID",
        cursor: "x".repeat(101),
      }),
    });
    expect(mocks.queue).toHaveBeenCalledWith("OPEN", "x".repeat(101));
  });
  it("shows a refresh link preserving queue status after cursor validation fails", async () => {
    mocks.moderator.mockResolvedValue(true);
    mocks.queue.mockResolvedValue({ success: false, code: "CONFLICT", error: "The review queue changed. Refresh to continue." });
    render(await ModerationPage({ searchParams: Promise.resolve({ status: "REVIEWED", cursor: "deleted-anchor" }) }));
    expect(mocks.queue).toHaveBeenCalledWith("REVIEWED", "deleted-anchor");
    expect(screen.getByRole("alert")).toHaveTextContent("The review queue changed");
    expect(screen.getByRole("link", { name: "Refresh queue" })).toHaveAttribute("href", "/dashboard/moderation?status=REVIEWED");
  });
  it("keeps report status unchanged on failure and excludes external target links", async () => {
    mocks.update
      .mockResolvedValueOnce({ success: false, error: "Not saved." })
      .mockResolvedValueOnce({ success: true });
    render(<ModerationQueue reports={[report]} status="OPEN" />);
    expect(
      screen.queryByRole("link", { name: "Open target" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark reviewed" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark reviewed" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Report reviewed.",
    );
    expect(mocks.update).toHaveBeenLastCalledWith(
      "synthetic-report",
      "REVIEWED",
    );
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears the whole queue after %s and ignores another pending row", async code => {
    let deny!: (value: unknown) => void;
    let finish!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(resolve => { deny = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<ModerationQueue actorId="moderator" reports={[report, { ...report, id: "other", preview: "Other private content" }]} status="OPEN" nextCursor="private-cursor" operationalCounts={{ failedAccountDeletions: 2, pendingAccountDeletions: 1 }} />);
    const buttons = screen.getAllByRole("button", { name: "Mark reviewed" });
    await userEvent.click(buttons[0]);
    await userEvent.click(buttons[1]);
    await act(async () => deny({ success: false, code }));
    expect(screen.getByRole("alert")).toHaveTextContent("Moderator access is unavailable");
    for (const text of ["Synthetic message", "Other private content", "Unwanted messages", /Reported by/, /Account cleanup/]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Next reports" })).not.toBeInTheDocument();
    await act(async () => finish({ success: true }));
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("ignores listing withdrawal after the moderator actor changes", async () => {
    let finish!: (value: unknown) => void;
    mocks.withdraw.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const listing = { ...report, targetType: "MARKETPLACE_LISTING", canWithdrawListing: true };
    const view = render(<ModerationQueue actorId="first" reports={[listing]} status="OPEN" />);
    await userEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
    view.rerender(<ModerationQueue actorId="second" reports={[listing]} status="OPEN" />);
    await act(async () => finish({ success: true }));
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove listing" })).toBeEnabled();
  });
  it.each(["switch", "unmount"])("ignores review completion after actor %s", async mode => {
    let finish!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<ModerationQueue actorId="first" reports={[report]} status="OPEN" />);
    await userEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    if (mode === "switch") view.rerender(<ModerationQueue actorId="second" reports={[{ ...report, preview: "New actor report" }]} status="OPEN" />);
    else view.unmount();
    await act(async () => finish({ success: true }));
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    if (mode === "switch") expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeEnabled();
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED"])("clears blocked identities and controls after %s", async code => {
    mocks.unblock.mockResolvedValueOnce({ success: false, code });
    render(<BlockedUsersList actorId="member" users={[{ id: "alex", username: "alex", fullName: "Private Alex" }, { id: "sam", username: "sam", fullName: "Private Sam" }]} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Unblock user" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Unblock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Blocked users are unavailable");
    expect(screen.queryByText("Private Alex")).not.toBeInTheDocument();
    expect(screen.queryByText("Private Sam")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("ignores pending unblocking when the blocked-list actor changes", async () => {
    let finish!: (value: unknown) => void;
    mocks.unblock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const users = [{ id: "alex", username: "alex", fullName: "Alex" }];
    const view = render(<BlockedUsersList actorId="first" users={users} />);
    await userEvent.click(screen.getByRole("button", { name: "Unblock user" }));
    await userEvent.click(screen.getByRole("button", { name: "Unblock" }));
    view.rerender(<BlockedUsersList actorId="second" users={users} />);
    await act(async () => finish({ success: true }));
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Unblock user" })).toBeEnabled();
  });
  it("provides owner-scoped unblock controls in settings and no guest data reads", async () => {
    mocks.blocked.mockResolvedValue({
      success: true,
      data: [{ id: "synthetic-user", username: "alex", fullName: "Alex" }],
    });
    render(await BlockedUsersPage());
    expect(
      screen.getByRole("button", { name: "Unblock user" }),
    ).toBeInTheDocument();
    mocks.actor.mockResolvedValue(null);
    mocks.blocked.mockClear();
    await expect(BlockedUsersPage()).rejects.toThrow("/login");
    expect(mocks.blocked).not.toHaveBeenCalled();
  });
  it("confirms listing removal and reservation cancellation before acting, retaining failure recovery", async () => {
    mocks.withdraw
      .mockResolvedValueOnce({
        success: false,
        error: "Listing changed. Try again.",
      })
      .mockResolvedValueOnce({ success: true });
    render(
      <ModerationQueue
        reports={[
          {
            ...report,
            targetType: "MARKETPLACE_LISTING",
            canWithdrawListing: true,
          },
        ]}
        status="OPEN"
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Remove listing" }),
    );
    expect(
      screen.getByText(/cancels its current reservation/),
    ).toBeInTheDocument();
    expect(mocks.withdraw).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm removal" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Listing changed.",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm removal" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Listing removed from the marketplace.",
    );
    expect(mocks.withdraw).toHaveBeenLastCalledWith("synthetic-report");
    expect(
      screen.queryByRole("button", { name: "Remove listing" }),
    ).not.toBeInTheDocument();
  });
  it("hides removal for sold, removed, and unknown listing status and shows cleanup counts only when needed", () => {
    const view = render(
      <ModerationQueue
        reports={[
          {
            ...report,
            targetType: "MARKETPLACE_LISTING",
            canWithdrawListing: false,
          },
        ]}
        status="OPEN"
        operationalCounts={{
          failedAccountDeletions: 0,
          pendingAccountDeletions: 0,
        }}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Remove listing" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Account cleanup/)).not.toBeInTheDocument();
    view.rerender(
      <ModerationQueue
        reports={[{ ...report, targetType: "MARKETPLACE_LISTING" }]}
        status="OPEN"
        operationalCounts={{
          failedAccountDeletions: 2,
          pendingAccountDeletions: 1,
        }}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Remove listing" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Account cleanup: 2 failed, 1 pending."),
    ).toBeInTheDocument();
  });
});
