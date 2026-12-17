import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TripCard } from "../TripCard";
import { TripDetailsHeader } from "@/app/dashboard/trips/[id]/TripDetailsHeader";
import type { TripDetails } from "@/types/entities";

const mocks = vi.hoisted(() => ({
  save: vi.fn(), refresh: vi.fn(), callbacks: [] as ((url: string) => Promise<void>)[],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/app/actions/trips", () => ({ updateTripImage: mocks.save }));
vi.mock("@/app/actions/weather", () => ({ getTripWeather: async () => null }));
vi.mock("@/components/trips/InviteFriendModal", () => ({ InviteFriendModal: () => null }));
vi.mock("@/components/ui/ImageUpload", () => ({ ImageUpload: ({ onUploadComplete }: { onUploadComplete: (url: string) => Promise<void> }) => { mocks.callbacks.push(onUploadComplete); return null; } }));
const trip = {
  id: "trip", organizerId: "owner", name: "Weekend hike", location: "Ontario",
  startDate: new Date("2027-02-01"), endDate: null, participants: [],
  type: "OVERNIGHT", difficulty: "MODERATE", distance: null, elevationGain: null,
  _count: { gearList: 0 }, imageUrl: null,
};
beforeEach(() => { vi.clearAllMocks(); mocks.save.mockReset(); mocks.callbacks.length = 0; mocks.save.mockResolvedValue({ success: true }); });
it.each(["card", "header"])("closes the %s photo session when the viewer changes and rejects a late save", async (kind) => {
  const element = (viewer: string) => kind === "card"
    ? <TripCard trip={trip} currentUserId={viewer} />
    : <TripDetailsHeader trip={trip as unknown as TripDetails} currentUserId={viewer} />;
  const view = render(element("owner"));
  fireEvent.click(screen.getByRole("button", { name: kind === "card" ? "Change cover for Weekend hike" : "Change trip cover" }));
  const oldUpload = mocks.callbacks.at(-1)!;
  view.rerender(element("other"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await expect(oldUpload("https://example.com/new.jpg")).rejects.toThrow("closed");
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
it.each(["card", "header"])("does not refresh after a %s photo save finishes on an unmounted page", async (kind) => {
  let finish!: (value: { success: true }) => void;
  mocks.save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(kind === "card"
    ? <TripCard trip={trip} currentUserId="owner" />
    : <TripDetailsHeader trip={trip as unknown as TripDetails} currentUserId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: kind === "card" ? "Change cover for Weekend hike" : "Change trip cover" }));
  const saving = mocks.callbacks.at(-1)!("https://example.com/new.jpg");
  expect(mocks.save).toHaveBeenCalledWith("trip", "https://example.com/new.jpg", "owner");
  view.unmount();
  await act(async () => { finish({ success: true }); await saving; });
  expect(mocks.refresh).not.toHaveBeenCalled();
});
