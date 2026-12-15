import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { ImageUpload } from "@/components/ui/ImageUpload";

// Legacy unauthenticated singleton (no SSR session) — uploading through this
// client hits storage RLS because it carries no auth JWT.
const legacyUpload = vi
  .fn()
  .mockResolvedValue({
    error: { message: "new row violates row-level security policy" },
  });
vi.mock("@/lib/supabase", () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: legacyUpload,
        getPublicUrl: () => ({
          data: { publicUrl: "https://example.com/legacy.jpg" },
        }),
      }),
    },
  },
}));

// SSR-aware browser client used everywhere else in the app (e.g. profile-form.tsx) —
// reads the session from cookies, so the upload is authenticated.
const authedUpload = vi.fn().mockResolvedValue({ error: null });
const getUser = vi
  .fn()
  .mockResolvedValue({ data: { user: { id: "owner-id" } }, error: null });
const remove = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser },
    storage: {
      from: () => ({
        upload: authedUpload,
        remove,
        getPublicUrl: () => ({
          data: { publicUrl: "https://example.com/authed.jpg" },
        }),
      }),
    },
  }),
}));

describe("ImageUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({
      data: { user: { id: "owner-id" } },
      error: null,
    });
  });
  it("uploads through the authenticated SSR client, not the unauthenticated legacy singleton", async () => {
    const user = userEvent.setup();
    const onUploadComplete = vi.fn();
    const { container } = render(
      <ImageUpload onUploadComplete={onUploadComplete} />,
    );

    const file = new File(["img"], "photo.png", { type: "image/png" });
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    await user.upload(fileInput, file);

    await waitFor(() =>
      expect(onUploadComplete).toHaveBeenCalledWith(
        "https://example.com/authed.jpg",
      ),
    );
    expect(authedUpload).toHaveBeenCalled();
    expect(authedUpload).toHaveBeenCalledWith(
      expect.stringMatching(/^owner-id\/[\w-]+\.png$/),
      file,
      { contentType: "image/png", upsert: false },
    );
    expect(legacyUpload).not.toHaveBeenCalled();
  });

  it("does not upload without an authenticated owner", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const onUploadComplete = vi.fn();
    const { container } = render(
      <ImageUpload onUploadComplete={onUploadComplete} />,
    );
    await userEvent.upload(
      container.querySelector("input")!,
      new File(["img"], "photo.png", { type: "image/png" }),
    );
    await waitFor(() =>
      expect(container.querySelector("input")).not.toBeDisabled(),
    );
    expect(authedUpload).not.toHaveBeenCalled();
    expect(onUploadComplete).not.toHaveBeenCalled();
  });

  it("removes only the new object when the database save fails", async () => {
    const { container } = render(
      <ImageUpload
        onUploadComplete={vi.fn().mockRejectedValue(new Error("Save failed"))}
      />,
    );
    await userEvent.upload(
      container.querySelector("input")!,
      new File(["img"], "untrusted.exe", { type: "image/png" }),
    );
    await waitFor(() =>
      expect(remove).toHaveBeenCalledWith([authedUpload.mock.calls[0][0]]),
    );
    expect(authedUpload.mock.calls[0][0]).toMatch(/\.png$/);
    expect(container.querySelector("input")).not.toBeDisabled();
  });

  it("shows an updated saved image when the parent changes the URL", () => {
    const onUploadComplete = vi.fn();
    const { container, rerender } = render(
      <ImageUpload
        onUploadComplete={onUploadComplete}
        initialUrl="https://example.com/old.png"
      />,
    );
    rerender(
      <ImageUpload
        onUploadComplete={onUploadComplete}
        initialUrl="https://example.com/new.png"
      />,
    );
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "https://example.com/new.png",
    );
  });
});
