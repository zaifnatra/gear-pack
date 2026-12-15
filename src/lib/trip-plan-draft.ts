import { z } from 'zod'
const prefix = 'gearpack-plan-review-v1:'
const memory = new Map<string, string>()
const choicesMemory = new Map<string, string>()
const listeners = new Set<() => void>()
const validKey = (value: string | null) => !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
const mappedId = z.union([z.string().uuid(), z.literal('')]).optional()
const choicesSchema = z.object({
  name: z.string().max(120),
  date: z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/).refine(value => !value || Number.isFinite(Date.parse(value))),
  friends: z.array(z.string().uuid()).max(50),
  selected: z.array(z.string().uuid()).max(100),
  mapping: z.object({ tent: mappedId, headlamp: mappedId, mug: mappedId, stove: mappedId, filter: mappedId, pack: mappedId }).strict(),
}).strict()
export type TripReviewChoices = z.infer<typeof choicesSchema>
export function readTripReviewKey(context: string) {
  try { const value = sessionStorage.getItem(prefix + context); return validKey(value) ? value! : '' } catch { return memory.get(context) || '' }
}
export function ensureTripReviewKey(context: string) {
  if (readTripReviewKey(context)) return
  const key = crypto.randomUUID()
  memory.set(context, key)
  try { sessionStorage.setItem(prefix + context, key) } catch { /* Keep the in-memory key until this page closes. */ }
  listeners.forEach(listener => listener())
}
export function getTripReviewChoicesSnapshot(context: string) {
  try { return sessionStorage.getItem(prefix + context + ':choices') } catch { return choicesMemory.get(context) ?? null }
}
export function parseTripReviewChoices(raw: string | null): TripReviewChoices | null {
  try { return raw ? choicesSchema.parse(JSON.parse(raw)) : null } catch { return null }
}
export function saveTripReviewChoices(context: string, choices: TripReviewChoices) {
  const raw = JSON.stringify(choicesSchema.parse(choices))
  choicesMemory.set(context, raw)
  try { sessionStorage.setItem(prefix + context + ':choices', raw) } catch { /* Preserve this tab's choices when browser storage is unavailable. */ }
  listeners.forEach(listener => listener())
}
export function clearTripReviewKey(context: string) {
  memory.delete(context); choicesMemory.delete(context)
  try { sessionStorage.removeItem(prefix + context); sessionStorage.removeItem(prefix + context + ':choices') } catch { /* Both memory entries were cleared. */ }
  listeners.forEach(listener => listener())
}
export function subscribeTripReviewKey(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }
