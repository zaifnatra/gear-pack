import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { ImageSaveRejectedError } from "@/lib/image-upload";
const cleanup = vi.hoisted(() => ({ discard: vi.fn() }));
vi.mock("@/app/actions/gear", () => ({ discardGearUploads: cleanup.discard }));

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
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    authedUpload.mockReset().mockResolvedValue({ error: null });
    cleanup.discard.mockResolvedValue({ success: true });
    getUser.mockResolvedValue({
      data: { user: { id: "owner-id" } },
      error: null,
    });
  });

  it("releases a stalled auth attempt and never starts storage after its late response", async () => {
    vi.useFakeTimers();
    let finish!: (value: { data: { user: { id: string } }; error: null }) => void;
    getUser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const save = vi.fn(), loading = vi.fn();
    render(<ImageUpload onUploadComplete={save} onUploadingChange={loading} />);
    const input = screen.getByLabelText("Upload gear image");
    fireEvent.change(input, { target: { files: [new File(["img"], "photo.jpg", { type: "image/jpeg" })] } });
    expect(input).toBeDisabled();
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(input).toBeEnabled();
    expect(loading.mock.calls.map(([value]) => value)).toEqual([true, false]);
    await act(async () => finish({ data: { user: { id: "owner-id" } }, error: null }));
    expect(authedUpload).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [new File(["img2"], "retry.jpg", { type: "image/jpeg" })] } });
    await act(async () => {});
    expect(save).toHaveBeenCalledTimes(1);
    expect(input).toBeEnabled();
  });
  it("keeps a retry busy when an expired storage request finishes and guards late cleanup", async () => {
    vi.useFakeTimers();
    let finishOld!: (value: { error: null }) => void;
    let finishNew!: (value: { error: null }) => void;
    authedUpload.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
    const save = vi.fn(), loading = vi.fn(), created = vi.fn();
    render(<ImageUpload onUploadComplete={save} onUploadingChange={loading} onUploadCreated={created} />);
    const input = screen.getByLabelText("Upload gear image");
    const upload = () => fireEvent.change(input, { target: { files: [new File(["img"], "photo.jpg", { type: "image/jpeg" })] } });
    upload();
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(input).toBeEnabled();
    const oldPath = authedUpload.mock.calls[0][0];
    upload();
    await act(async () => {});
    await act(async () => finishOld({ error: null }));
    expect(input).toBeDisabled();
    expect(loading.mock.calls.map(([value]) => value)).toEqual([true, false, true]);
    expect(save).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
    expect(cleanup.discard).toHaveBeenCalledWith([oldPath]);
    expect(remove).not.toHaveBeenCalled();
    await act(async () => finishNew({ error: null }));
    expect(input).toBeEnabled();
    expect(save).toHaveBeenCalledTimes(1);
    expect(created).toHaveBeenCalledTimes(1);
  });
  it("releases a stalled save and preserves its uncertain object until a confirmed replacement", async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(undefined);
    render(<ImageUpload onUploadComplete={save} />);
    const input = screen.getByLabelText("Upload gear image");
    const upload = () => fireEvent.change(input, { target: { files: [new File(["img"], "photo.jpg", { type: "image/jpeg" })] } });
    upload();
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(input).toBeEnabled();
    expect(cleanup.discard).not.toHaveBeenCalled();
    expect(save.mock.calls[0][1]()).toBe(false);
    const uncertainPath = authedUpload.mock.calls[0][0];
    upload();
    await act(async () => {});
    expect(cleanup.discard).toHaveBeenCalledWith([uncertainPath]);
    expect(save.mock.calls[0][1]()).toBe(false);
    expect(save.mock.calls[1][1]()).toBe(true);
    expect(input).toBeEnabled();
  });
  it("releases the picker even when guarded cleanup never settles", async () => {
    vi.useFakeTimers();
    cleanup.discard.mockImplementationOnce(() => new Promise(() => {}));
    render(<ImageUpload onUploadComplete={vi.fn().mockRejectedValue(new ImageSaveRejectedError("Save rejected"))} />);
    const input = screen.getByLabelText("Upload gear image");
    fireEvent.change(input, { target: { files: [new File(["img"], "photo.jpg", { type: "image/jpeg" })] } });
    await act(async () => {});
    expect(input).toBeDisabled();
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(input).toBeEnabled();
  });
  it("never discards a newer uncertain image when an expired save later succeeds", async () => {
    vi.useFakeTimers();
    let finishOld!: () => void;
    let finishNew!: () => void;
    const save = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finishOld = resolve; }))
      .mockImplementationOnce(() => new Promise<void>(resolve => { finishNew = resolve; }))
      .mockResolvedValueOnce(undefined);
    render(<ImageUpload onUploadComplete={save} />);
    const input = screen.getByLabelText("Upload gear image");
    const upload = () => fireEvent.change(input, { target: { files: [new File(["img"], "photo.jpg", { type: "image/jpeg" })] } });
    upload();
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    const oldPath = authedUpload.mock.calls[0][0];
    upload();
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    const newPath = authedUpload.mock.calls[1][0];
    await act(async () => finishOld());
    await act(async () => finishNew());
    expect(cleanup.discard).not.toHaveBeenCalled();
    expect(input).toBeEnabled();
    upload();
    await act(async () => {});
    expect(cleanup.discard).toHaveBeenCalledExactlyOnceWith([oldPath, newPath]);
    expect(input).toBeEnabled();
  });
  it("gives the keyboard-accessible picker a visible focus treatment", async () => {
    render(<ImageUpload onUploadComplete={vi.fn()} />);
    await userEvent.tab();
    const input = screen.getByLabelText("Upload gear image");
    expect(input).toHaveFocus();
    expect(input.parentElement).toHaveClass(
      "focus-within:outline-2",
      "focus-within:outline-offset-2",
      "focus-within:outline-emerald-700",
    );
    expect(input).toBeEnabled();
  });
  it("offers replacement after a preview fails and shows a new saved URL", () => {
    const save = vi.fn();
    const view = render(<ImageUpload initialUrl="https://example.com/missing.png" onUploadComplete={save} />);
    fireEvent.error(screen.getByRole("img", { name: "Preview" }));
    expect(screen.getByRole("status")).toHaveTextContent("Preview unavailable. Choose another image.");
    expect(screen.getByLabelText("Upload gear image")).toBeEnabled();
    expect(screen.queryByRole("img", { name: "Preview" })).not.toBeInTheDocument();
    view.rerender(<ImageUpload initialUrl="https://example.com/new.png" onUploadComplete={save} />);
    expect(screen.getByRole("img", { name: "Preview" })).toHaveAttribute("src", "https://example.com/new.png");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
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
        expect.any(Function),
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
        onUploadComplete={vi.fn().mockRejectedValue(new ImageSaveRejectedError("Save failed"))}
      />,
    );
    await userEvent.upload(
      container.querySelector("input")!,
      new File(["img"], "untrusted.exe", { type: "image/png" }),
    );
    await waitFor(() =>
      expect(cleanup.discard).toHaveBeenCalledWith([authedUpload.mock.calls[0][0]]),
    );
    expect(authedUpload.mock.calls[0][0]).toMatch(/\.png$/);
    expect(container.querySelector("input")).not.toBeDisabled();
  });
  it("preserves a trip photo when the save response is lost and cleans it only after confirmed replacement", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("Response lost")).mockResolvedValueOnce(undefined);
    const view = render(<ImageUpload initialUrl="https://example.com/old.jpg" onUploadComplete={save} />);
    const file = new File(["img"], "photo.jpg", { type: "image/jpeg" });
    await userEvent.upload(view.container.querySelector("input")!, file);
    await waitFor(() => expect(view.container.querySelector("input")).not.toBeDisabled());
    const uncertainPath = authedUpload.mock.calls[0][0];
    expect(remove).not.toHaveBeenCalled();
    expect(cleanup.discard).not.toHaveBeenCalled();
    expect(view.container.querySelector("img")).toHaveAttribute("src", "https://example.com/authed.jpg");
    await userEvent.upload(view.container.querySelector("input")!, new File(["img2"], "replacement.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(cleanup.discard).toHaveBeenCalledWith([uncertainPath]));
    expect(cleanup.discard).not.toHaveBeenCalledWith([authedUpload.mock.calls[1][0]]);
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
  it("reports the object for cleanup but never starts a save after the form closes", async () => {
    let finish!: (value: { error: null }) => void;
    authedUpload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const save = vi.fn(), created = vi.fn(), loading = vi.fn();
    const view = render(<ImageUpload onUploadComplete={save} onUploadCreated={created} onUploadingChange={loading} />);
    await userEvent.upload(view.container.querySelector("input")!, new File(["img"], "photo.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(authedUpload).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => finish({ error: null }));
    expect(created).not.toHaveBeenCalled();
    expect(loading).toHaveBeenCalledExactlyOnceWith(true);
    expect(save).not.toHaveBeenCalled();
    expect(cleanup.discard).toHaveBeenCalledWith([authedUpload.mock.calls[0][0]]);
  });
});
