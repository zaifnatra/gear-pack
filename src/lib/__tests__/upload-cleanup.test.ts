import { afterEach, describe, expect, it, vi } from "vitest";
import { discardQueuedUploads } from "../upload-cleanup";

afterEach(() => vi.unstubAllGlobals());
describe("upload cleanup retry queue", () => {
  it("discards new paths when storage reads work but writes fail", async () => {
    const path = "quota-owner/11111111-1111-4111-8111-111111111111.jpg";
    vi.stubGlobal("localStorage", {
      getItem: () => "[]",
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    const discard = vi.fn().mockResolvedValue({ success: true });
    expect(await discardQueuedUploads("quota-owner", [path], discard)).toBe(
      true,
    );
    expect(discard).toHaveBeenCalledExactlyOnceWith([path]);
  });
  it("keeps failed batches in memory for retry and removes completed paths", async () => {
    const owner = "retry-owner";
    const path = `${owner}/22222222-2222-4222-8222-222222222222.png`;
    vi.stubGlobal("localStorage", {
      getItem: () => "[]",
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    const discard = vi
      .fn()
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValue({ success: true });
    expect(await discardQueuedUploads(owner, [path], discard)).toBe(false);
    expect(await discardQueuedUploads(owner, [], discard)).toBe(true);
    expect(discard.mock.calls).toEqual([[[path]], [[path]]]);
    expect(await discardQueuedUploads(owner, [], discard)).toBe(true);
    expect(discard).toHaveBeenCalledTimes(2);
  });
});
