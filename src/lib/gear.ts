export interface ClosetItem {
  id: string
  name: string
  brand: string | null
  weightGrams: number | null
  imageUrl: string | null
  condition: string
  category: { id: string; name: string } | null
}

export type GearSort = 'name' | 'heaviest' | 'lightest'

export function filterGear(items: ClosetItem[], query: string, category: string, sort: GearSort) {
  const search = query.trim().toLowerCase()
  return items.filter(item =>
    (!category || (item.category?.id ?? 'uncategorized') === category) &&
    (!search || [item.name, item.brand, item.category?.name].some(value => value?.toLowerCase().includes(search)))
  ).sort((a, b) => {
    if (sort !== 'name' && (a.weightGrams === null || b.weightGrams === null)) {
      if (a.weightGrams === b.weightGrams) return a.name.localeCompare(b.name)
      return a.weightGrams === null ? 1 : -1
    }
    if (sort === 'heaviest') return (b.weightGrams ?? 0) - (a.weightGrams ?? 0) || a.name.localeCompare(b.name)
    if (sort === 'lightest') return (a.weightGrams ?? 0) - (b.weightGrams ?? 0) || a.name.localeCompare(b.name)
    return a.name.localeCompare(b.name)
  })
}

export function formatWeight(grams: number) {
  return grams >= 1000 ? `${(grams / 1000).toFixed(2)} kg` : `${Math.round(grams)} g`
}

// Neutralize formula prefixes as well as escaping quotes and line breaks.
function csvCell(value: string | number) {
  const text = String(value)
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export function gearToCsv(items: ClosetItem[]) {
  return [
    ['Name', 'Brand', 'Category', 'Weight (g)', 'Condition'],
    ...items.map(item => [item.name, item.brand ?? '', item.category?.name ?? 'Uncategorized', item.weightGrams ?? '', item.condition]),
  ].map(row => row.map(csvCell).join(',')).join('\r\n')
}
