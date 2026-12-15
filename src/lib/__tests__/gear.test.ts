import { describe, it, expect } from 'vitest'
import { filterGear, gearToCsv, formatWeight, type ClosetItem } from '../gear'

const tent: ClosetItem = { id: '1', name: 'Trail Tent', brand: 'MSR', weightGrams: 1200, category: { id: 'shelter', name: 'Shelter' }, condition: 'GOOD', imageUrl: null }
const layer: ClosetItem = { ...tent, id: '2', name: 'Warm layer', brand: 'Patagonia', category: { id: 'clothes', name: 'Clothing' }, weightGrams: 300 }
const unknown: ClosetItem = { ...tent, id: '3', name: 'Unweighed item', category: null, weightGrams: null }

describe('gear discovery and export', () => {
  it('combines case-insensitive search with category filters', () => {
    expect(filterGear([tent, layer], '  msr ', 'shelter', 'name')).toEqual([tent])
    expect(filterGear([tent, layer], 'MSR', 'clothes', 'name')).toEqual([])
    expect(filterGear([unknown], '', 'uncategorized', 'name')).toEqual([unknown])
  })
  it('sorts known weights and keeps unknown weights last without mutating inventory', () => {
    const items = [tent, unknown, layer]
    expect(filterGear(items, '', '', 'lightest')).toEqual([layer, tent, unknown])
    expect(filterGear(items, '', '', 'heaviest')).toEqual([tent, layer, unknown])
    expect(items).toEqual([tent, unknown, layer])
  })
  it('exports quoted multiline data and neutralizes spreadsheet formulas', () => {
    const csv = gearToCsv([{ ...tent, name: '=HYPERLINK("bad")', brand: 'A, B\nC' }])
    expect(csv).toContain(`"'=HYPERLINK(""bad"")"`)
    expect(csv).toContain('"A, B\nC"')
    expect(gearToCsv([unknown])).toContain('"Uncategorized","","GOOD"')
  })
  it('formats grams and kilograms consistently', () => {
    expect(formatWeight(0)).toBe('0 g')
    expect(formatWeight(985)).toBe('985 g')
    expect(formatWeight(1250)).toBe('1.25 kg')
  })
})
