import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INBOX_CHANGED,
  useVisiblePolling,
} from "@/lib/hooks/use-visible-polling";
function Consumer({ refresh }: { refresh: () => Promise<unknown> }) {
  useVisiblePolling(refresh, 30000, INBOX_CHANGED);
  return null;
}
describe("visible inbox polling", () => {
  afterEach(() => vi.restoreAllMocks());
  it("queues a refresh when an inbox mutation happens during an existing request", async () => {
    let finish!: () => void;
    const refresh = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(undefined);
    render(<Consumer refresh={refresh} />);
    fireEvent(window, new Event(INBOX_CHANGED));
    fireEvent(window, new Event(INBOX_CHANGED));
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  });
  it("pauses a hidden tab and refreshes when it becomes visible", async () => {
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    const refresh = vi.fn().mockResolvedValue(undefined);
    render(<Consumer refresh={refresh} />);
    expect(refresh).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });
  it("does not run queued work after the consumer is unmounted", async () => {
    let finish!: () => void;
    const refresh = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<Consumer refresh={refresh} />);
    fireEvent(window, new Event(INBOX_CHANGED));
    view.unmount();
    await act(async () => finish());
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
