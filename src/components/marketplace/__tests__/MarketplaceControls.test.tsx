import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListingControls } from "../ListingControls";
import { ListingForm, parseListingPrice } from "../ListingForm";
import type { PublicListing } from "@/lib/services/marketplace";
const mocks = vi.hoisted(() => ({
  reserve: vi.fn(),
  cancel: vi.fn(),
  sold: vi.fn(),
  withdraw: vi.fn(),
  chat: vi.fn(),
  create: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/app/actions/marketplace", () => ({
  reserveListing: mocks.reserve,
  cancelReservation: mocks.cancel,
  markSold: mocks.sold,
  withdrawListing: mocks.withdraw,
  openListingConversation: mocks.chat,
  createListing: mocks.create,
}));
const listing: PublicListing = {
  id: "listing",
  title: "Trail tent",
  description: "Good condition tent",
  priceCents: 4500,
  currency: "CAD",
  pickupArea: "Toronto",
  imageUrl: null,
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
const saleConfirmation = {
  buyerId: "buyer",
  reservedUntil: new Date(Date.now() + 60000).toISOString(),
  updatedAt: listing.updatedAt.toISOString(),
};
describe("Marketplace controls", () => {
  it.each(["reserve", "cancel", "chat", "sold", "withdraw"] as const)("clears private pickup controls after an unauthenticated %s", async action => {
    mocks[action].mockResolvedValueOnce({ success: false, code: "UNAUTHENTICATED", error: "Sign in again" });
    const held = { ...listing, status: "RESERVED" as const, reservedUntil: new Date(Date.now() + 60000) };
    render(<><h1>Public trail tent</h1><ListingControls listing={action === "reserve" ? listing : held} viewerId={action === "sold" || action === "withdraw" ? "seller" : "buyer"} reservation={action === "cancel" || action === "chat" ? { conversationId: "private-chat", reservedUntil: held.reservedUntil } : null} saleConfirmation={saleConfirmation} /></>);
    if (action === "sold" || action === "withdraw") {
      await userEvent.click(screen.getByRole("button", { name: action === "sold" ? "Mark as sold" : "Withdraw listing" }));
      await userEvent.click(screen.getByRole("button", { name: action === "sold" ? "Confirm sold" : "Confirm withdrawal" }));
    } else await userEvent.click(screen.getByRole("button", { name: action === "reserve" ? "Reserve for 24 hours" : action === "cancel" ? "Cancel reservation" : "Message seller" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in again");
    expect(screen.getByRole("heading", { name: "Public trail tent" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in to continue" })).toHaveAttribute("href", "/login?next=%2Fmarketplace%2Flisting");
    expect(screen.queryByText("Reserved for you.")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Confirm listing change" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Message seller|Confirm sold|Confirm withdrawal|Cancel reservation/ })).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
  it("clears only private pickup context after a forbidden chat", async () => {
    mocks.chat.mockResolvedValueOnce({ success: false, code: "FORBIDDEN", error: "Pickup unavailable" });
    render(<><h1>Public trail tent</h1><ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 60000) }} viewerId="buyer" reservation={{ conversationId: "private-chat", reservedUntil: new Date(Date.now() + 60000) }} /></>);
    await userEvent.click(screen.getByRole("button", { name: "Message seller" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pickup unavailable");
    expect(screen.getByRole("heading", { name: "Public trail tent" })).toBeInTheDocument();
    expect(screen.queryByText("Reserved for you.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in to continue" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refresh pickup status" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });
  it("preserves seller confirmation after temporary unavailability", async () => {
    mocks.sold.mockResolvedValueOnce({ success: false, code: "UNAVAILABLE", error: "Try again" });
    render(<ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 60000) }} viewerId="seller" saleConfirmation={saleConfirmation} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm sold" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(screen.getByRole("button", { name: "Confirm sold" })).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("lets the actual reservation owner recover a missing conversation", async () => {
    render(
      <ListingControls
        listing={{
          ...listing,
          status: "RESERVED",
          reservedUntil: new Date(Date.now() + 60000),
        }}
        viewerId="buyer"
        reservation={{
          conversationId: null,
          reservedUntil: new Date(Date.now() + 60000),
        }}
      />,
    );
    expect(screen.getByText("Reserved for you.")).toBeInTheDocument();
    expect(
      screen.queryByText("Someone has reserved this item."),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Message seller" }),
    );
    expect(mocks.chat).toHaveBeenCalledWith("listing", "buyer");
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/messages?id=chat");
  });
  it("closes a seller's sale confirmation when the hold expires", async () => {
    vi.useFakeTimers();
    try {
      render(
        <ListingControls
          listing={{
            ...listing,
            status: "RESERVED",
            reservedUntil: new Date(Date.now() + 1000),
          }}
          viewerId="seller"
          saleConfirmation={saleConfirmation}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
      expect(
        screen.getByRole("button", { name: "Confirm sold" }),
      ).toBeInTheDocument();
      await act(async () => vi.advanceTimersByTime(1001));
      expect(
        screen.queryByRole("button", { name: "Confirm sold" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Your listing is live" }),
      ).toBeInTheDocument();
      expect(mocks.sold).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("ignores a chat response after the listing and viewer have changed", async () => {
    let finish!: (result: { success: true; conversationId: string }) => void;
    mocks.chat.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="buyer"
        reservation={{ conversationId: "chat", reservedUntil: null }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Message seller" }),
    );
    view.rerender(
      <ListingControls
        listing={{ ...listing, id: "other-listing" }}
        viewerId="outsider"
      />,
    );
    await act(async () =>
      finish({ success: true, conversationId: "private-chat" }),
    );
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    ).toBeEnabled();
  });
  it("shows the next pickup action and hold deadline only for the actual participants", () => {
    render(
      <ListingControls
        listing={{
          ...listing,
          status: "RESERVED",
          reservedUntil: new Date(Date.now() + 60000),
        }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Arrange pickup" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Confirm a time and place in chat. Mark sold after the handoff.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Held until/)).toBeInTheDocument();
  });
  it("uses refreshed reservation status instead of retaining a stale reserve button", () => {
    const view = render(<ListingControls listing={listing} viewerId="buyer" />);
    view.rerender(
      <ListingControls
        listing={{
          ...listing,
          status: "RESERVED",
          reservedUntil: new Date(Date.now() + 60000),
        }}
        viewerId="buyer"
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Reserve for 24 hours" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Someone has reserved this item."),
    ).toBeInTheDocument();
  });
  it("drops expired buyer chat controls when refreshed server data releases the reservation", () => {
    const view = render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="buyer"
        reservation={{ conversationId: "old-chat", reservedUntil: null }}
      />,
    );
    view.rerender(
      <ListingControls listing={listing} viewerId="buyer" reservation={null} />,
    );
    expect(
      screen.queryByRole("button", { name: "Message seller" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    ).toBeInTheDocument();
  });
  it("clears a seller's stale confirmation when another session marks the listing sold", async () => {
    const view = render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    view.rerender(
      <ListingControls
        listing={{ ...listing, status: "SOLD" }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Confirm sold" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("This item is sold and cannot be reserved."),
    ).toBeInTheDocument();
  });
  it("retains a successful local reservation through an unchanged server snapshot", async () => {
    mocks.reserve.mockResolvedValue({
      success: true,
      data: {
        listing: { ...listing, status: "RESERVED" },
        conversationId: "chat",
      },
    });
    const view = render(<ListingControls listing={listing} viewerId="buyer" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    );
    expect(
      await screen.findByRole("button", { name: "Message seller" }),
    ).toBeInTheDocument();
    view.rerender(
      <ListingControls listing={{ ...listing }} viewerId="buyer" />,
    );
    expect(
      screen.getByRole("button", { name: "Message seller" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reserve for 24 hours" }),
    ).not.toBeInTheDocument();
  });
  it("removes private reservation controls when the signed-in viewer changes", () => {
    const reserved = { ...listing, status: "RESERVED" as const };
    const view = render(
      <ListingControls
        listing={reserved}
        viewerId="buyer"
        reservation={{ conversationId: "private-chat", reservedUntil: null }}
      />,
    );
    view.rerender(
      <ListingControls
        listing={reserved}
        viewerId="outsider"
        reservation={null}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Message seller" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Someone has reserved this item."),
    ).toBeInTheDocument();
  });
  it("expires an owned reservation without retaining message/cancel controls", async () => {
    vi.useFakeTimers();
    try {
      render(
        <ListingControls
          listing={{
            ...listing,
            status: "RESERVED",
            reservedUntil: new Date(Date.now() + 1000),
          }}
          viewerId="buyer"
          reservation={{
            conversationId: "chat",
            reservedUntil: new Date(Date.now() + 1000),
          }}
        />,
      );
      expect(
        screen.getByRole("button", { name: "Message seller" }),
      ).toBeInTheDocument();
      await act(async () => vi.advanceTimersByTime(1001));
      expect(
        screen.getByRole("button", { name: "Reserve for 24 hours" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Cancel reservation" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Reserved for you.")).not.toBeInTheDocument();
      expect(mocks.refresh).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it.each(["buyer", "seller"] as const)("honors a late %s session denial after reservation expiry", async actor => {
    vi.useFakeTimers();
    try {
      let finish!: (result: { success: boolean; code: string; error: string }) => void;
      (actor === "buyer" ? mocks.cancel : mocks.sold).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      render(<ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 1000) }} viewerId={actor} reservation={actor === "buyer" ? { conversationId: "chat", reservedUntil: new Date(Date.now() + 1000) } : null} saleConfirmation={saleConfirmation} />);
      if (actor === "buyer") fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
      else {
        fireEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
        fireEvent.click(screen.getByRole("button", { name: "Confirm sold" }));
      }
      await act(async () => vi.advanceTimersByTime(1001));
      await act(async () => finish({ success: false, code: "UNAUTHENTICATED", error: "Sign in again" }));
      expect(screen.getByRole("alert")).toHaveTextContent("Sign in again");
      expect(screen.getByRole("link", { name: "Sign in to continue" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Reserve for 24 hours|Withdraw listing|Confirm sold/ })).not.toBeInTheDocument();
      expect(mocks.refresh).toHaveBeenCalledTimes(2);
      expect(mocks.push).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it("ignores an old actor's explicit denial after switching listing and viewer", async () => {
    let finish!: (result: { success: boolean; code: string; error: string }) => void;
    mocks.chat.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<ListingControls listing={{ ...listing, status: "RESERVED" }} viewerId="buyer" reservation={{ conversationId: "chat", reservedUntil: null }} />);
    await userEvent.click(screen.getByRole("button", { name: "Message seller" }));
    view.rerender(<ListingControls listing={{ ...listing, id: "new-listing" }} viewerId="new-buyer" />);
    await act(async () => finish({ success: false, code: "UNAUTHENTICATED", error: "Old sign in required" }));
    expect(screen.getByRole("button", { name: "Reserve for 24 hours" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in to continue" })).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("ignores a pickup chat response after the reservation expires", async () => {
    vi.useFakeTimers();
    try {
      let finish!: (value: { success: boolean; conversationId: string }) => void;
      mocks.chat.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      render(<ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 1000) }} viewerId="seller" saleConfirmation={saleConfirmation} />);
      fireEvent.click(screen.getByRole("button", { name: "Message buyer" }));
      await act(async () => vi.advanceTimersByTime(1001));
      expect(screen.getByRole("heading", { name: "Your listing is live" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Message buyer" })).not.toBeInTheDocument();
      await act(async () => { finish({ success: true, conversationId: "old-buyer-chat" }); });
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Withdraw listing" })).toBeEnabled();
    } finally { vi.useRealTimers(); }
  });
  it("ignores an expired cancellation conflict and permits a fresh reservation", async () => {
    vi.useFakeTimers();
    try {
      let finish!: (value: { success: boolean; code: string; error: string }) => void;
      mocks.cancel.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      render(<ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 1000) }} viewerId="buyer" reservation={{ conversationId: "chat", reservedUntil: new Date(Date.now() + 1000) }} />);
      fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
      await act(async () => vi.advanceTimersByTime(1001));
      expect(screen.getByRole("button", { name: "Reserving…" })).toBeDisabled();
      await act(async () => { finish({ success: false, code: "CONFLICT", error: "Old reservation changed" }); });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
      mocks.reserve.mockResolvedValueOnce({ success: true, data: { listing: { status: "RESERVED", reservedUntil: new Date(Date.now() + 60000) } } });
      fireEvent.click(screen.getByRole("button", { name: "Reserve for 24 hours" }));
      await act(async () => {});
      expect(screen.getByText("Reserved for you.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel reservation" })).toBeEnabled();
      expect(mocks.reserve).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.reserve.mockResolvedValue({
      success: false,
      error: "Already reserved",
    });
    mocks.chat.mockResolvedValue({ success: true, conversationId: "chat" });
  });
  it("lets guests see the item and sign in only to reserve", () => {
    render(<ListingControls listing={listing} viewerId={null} />);
    expect(
      screen.getByRole("link", { name: "Sign in to reserve" }),
    ).toHaveAttribute("href", "/login?next=%2Fmarketplace%2Flisting");
    expect(
      screen.queryByRole("button", { name: /Withdraw/ }),
    ).not.toBeInTheDocument();
  });
  it("keeps reserve available and reports backend failure", async () => {
    render(<ListingControls listing={listing} viewerId="buyer" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Already reserved",
    );
    expect(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    ).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Message seller" }),
    ).not.toBeInTheDocument();
  });
  it("reveals a private conversation after a successful reservation", async () => {
    mocks.reserve.mockResolvedValue({
      success: true,
      data: {
        listing: { ...listing, status: "RESERVED" },
        conversationId: "chat",
      },
    });
    render(<ListingControls listing={listing} viewerId="buyer" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Message seller" }),
    );
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/messages?id=chat"),
    );
    expect(
      screen.queryByRole("button", { name: "Reserve for 24 hours" }),
    ).not.toBeInTheDocument();
  });
  it("does not expose another buyer’s reservation controls", () => {
    render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="outsider"
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/Someone has reserved/)).toBeInTheDocument();
  });
  it("requires seller confirmation before withdrawing and preserves listing on failure", async () => {
    mocks.withdraw.mockResolvedValue({ success: false, error: "Try again" });
    render(
      <ListingControls
        listing={listing}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Withdraw listing" }),
    );
    expect(mocks.withdraw).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm withdrawal" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(
      screen.getByRole("button", { name: "Confirm withdrawal" }),
    ).toBeEnabled();
  });
  it("recovers a lost cancellation response by replacing stale controls on conflict", async () => {
    mocks.cancel.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({ success: false, code: "CONFLICT", error: "The reservation changed." });
    const props = { listing: { ...listing, status: "RESERVED" as const }, viewerId: "buyer", reservation: { conversationId: "chat", reservedUntil: new Date(Date.now() + 60000) } };
    const page = render(<ListingControls {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection interrupted");
    expect(screen.getByRole("button", { name: "Cancel reservation" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    expect(await screen.findByRole("button", { name: "Refresh pickup status" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Cancel reservation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Message seller" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reserve for 24 hours" })).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalled();
    page.rerender(<ListingControls listing={listing} viewerId="buyer" reservation={null} />);
    expect(screen.getByRole("button", { name: "Reserve for 24 hours" })).toBeEnabled();
  });

  it("releases the buyer reservation only after successful cancellation", async () => {
    mocks.cancel
      .mockResolvedValueOnce({ success: false, error: "Try later" })
      .mockResolvedValueOnce({ success: true });
    render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="buyer"
        reservation={{
          conversationId: "chat",
          reservedUntil: new Date(Date.now() + 60000),
        }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel reservation" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later");
    expect(
      screen.getByRole("button", { name: "Message seller" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel reservation" }),
    );
    expect(
      await screen.findByRole("button", { name: "Reserve for 24 hours" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Message seller" }),
    ).not.toBeInTheDocument();
  });
  it("marks sold only after the reserved item handoff is confirmed", async () => {
    mocks.sold.mockResolvedValue({ success: true });
    render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    expect(mocks.sold).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Confirm sold" }));
    await waitFor(() =>
      expect(mocks.sold).toHaveBeenCalledWith(
        "listing",
        saleConfirmation,
        "seller",
      ),
    );
    expect(
      screen.queryByRole("button", { name: "Mark as sold" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("This item is sold and cannot be reserved."),
    ).toBeInTheDocument();
  });

  it("explains a missing seller snapshot and refreshes before confirming a sale", async () => {
    const held = { ...listing, status: "RESERVED" as const, reservedUntil: new Date(Date.now() + 60000) };
    const view = render(<ListingControls listing={held} viewerId="seller" />);
    expect(screen.getByRole("button", { name: "Mark as sold" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Refresh pickup status before marking this item sold.");
    await userEvent.click(screen.getByRole("button", { name: "Refresh pickup status" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.sold).not.toHaveBeenCalled();
    view.rerender(<ListingControls listing={held} viewerId="seller" saleConfirmation={saleConfirmation} />);
    expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as sold" })).toBeEnabled();
  });
  it("blocks a stale sale confirmation after conflict until a fresh reservation snapshot arrives", async () => {
    mocks.sold.mockResolvedValueOnce({ success: false, code: "CONFLICT", error: "Reservation changed" });
    const held = { ...listing, status: "RESERVED" as const, reservedUntil: new Date(Date.now() + 60000) };
    const view = render(<ListingControls listing={held} viewerId="seller" saleConfirmation={saleConfirmation} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm sold" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Reservation changed");
    expect(screen.queryByRole("button", { name: "Confirm sold" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as sold" })).toBeDisabled();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Refresh pickup status" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
    view.rerender(<ListingControls listing={{ ...held }} viewerId="seller" saleConfirmation={{ ...saleConfirmation }} />);
    expect(screen.getByRole("button", { name: "Mark as sold" })).toBeDisabled();
    expect(mocks.sold).toHaveBeenCalledTimes(1);
    view.rerender(<ListingControls listing={held} viewerId="seller" saleConfirmation={{ ...saleConfirmation, updatedAt: new Date(Date.now() + 1000).toISOString() }} />);
    expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as sold" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    expect(screen.getByRole("button", { name: "Confirm sold" })).toBeEnabled();
    expect(mocks.sold).toHaveBeenCalledTimes(1);
  });
  it("retains sale confirmation for retry after a transient failure", async () => {
    mocks.sold.mockResolvedValueOnce({ success: false, code: "UNAVAILABLE", error: "Try again" });
    render(<ListingControls listing={{ ...listing, status: "RESERVED" }} viewerId="seller" saleConfirmation={saleConfirmation} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm sold" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(screen.getByRole("button", { name: "Confirm sold" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("removes the seller snapshot retry when the reservation expires", async () => {
    vi.useFakeTimers();
    try {
      render(<ListingControls listing={{ ...listing, status: "RESERVED", reservedUntil: new Date(Date.now() + 1000) }} viewerId="seller" />);
      expect(screen.getByRole("button", { name: "Refresh pickup status" })).toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(1001); });
      expect(screen.getByRole("heading", { name: "Your listing is live" })).toBeInTheDocument();
      expect(screen.queryByText("Refresh pickup status before marking this item sold.")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });
  it("does not show a seller snapshot retry for an expired reservation projected as active", () => {
    render(<ListingControls listing={{ ...listing, reservedUntil: new Date(Date.now() - 1000) }} viewerId="seller" />);
    expect(screen.queryByRole("button", { name: "Refresh pickup status" })).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("clears confirmation when the seller reservation snapshot changes", async () => {
    const view = render(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mark as sold" }));
    view.rerender(
      <ListingControls
        listing={{ ...listing, status: "RESERVED" }}
        viewerId="seller"
        saleConfirmation={{ ...saleConfirmation, buyerId: "new-buyer" }}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Confirm sold" }),
    ).not.toBeInTheDocument();
    expect(mocks.sold).not.toHaveBeenCalled();
  });
  it("returns to owned listings after withdrawal", async () => {
    mocks.withdraw.mockResolvedValue({ success: true });
    render(
      <ListingControls
        listing={listing}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Withdraw listing" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm withdrawal" }),
    );
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/marketplace"),
    );
  });
  it("prevents duplicate reservations while the request is pending", async () => {
    let finish!: (result: { success: false; error: string }) => void;
    mocks.reserve.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<ListingControls listing={listing} viewerId="buyer" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reserve for 24 hours" }),
    );
    expect(screen.getByRole("button", { name: "Reserving…" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Reserving…" }));
    expect(mocks.reserve).toHaveBeenCalledTimes(1);
    finish({ success: false, error: "Try later" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later");
  });
  it("offers no mutations for sold items", () => {
    render(
      <ListingControls
        listing={{ ...listing, status: "SOLD" }}
        viewerId="seller"
        saleConfirmation={saleConfirmation}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("parses cents exactly and rejects ambiguous input", () => {
    expect(parseListingPrice("12.34")).toBe(1234);
    expect(parseListingPrice("12.3")).toBe(1230);
    expect(parseListingPrice("1e2")).toBeNull();
    expect(parseListingPrice("-5")).toBeNull();
    expect(parseListingPrice("5.555")).toBeNull();
    expect(parseListingPrice("0")).toBe(0);
  });
  it("publishes a closet snapshot without copying private notes", async () => {
    mocks.create.mockResolvedValue({ success: true, data: listing });
    const item = {
      id: "gear",
      name: "Trail tent",
      brand: null,
      imageUrl: null,
      weightGrams: null,
      condition: "GOOD",
      category: null,
      notes: "Private home address",
    };
    render(
      <ListingForm actorId="seller" items={[item]} initialGearId="gear" />,
    );
    expect(screen.queryByLabelText("Currency")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Description")).toHaveValue("");
    await userEvent.type(
      screen.getByLabelText("Description"),
      "Good condition tent",
    );
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45.10");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(
      screen.getByRole("button", { name: "Publish listing" }),
    );
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        {
          gearId: "gear",
          title: "Trail tent",
          description: "Good condition tent",
          priceCents: 4510,
          currency: "CAD",
          pickupArea: "Toronto",
        },
        "seller",
      ),
    );
    expect(mocks.push).toHaveBeenCalledWith("/marketplace/listing");
  });
  it("retains form values when publishing fails", async () => {
    mocks.create.mockResolvedValue({ success: false, error: "Already listed" });
    render(
      <ListingForm
        actorId="seller"
        items={[
          {
            id: "gear",
            name: "Tent",
            brand: null,
            imageUrl: null,
            weightGrams: null,
            condition: "GOOD",
            category: null,
          },
        ]}
        initialGearId="gear"
      />,
    );
    await userEvent.type(
      screen.getByLabelText("Description"),
      "Good condition tent",
    );
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(
      screen.getByRole("button", { name: "Publish listing" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Already listed",
    );
    expect(screen.getByLabelText("Description")).toHaveValue(
      "Good condition tent",
    );
    expect(
      screen.getByRole("button", { name: "Publish listing" }),
    ).toBeEnabled();
  });
  it("does not navigate back to a listing after leaving a pending publication", async () => {
    let finish!: (result: { success: true; data: PublicListing }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(
      <ListingForm
        actorId="seller"
        items={[
          {
            id: "gear",
            name: "Tent",
            brand: null,
            imageUrl: null,
            weightGrams: null,
            condition: "GOOD",
            category: null,
          },
        ]}
      />,
    );
    await userEvent.type(
      screen.getByLabelText("Description"),
      "Good condition tent",
    );
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(
      screen.getByRole("button", { name: "Publish listing" }),
    );
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    view.unmount();
    await act(async () => finish({ success: true, data: listing }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("keeps title customization optional and uses the closet name when left blank", async () => {
    mocks.create.mockResolvedValue({ success: true, data: listing });
    render(
      <ListingForm
        actorId="seller"
        items={[
          {
            id: "gear",
            name: "Tent",
            brand: null,
            imageUrl: null,
            weightGrams: null,
            condition: "GOOD",
            category: null,
          },
        ]}
      />,
    );
    expect(screen.getByLabelText("Closet item")).toHaveValue("gear");
    const customization = screen
      .getByText("Customize title")
      .closest("details");
    expect(customization).not.toHaveAttribute("open");
    await userEvent.click(screen.getByText("Customize title"));
    await userEvent.clear(screen.getByLabelText("Listing title"));
    await userEvent.type(
      screen.getByLabelText("Description"),
      "Good condition tent",
    );
    await userEvent.type(screen.getByLabelText("Price (CAD)"), "45");
    await userEvent.type(screen.getByLabelText("Pickup area"), "Toronto");
    await userEvent.click(
      screen.getByRole("button", { name: "Publish listing" }),
    );
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Tent", gearId: "gear" }),
        "seller",
      ),
    );
  });
});
