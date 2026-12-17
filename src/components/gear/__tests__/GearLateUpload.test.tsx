import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GearForm } from "../GearForm";

type UploadCallbacks = {
  onUploadCreated: (upload: { path: string; url: string }) => void;
  onUploadComplete: (url: string) => void;
  onUploadingChange: (busy: boolean) => void;
};
const mocks = vi.hoisted(() => ({ discard: vi.fn(), uploads: [] as UploadCallbacks[] }));
vi.mock("@/app/actions/gear", () => ({ createGearItem: vi.fn(), updateGearItem: vi.fn(), deleteGearItem: vi.fn(), discardGearUploads: mocks.discard }));
vi.mock("@/app/actions/categories", () => ({ getCategories: async () => ({ success: true, data: [] }) }));
vi.mock("@/components/ui/ImageUpload", () => ({ ImageUpload: (props: UploadCallbacks) => { mocks.uploads.push(props); return null; } }));
const item = { id: "tent", name: "Tent", brand: "", categoryId: "", weightGrams: null, imageUrl: null, condition: "GOOD" };
const path = "owner/11111111-1111-4111-8111-111111111111.jpg";

describe("late gear upload callbacks", () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); mocks.uploads.length = 0; mocks.discard.mockResolvedValue({ success: true }); });
  it.each(["account", "item"])("keeps the new %s session busy and cleans the old upload", async change => {
    const busy = vi.fn();
    const view = render(<GearForm userId="owner" initialData={item} onSuccess={vi.fn()} onBusyChange={busy} />);
    const oldUpload = mocks.uploads.at(-1)!;
    await act(async () => oldUpload.onUploadingChange(true));
    view.rerender(<GearForm userId={change === "account" ? "other" : "owner"} initialData={{ ...item, id: change === "item" ? "pack" : "tent", name: "New pack" }} onSuccess={vi.fn()} onBusyChange={busy} />);
    const newUpload = mocks.uploads.at(-1)!;
    await act(async () => newUpload.onUploadingChange(true));
    busy.mockClear();
    await act(async () => {
      oldUpload.onUploadCreated({ path, url: `https://assets.example/${path}` });
      oldUpload.onUploadComplete(`https://assets.example/${path}`);
      oldUpload.onUploadingChange(false);
    });
    expect(busy).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Item Name")).toHaveValue("New pack");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledWith([path]));
    await act(async () => newUpload.onUploadingChange(false));
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled();
  });
});
