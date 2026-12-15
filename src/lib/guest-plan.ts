import { z } from "zod";

export const GUEST_STORAGE_KEY = "gearpack:guest-plans:v1";
const EntrySchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  carrier: z.string().trim().max(100),
  shared: z.boolean(),
  packed: z.boolean(),
  quantity: z.number().int().min(1).max(100),
  weightGrams: z.number().int().min(0).max(1000000).nullable(),
});
const TripSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().trim().min(1).max(120),
    location: z.string().max(200),
    startDate: z
      .string()
      .refine(
        (value) =>
          value === "" ||
          (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
            Number.isFinite(Date.parse(value))),
        "Enter a valid date.",
      ),
    entries: z.array(EntrySchema).max(500),
  })
  .refine(
    (trip) =>
      new Set(trip.entries.map((entry) => entry.id)).size ===
      trip.entries.length,
    "Duplicate gear identifiers.",
  );
export const GuestPlanSchema = z
  .object({
    version: z.literal(1),
    activeTripId: z.string(),
    trips: z.array(TripSchema).min(1).max(50),
  })
  .refine(
    (plan) =>
      new Set(plan.trips.map((trip) => trip.id)).size === plan.trips.length &&
      plan.trips.some((trip) => trip.id === plan.activeTripId),
    "Choose a valid trip.",
  );
export type GuestPlan = z.infer<typeof GuestPlanSchema>;
export type GuestTrip = GuestPlan["trips"][number];
export type GuestEntry = GuestTrip["entries"][number];
export function createGuestPlan(): GuestPlan {
  const id = crypto.randomUUID();
  return {
    version: 1,
    activeTripId: id,
    trips: [
      { id, name: "My next trip", location: "", startDate: "", entries: [] },
    ],
  };
}
export function parseGuestPlan(value: string): GuestPlan {
  if (value.length > 2000000) throw new Error("This backup is too large.");
  return GuestPlanSchema.parse(JSON.parse(value));
}
export function packingCsv(trip: GuestTrip) {
  const cell = (value: string | number | null) => {
    const text = value == null ? "" : String(value);
    return `"${(/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""')}"`;
  };
  return [
    ["Item", "Carrier", "Shared", "Quantity", "Weight (g each)", "Packed"],
    ...trip.entries.map((entry) => [
      entry.name,
      entry.carrier,
      entry.shared ? "Yes" : "No",
      entry.quantity,
      entry.weightGrams,
      entry.packed ? "Yes" : "No",
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
