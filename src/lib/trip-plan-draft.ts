import { z } from "zod";
import { isCalendarDay } from "./calendar-date";
const prefix = "gearpack-plan-review-v1:";
const memory = new Map<string, string>();
const choicesMemory = new Map<string, string>();
const keyMemoryOnly = new Set<string>();
const choicesMemoryOnly = new Set<string>();
const listeners = new Set<() => void>();
const validKey = (value: string | null) =>
  !!value &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
const mappedId = z.union([z.string().uuid(), z.literal("")]).optional();
const choicesSchema = z
  .object({
    name: z.string().max(120),
    date: z.string().refine((value) => !value || isCalendarDay(value)),
    friends: z.array(z.string().uuid()).max(50),
    selected: z.array(z.string().uuid()).max(100),
    mapping: z
      .object({
        tent: mappedId,
        headlamp: mappedId,
        mug: mappedId,
        stove: mappedId,
        filter: mappedId,
        pack: mappedId,
      })
      .strict(),
  })
  .strict();
export type TripReviewChoices = z.infer<typeof choicesSchema>;
export function readTripReviewKey(context: string) {
  if (keyMemoryOnly.has(context)) return memory.get(context) || "";
  try {
    const value = sessionStorage.getItem(prefix + context);
    return validKey(value) ? value! : "";
  } catch {
    return memory.get(context) || "";
  }
}
export function ensureTripReviewKey(context: string) {
  if (readTripReviewKey(context)) return;
  const key = crypto.randomUUID();
  memory.set(context, key);
  try {
    sessionStorage.setItem(prefix + context, key);
    keyMemoryOnly.delete(context);
  } catch {
    keyMemoryOnly.add(context);
  }
  listeners.forEach((listener) => listener());
}
export function getTripReviewChoicesSnapshot(context: string) {
  if (choicesMemoryOnly.has(context)) return choicesMemory.get(context) ?? null;
  try {
    return sessionStorage.getItem(prefix + context + ":choices");
  } catch {
    return choicesMemory.get(context) ?? null;
  }
}
export function parseTripReviewChoices(
  raw: string | null,
): TripReviewChoices | null {
  try {
    return raw ? choicesSchema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
export function saveTripReviewChoices(
  context: string,
  choices: TripReviewChoices,
) {
  const raw = JSON.stringify(choicesSchema.parse(choices));
  choicesMemory.set(context, raw);
  try {
    sessionStorage.setItem(prefix + context + ":choices", raw);
    choicesMemoryOnly.delete(context);
  } catch {
    choicesMemoryOnly.add(context);
  }
  listeners.forEach((listener) => listener());
}
export function clearTripReviewKey(context: string) {
  memory.delete(context);
  choicesMemory.delete(context);
  try {
    sessionStorage.removeItem(prefix + context);
    keyMemoryOnly.delete(context);
  } catch {
    keyMemoryOnly.add(context);
  }
  try {
    sessionStorage.removeItem(prefix + context + ":choices");
    choicesMemoryOnly.delete(context);
  } catch {
    choicesMemoryOnly.add(context);
  }
  listeners.forEach((listener) => listener());
}
export function subscribeTripReviewKey(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
