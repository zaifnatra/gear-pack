import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { UserSearch } from "@/components/social/UserSearch";
import { act } from "@testing-library/react";
const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
const inbox = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/hooks/use-visible-polling", () => ({
  refreshInbox: inbox.refresh,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: navigation.refresh }),
}));

vi.mock("@/app/actions/social", () => ({
  searchUsers: vi.fn().mockResolvedValue({
    success: true,
    data: [
      {
        id: "user-2",
        username: "trailblazer",
        fullName: "Bob Trail",
        avatarUrl: null,
      },
    ],
  }),
  sendFriendRequest: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/components/ui/ImageUpload", () => ({
  ImageUpload: () => null,
}));

describe("UserSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the search input", () => {
    render(<UserSearch currentUserId="user-1" />);
    expect(
      screen.getByPlaceholderText("Search by name or username..."),
    ).toBeInTheDocument();
  });

  it("shows no results initially", () => {
    render(<UserSearch currentUserId="user-1" />);
    expect(screen.queryByText("Bob Trail")).not.toBeInTheDocument();
  });

  it("shows search results after typing 2+ characters", async () => {
    render(<UserSearch currentUserId="user-1" />);
    fireEvent.change(
      screen.getByPlaceholderText("Search by name or username..."),
      { target: { value: "bo" } },
    );
    expect(await screen.findByText("Bob Trail")).toBeInTheDocument();
    expect(screen.getByText("@trailblazer")).toBeInTheDocument();
  });

  it("clears results when query drops below 2 characters", async () => {
    render(<UserSearch currentUserId="user-1" />);
    const input = screen.getByPlaceholderText("Search by name or username...");

    fireEvent.change(input, { target: { value: "bo" } });
    await screen.findByText("Bob Trail");

    fireEvent.change(input, { target: { value: "b" } });
    await waitFor(() => {
      expect(screen.queryByText("Bob Trail")).not.toBeInTheDocument();
    });
  });

  it('calls sendFriendRequest and shows "Sent" label after clicking Add Friend', async () => {
    const { sendFriendRequest } = await import("@/app/actions/social");
    render(<UserSearch currentUserId="user-1" />);

    fireEvent.change(
      screen.getByPlaceholderText("Search by name or username..."),
      { target: { value: "bo" } },
    );

    const addBtn = await screen.findByText("Add Friend");
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(sendFriendRequest).toHaveBeenCalledWith("user-1", "user-2");
      expect(screen.getByText("Sent")).toBeInTheDocument();
      expect(navigation.refresh).toHaveBeenCalledTimes(1);
    });
  });
  it("removes old results while a new search is pending, preserves errors, and retries the same query", async () => {
    const { searchUsers } = await import("@/app/actions/social");
    const search = vi.mocked(searchUsers);
    render(<UserSearch currentUserId="user-1" />);
    const input = screen.getByLabelText("Search people");
    fireEvent.change(input, { target: { value: "bo" } });
    await screen.findByText("Bob Trail");
    let finish!: (value: Awaited<ReturnType<typeof searchUsers>>) => void;
    search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.change(input, { target: { value: "alex" } });
    expect(screen.queryByText("Bob Trail")).not.toBeInTheDocument();
    await act(async () =>
      finish({
        success: false,
        error: "Search failed.",
        data: undefined,
        code: "UNAVAILABLE",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Search failed.",
    );
    expect(input).toHaveValue("alex");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Bob Trail")).toBeInTheDocument();
    expect(search).toHaveBeenLastCalledWith("alex", "user-1");
  });
  it("shows an explicit empty result and does not label failed invitations as sent", async () => {
    const { searchUsers, sendFriendRequest } = await import(
      "@/app/actions/social"
    );
    vi.mocked(searchUsers).mockResolvedValueOnce({ success: true, data: [] });
    render(<UserSearch currentUserId="user-1" />);
    fireEvent.change(screen.getByLabelText("Search people"), {
      target: { value: "nobody" },
    });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("No people found"),
    );
    fireEvent.change(screen.getByLabelText("Search people"), {
      target: { value: "bo" },
    });
    await screen.findByText("Bob Trail");
    vi.mocked(sendFriendRequest).mockResolvedValueOnce({
      success: false,
      error: "Not sent.",
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Friend" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not sent.");
    expect(
      screen.queryByRole("button", { name: "Sent" }),
    ).not.toBeInTheDocument();
    expect(navigation.refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add Friend" }));
    expect(await screen.findByRole("button", { name: "Sent" })).toBeDisabled();
  });

  it.each(["success", "rejection"])(
    "discards a pending search %s after the account changes",
    async (outcome) => {
      const { searchUsers } = await import("@/app/actions/social");
      let finish!: (value: Awaited<ReturnType<typeof searchUsers>>) => void;
      let reject!: (reason: Error) => void;
      vi.mocked(searchUsers).mockImplementationOnce(
        () =>
          new Promise((resolve, fail) => {
            finish = resolve;
            reject = fail;
          }),
      );
      const { rerender } = render(<UserSearch currentUserId="user-1" />);
      fireEvent.change(screen.getByLabelText("Search people"), {
        target: { value: "old account" },
      });
      rerender(<UserSearch currentUserId="user-3" />);
      expect(screen.getByLabelText("Search people")).toHaveValue("");
      fireEvent.change(screen.getByLabelText("Search people"), {
        target: { value: "bo" },
      });
      await screen.findByText("Bob Trail");
      await act(async () => {
        if (outcome === "success") finish({ success: true, data: [] });
        else reject(new Error("Old account search failed."));
      });
      expect(screen.getByText("Bob Trail")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(searchUsers).toHaveBeenLastCalledWith("bo", "user-3");
    },
  );

  it.each([
    ["account change", "success"],
    ["account change", "failure"],
    ["account change", "rejection"],
    ["unmount", "success"],
    ["unmount", "failure"],
    ["unmount", "rejection"],
  ])("ignores a pending request after %s (%s)", async (departure, outcome) => {
    const { sendFriendRequest } = await import("@/app/actions/social");
    let finish!: (value: Awaited<ReturnType<typeof sendFriendRequest>>) => void;
    let reject!: (reason: Error) => void;
    vi.mocked(sendFriendRequest).mockImplementationOnce(
      () =>
        new Promise((resolve, fail) => {
          finish = resolve;
          reject = fail;
        }),
    );
    const { rerender, unmount } = render(<UserSearch currentUserId="user-1" />);
    fireEvent.change(screen.getByLabelText("Search people"), {
      target: { value: "bo" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Add Friend" }));
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    if (departure === "unmount") unmount();
    else {
      rerender(<UserSearch currentUserId="user-3" />);
      expect(screen.getByLabelText("Search people")).toHaveValue("");
      fireEvent.change(screen.getByLabelText("Search people"), {
        target: { value: "bo" },
      });
      await screen.findByText("Bob Trail");
    }
    await act(async () => {
      if (outcome === "rejection") reject(new Error("Old request rejected."));
      else
        finish(
          outcome === "success"
            ? { success: true }
            : { success: false, error: "Old request failed." },
        );
    });
    expect(navigation.refresh).not.toHaveBeenCalled();
    expect(inbox.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    if (departure === "account change") {
      expect(screen.getByRole("button", { name: "Add Friend" })).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: "Add Friend" }));
      expect(await screen.findByRole("button", { name: "Sent" })).toBeDisabled();
      expect(sendFriendRequest).toHaveBeenLastCalledWith("user-3", "user-2");
      expect(navigation.refresh).toHaveBeenCalledTimes(1);
      expect(inbox.refresh).toHaveBeenCalledTimes(1);
    }
  });
});
