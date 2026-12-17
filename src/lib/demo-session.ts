import { z } from "zod";
const key = "gearpack-demo-session-v1";
const conversationKey = z
  .string()
  .max(1000)
  .refine((value) => /^(crew:|seller:)/.test(value));
const schema = z.object({
  crewTrip: z.enum(["algonquin", "bruce", "custom"]).optional(),
  activeChat: z
    .discriminatedUnion("kind", [
      z.object({
        kind: z.literal("crew"),
        trip: z.enum(["algonquin", "bruce", "custom"]),
      }),
      z.object({
        kind: z.literal("seller"),
        seller: z.enum(["Alex", "Sam", "Riley", "Jordan"]),
        item: z.enum([
          "Two-person tent",
          "Weekend backpack",
          "Pocket stove",
          "Sleeping bag",
        ]),
      }),
    ])
    .optional(),
  messages: z
    .record(
      conversationKey,
      z
        .array(
          z.object({
            person: z.literal("You"),
            text: z.string().trim().min(1).max(2000),
          }),
        )
        .max(100),
    )
    .refine((value) => Object.keys(value).length <= 30),
  drafts: z
    .record(conversationKey, z.string().max(2000))
    .refine((value) => Object.keys(value).length <= 30),
  reservations: z.partialRecord(
    z.enum(["tent", "backpack", "stove", "sleeping-bag"]),
    z.boolean(),
  ),
});
export type DemoSession = z.infer<typeof schema>;
const empty: DemoSession = { messages: {}, drafts: {}, reservations: {} };
let fallback: string | null = null;
let memoryOnly = false;
const listeners = new Set<() => void>();
export function getDemoSessionSnapshot() {
  if (memoryOnly) return fallback;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return fallback;
  }
}
export const getServerDemoSessionSnapshot = () => null;
export function readDemoSession(raw: string | null): DemoSession {
  try {
    return raw ? schema.parse(JSON.parse(raw)) : empty;
  } catch {
    return empty;
  }
}
export function updateDemoSession(
  update: (previous: DemoSession) => DemoSession,
) {
  const next = schema.parse(update(readDemoSession(getDemoSessionSnapshot())));
  fallback = JSON.stringify(next);
  try {
    sessionStorage.setItem(key, fallback);
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
  listeners.forEach((listener) => listener());
}
export function clearDemoSession() {
  fallback = null;
  try {
    sessionStorage.removeItem(key);
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
  listeners.forEach((listener) => listener());
}
export function subscribeDemoSession(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
