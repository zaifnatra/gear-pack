import { describe, expect, it } from "vitest";
import { assetBaseUrl, publicAsset } from "../public-assets";

describe("bucket-backed site photography", () => {
  it("preserves the original local photos before bucket configuration", () => {
    expect(publicAsset("/signinpicture.jpeg", null)).toBe(
      "/signinpicture.jpeg",
    );
  });
  it("loads an encoded image path from a versioned public bucket directory", () => {
    const base = assetBaseUrl(
      "https://project.supabase.co/storage/v1/object/public/site-assets/version/",
    );
    expect(publicAsset("/categories/sleeping bag.png", base)).toBe(
      "https://project.supabase.co/storage/v1/object/public/site-assets/version/categories/sleeping%20bag.png",
    );
  });
  it.each([
    "http://example.com/images",
    "https://user:secret@example.com/images",
    "https://example.com/images?token=secret",
    "https://example.com/images#fragment",
  ])("rejects unsafe public asset configuration: %s", (value) => {
    expect(() => assetBaseUrl(value)).toThrow();
  });
  it.each([
    "//outside.example/a.png",
    "/../private.png",
    "/a/../private.png",
    "/a\\private.png",
  ])("rejects nonlocal paths or traversal: %s", (path) => {
    expect(() => publicAsset(path, null)).toThrow();
  });
});
