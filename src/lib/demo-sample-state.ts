import { z } from "zod";

const key = "gearpack-demo-samples-v1";
const schema = z.partialRecord(
  z.enum(["algonquin", "bruce"]),
  z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        carrier: z.enum(["Alex", "Sam", "You", ""]),
        packed: z.boolean(),
      }),
    )
    .max(10),
);
type SampleState = z.infer<typeof schema>;
let fallback: SampleState | null = null;
let memoryOnly = false;
const listeners = new Set<() => void>();

export function getSampleGearSnapshot() {
  if (memoryOnly) return fallback ? JSON.stringify(fallback) : null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return fallback ? JSON.stringify(fallback) : null;
  }
}
export const getServerSampleGearSnapshot = () => null;
export function subscribeSampleGear(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
function read(raw = getSampleGearSnapshot()): SampleState | null {
  try {
    return raw ? schema.parse(JSON.parse(raw)) : fallback;
  } catch {
    return fallback;
  }
}

export function restoreSampleGear<
  T extends { id: string; carrier: string; packed: boolean },
>(trip: "algonquin" | "bruce", defaults: T[], snapshot?: string | null): T[] {
  const saved = read(snapshot)?.[trip];
  return defaults.map((item) => {
    const state = saved?.find((entry) => entry.id === item.id);
    return state && (!state.packed || !!state.carrier)
      ? { ...item, carrier: state.carrier, packed: state.packed }
      : item;
  });
}

export function saveSampleGear(
  trip: "algonquin" | "bruce",
  gear: { id: string; carrier: string; packed: boolean }[],
) {
  fallback = schema.parse({
    ...read(),
    [trip]: gear.map(({ id, carrier, packed }) => ({ id, carrier, packed })),
  });
  try {
    sessionStorage.setItem(key, JSON.stringify(fallback));
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
  listeners.forEach((listener) => listener());
}

export function clearSampleGear() {
  fallback = null;
  try {
    sessionStorage.removeItem(key);
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
  listeners.forEach((listener) => listener());
}
