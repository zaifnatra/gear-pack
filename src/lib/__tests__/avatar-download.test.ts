import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadGoogleAvatar,
  isGoogleHostedAvatar,
  MAX_AVATAR_BYTES,
} from "../avatar-download";

afterEach(() => vi.unstubAllGlobals());

describe("provider avatar downloads", () => {
  it.each([
    "http://google.com/image",
    "https://google.com.evil.example/image",
    "https://evil.example",
    "https://user:pass@google.com/image",
    "https://google.com:8080/image",
  ])("rejects unsafe URL %s", (url) => {
    expect(isGoogleHostedAvatar(url)).toBe(false);
  });
  it("fetches trusted HTTPS images with a timeout and no automatic redirects", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", fetch);
    expect(
      await downloadGoogleAvatar("https://lh3.googleusercontent.com/image"),
    ).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        redirect: "manual",
        signal: expect.any(AbortSignal),
      }),
    );
  });
  it("does not follow a redirect into an untrusted network", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/secret" },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      downloadGoogleAvatar("https://google.com/avatar"),
    ).rejects.toThrow("Untrusted");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("allows trusted relative redirects", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "/final" } }),
      )
      .mockResolvedValueOnce(new Response("image"));
    vi.stubGlobal("fetch", fetch);
    await downloadGoogleAvatar("https://google.com/avatar");
    expect(fetch.mock.calls[1][0]).toBe("https://google.com/final");
  });
  it("rejects oversized content before reading", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("image", {
            headers: { "content-length": String(MAX_AVATAR_BYTES + 1) },
          }),
        ),
    );
    await expect(
      downloadGoogleAvatar("https://google.com/avatar"),
    ).rejects.toThrow("5 MB");
  });
  it("caps actual streamed bytes even without a length header", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response(new Uint8Array(MAX_AVATAR_BYTES + 1))),
    );
    await expect(
      downloadGoogleAvatar("https://google.com/avatar"),
    ).rejects.toThrow("5 MB");
  });
  it("caps redirect chains", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: "/again" } }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      downloadGoogleAvatar("https://google.com/avatar"),
    ).rejects.toThrow("Too many");
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
