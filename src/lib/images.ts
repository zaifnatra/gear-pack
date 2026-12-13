/** Match the image optimizer's configured hosts; other URLs render directly. */
export function canOptimizeImage(source: string) {
  if (source.startsWith('/') && !source.startsWith('//')) return true
  try {
    const url = new URL(source)
    return url.protocol === 'https:' && (url.hostname.endsWith('.supabase.co') || url.hostname === 'images.unsplash.com')
  } catch { return false }
}
