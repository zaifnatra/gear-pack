import { z } from "zod";
import { closetGear } from "./demo-closets";
import { allTrailsSource } from "./destinations";

const destinationSchema = z.object({
  id: z.string().min(1).max(300),
  kind: z.enum(["hike", "place"]),
  name: z.string().trim().min(1).max(120),
  location: z.string().max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  distanceKm: z.number().min(0).max(10000).optional(),
  elevationGainMeters: z.number().min(0).max(100000).optional(),
  source: z.enum([
    "GeoNames via Open-Meteo",
    "AllTrails GPX export",
    "GPX file",
  ]),
  sourceUrl: z
    .string()
    .max(2048)
    .refine((value) => !!allTrailsSource(value))
    .transform((value) => allTrailsSource(value)!)
    .optional(),
  pointCount: z.number().int().min(2).max(50000).optional(),
});

const key = "gearpack-demo-trip-v1";
const listeners = new Set<() => void>();
let fallback: string | null = null;
let memoryOnly = false;
const schema = z
  .object({
    sessionId: z.string().uuid().optional(),
    destination: destinationSchema.optional().catch(undefined),
    friends: z
      .array(z.enum(["Alex", "Sam"]))
      .min(1)
      .max(2),
    items: z
      .array(
        z.object({
          id: z.enum(["tent", "headlamp", "mug", "stove", "filter", "pack"]),
          carrier: z.enum(["Alex", "Sam", "You", ""]),
          packed: z.boolean(),
        }),
      )
      .min(1)
      .max(6),
  })
  .refine(
    (trip) =>
      new Set(trip.friends).size === trip.friends.length &&
      new Set(trip.items.map((item) => item.id)).size === trip.items.length &&
      trip.items.every((item) => {
        const owner = closetGear.find((gear) => gear.id === item.id)?.owner;
        return (
          owner &&
          trip.friends.some((friend) => friend === owner) &&
          (item.carrier === "You" ||
            item.carrier === "" ||
            trip.friends.includes(item.carrier)) &&
          (!item.packed || !!item.carrier)
        );
      }),
    "Choose unique gear from the selected crew and assign a carrier before packing.",
  );
export type DemoTrip = z.infer<typeof schema>;
export function readDemoTrip(raw: string | null): DemoTrip | null {
  try {
    return raw ? schema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
export function getDemoTripSnapshot() {
  if (memoryOnly) return fallback;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return fallback;
  }
}
export const getServerDemoTripSnapshot = () => null;
export function subscribeDemoTrip(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
export function saveDemoTrip(trip: unknown) {
  fallback = trip ? JSON.stringify(schema.parse(trip)) : null;
  try {
    if (fallback) sessionStorage.setItem(key, fallback);
    else sessionStorage.removeItem(key);
    memoryOnly = false;
  } catch {
    memoryOnly = true; /* Prefer the latest plan when reads work but writes fail. */
  }
  listeners.forEach((listener) => listener());
}
