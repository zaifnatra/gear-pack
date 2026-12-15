import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GearForm } from "../GearForm";
const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), discard: vi.fn() }));
vi.mock("@/app/actions/gear", () => ({ createGearItem: mocks.create, updateGearItem: mocks.update, deleteGearItem: vi.fn(), discardGearUploads: mocks.discard }));
vi.mock("@/app/actions/categories", () => ({ getCategories: async () => ({ success: true, data: [] }) }));
vi.mock("@/components/ui/ImageUpload", () => ({ ImageUpload: ({ onUploadCreated, onUploadComplete }: { onUploadCreated: (upload: { path: string; url: string }) => void; onUploadComplete: (url: string) => void }) => <div>{["first", "second"].map(name => <button key={name} type="button" onClick={() => { const path = `owner/${name === "first" ? "11111111-1111-4111-8111-111111111111" : "22222222-2222-4222-8222-222222222222"}.jpg`; const url = `https://assets.example/${path}`; onUploadCreated({ path, url }); onUploadComplete(url); }}>Upload {name}</button>)}</div> }));
const savedImage = "https://assets.example/owner/already-saved.jpg";
const initialData = { id: "synthetic-gear", name: "Tent", brand: "", weightGrams: 1200, categoryId: "", condition: "GOOD", imageUrl: savedImage };
describe("temporary gear upload lifecycle", () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); mocks.create.mockResolvedValue({ success: true }); mocks.update.mockResolvedValue({ success: true }); mocks.discard.mockResolvedValue({ success: true }); });
  async function upload(name = "first") { await userEvent.click(screen.getByRole("button", { name: `Upload ${name}` })); }
  function submit() { fireEvent.submit(screen.getByLabelText("Item Name").closest("form")!); }
  it("discards session-created uploads on cancel without touching the original saved image", async () => {
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} initialData={initialData} />);
    await upload(); view.unmount();
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledWith(["owner/11111111-1111-4111-8111-111111111111.jpg"]));
    expect(JSON.stringify(mocks.discard.mock.calls)).not.toContain("already-saved");
  });
  it("discards the replaced draft but keeps the current photo until cancellation", async () => {
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} />);
    await upload(); await upload("second");
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledWith(["owner/11111111-1111-4111-8111-111111111111.jpg"]));
    expect(mocks.discard).not.toHaveBeenCalledWith(["owner/22222222-2222-4222-8222-222222222222.jpg"]);
    view.unmount();
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledWith(["owner/22222222-2222-4222-8222-222222222222.jpg"]));
  });
  it("retains the confirmed saved image before the parent closes the form", async () => {
    const onSuccess = vi.fn();
    const view = render(<GearForm userId="owner" onSuccess={() => { onSuccess(); view.unmount(); }} initialData={initialData} />);
    await upload(); submit();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(mocks.update).toHaveBeenCalledWith("synthetic-gear", "owner", expect.objectContaining({ imageUrl: "https://assets.example/owner/11111111-1111-4111-8111-111111111111.jpg" }));
    expect(mocks.discard).not.toHaveBeenCalled();
  });
  it("preserves the photo and draft after a rejected save, then retains it after successful retry", async () => {
    mocks.update.mockResolvedValueOnce({ success: false, error: "Try again." });
    const onSuccess = vi.fn();
    const view = render(<GearForm userId="owner" onSuccess={onSuccess} initialData={initialData} />);
    await upload(); submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
    expect(screen.getByLabelText("Item Name")).toHaveValue("Tent");
    expect(mocks.discard).not.toHaveBeenCalled();
    submit(); await waitFor(() => expect(onSuccess).toHaveBeenCalled()); view.unmount();
    expect(mocks.update).toHaveBeenLastCalledWith("synthetic-gear", "owner", expect.objectContaining({ imageUrl: "https://assets.example/owner/11111111-1111-4111-8111-111111111111.jpg" }));
    expect(mocks.discard).not.toHaveBeenCalled();
  });
  it("cleans a canceled draft after the server explicitly rejects its save", async () => {
    mocks.update.mockResolvedValueOnce({ success: false, error: "Not saved." });
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} initialData={initialData} />);
    await upload(); submit(); await screen.findByRole("alert"); view.unmount();
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledWith(["owner/11111111-1111-4111-8111-111111111111.jpg"]));
  });
  it("never deletes a photo whose save outcome is uncertain after transport failure", async () => {
    mocks.update.mockRejectedValueOnce(new Error("Connection lost"));
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} initialData={initialData} />);
    await upload(); submit(); await screen.findByRole("alert"); view.unmount();
    await act(async () => {});
    expect(mocks.discard).not.toHaveBeenCalled();
  });
  it("retries failed draft cleanup on cancellation", async () => {
    mocks.discard.mockResolvedValueOnce({ success: false });
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} />);
    await upload(); await upload("second");
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledTimes(1));
    view.unmount();
    await waitFor(() => expect(mocks.discard).toHaveBeenLastCalledWith(["owner/11111111-1111-4111-8111-111111111111.jpg", "owner/22222222-2222-4222-8222-222222222222.jpg"]));
  });
  it("retries failed cancellation cleanup on the next owner form without uploading again", async () => {
    mocks.discard.mockResolvedValueOnce({ success: false });
    const view = render(<GearForm userId="owner" onSuccess={vi.fn()} />);
    await upload(); view.unmount();
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledTimes(1));
    render(<GearForm userId="owner" onSuccess={vi.fn()} />);
    await waitFor(() => expect(mocks.discard).toHaveBeenCalledTimes(2));
    expect(mocks.discard).toHaveBeenLastCalledWith(["owner/11111111-1111-4111-8111-111111111111.jpg"]);
  });
});
