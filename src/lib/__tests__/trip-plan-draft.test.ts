import { afterEach, expect, it, vi } from 'vitest'
import { clearTripReviewKey, ensureTripReviewKey, getTripReviewChoicesSnapshot, parseTripReviewChoices, readTripReviewKey, saveTripReviewChoices } from '../trip-plan-draft'

const context = 'storage-failure-review'
const choices = { name: 'Crew weekend', date: '2027-04-01', friends: [], selected: [], mapping: {} }
afterEach(() => { clearTripReviewKey(context); vi.unstubAllGlobals() })

it('keeps one retry identifier when reads work but storage writes fail', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => {} })
  ensureTripReviewKey(context)
  const first = readTripReviewKey(context)
  expect(first).toMatch(/^[\da-f-]{36}$/)
  ensureTripReviewKey(context)
  expect(readTripReviewKey(context)).toBe(first)
})

it('uses the latest review choices instead of stale readable storage after a failed write', () => {
  const previous = JSON.stringify({ ...choices, name: 'Old plan' })
  vi.stubGlobal('sessionStorage', { getItem: () => previous, setItem: () => { throw new Error('quota') }, removeItem: () => {} })
  saveTripReviewChoices(context, choices)
  expect(parseTripReviewChoices(getTripReviewChoicesSnapshot(context))).toEqual(choices)
})

it('does not resurrect a finished review when browser storage cannot be cleared', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: () => { throw new Error('blocked') },
  })
  ensureTripReviewKey(context)
  const previousKey = readTripReviewKey(context)
  saveTripReviewChoices(context, choices)
  clearTripReviewKey(context)
  expect(readTripReviewKey(context)).toBe('')
  expect(getTripReviewChoicesSnapshot(context)).toBeNull()
  ensureTripReviewKey(context)
  expect(readTripReviewKey(context)).not.toBe(previousKey)
})
