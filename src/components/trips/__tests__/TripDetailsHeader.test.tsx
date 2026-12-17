import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TripDetailsHeader } from "@/app/dashboard/trips/[id]/TripDetailsHeader";
import type { TripDetails } from "@/types/entities";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/trips", () => ({ updateTripImage: vi.fn() }));
vi.mock("@/components/ui/ImageUpload", () => ({ ImageUpload: ({ onUploadingChange }: { onUploadingChange: (busy: boolean) => void }) => <>
  <button onClick={() => onUploadingChange(true)}>Start test upload</button>
  <button onClick={() => onUploadingChange(false)}>Finish test upload</button>
</> }));
const trip = { id: "trip", organizerId: "alex", name: "Trail weekend", location: "Ontario", startDate: new Date("2027-02-01T23:00:00Z"), endDate: new Date("2027-02-02T01:00:00Z"), imageUrl: null } as TripDetails;
it("counts UTC calendar dates rather than elapsed 24-hour periods", () => {
  render(<TripDetailsHeader trip={trip} currentUserId="alex" />);
  expect(screen.getByText(/\(2 Days\)/)).toBeInTheDocument();
});
it("reserves a cover slot, handles failed uploads and recovers for a replacement", () => {
  const view = render(<TripDetailsHeader trip={{ ...trip, imageUrl: '/broken.jpg' }} currentUserId="alex" />);
  const photo = screen.getByRole('img', { name: trip.name });
  expect(photo).toHaveAttribute('sizes', expect.stringContaining('1280px'));
  expect(screen.getByRole('button', { name: 'Change trip cover' })).toHaveClass('h-11', 'w-11');
  fireEvent.error(photo);
  expect(screen.queryByRole('img', { name: trip.name })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: trip.name })).toBeInTheDocument();
  view.rerender(<TripDetailsHeader trip={{ ...trip, imageUrl: '/replacement.jpg' }} currentUserId="alex" />);
  expect(screen.getByRole('img', { name: trip.name })).toHaveAttribute('src', expect.stringContaining('replacement.jpg'));
});
it("keeps the cover dialog open while upload or save is pending", async () => {
  render(<TripDetailsHeader trip={trip} currentUserId="alex" />);
  await userEvent.click(screen.getByRole("button", { name: "Change trip cover" }));
  await userEvent.click(screen.getByRole("button", { name: "Start test upload" }));
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Finish test upload" }));
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
