import { z } from "zod";

const key = "gearpack-demo-trip-v1";
const listeners = new Set<() => void>();
let fallback: string | null = null;
const schema = z.object({
  friends: z.array(z.enum(["Alex", "Sam"])).min(1).max(2),
  items: z.array(z.object({
    id: z.enum(["tent", "headlamp", "mug", "stove", "filter", "pack"]),
    carrier: z.enum(["Alex", "Sam", "You", ""]),
    packed: z.boolean(),
  })).min(1).max(6),
});
export type DemoTrip = z.infer<typeof schema>;
export function readDemoTrip(raw: string | null): DemoTrip | null {
  try { return raw ? schema.parse(JSON.parse(raw)) : null; } catch { return null; }
}
export function getDemoTripSnapshot() {
  try { return sessionStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export const getServerDemoTripSnapshot = () => null;
export function subscribeDemoTrip(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}
export function saveDemoTrip(trip: unknown) {
  fallback = trip ? JSON.stringify(schema.parse(trip)) : null;
  try { if (fallback) sessionStorage.setItem(key, fallback); else sessionStorage.removeItem(key); } catch { /* Keep working in memory when storage is unavailable. */ }
  listeners.forEach(listener => listener());
}
