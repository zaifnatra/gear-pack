'use client'

import { useState, useEffect } from 'react'
import { Search } from 'lucide-react'
import { SearchDialog } from './SearchDialog'

export function GlobalSearchTrigger({ currentUserId }: { currentUserId: string }) {
  const [isOpen, setIsOpen] = useState(false)
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setIsOpen(open => !open) }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])
  return <><button aria-label="Search gear, trips, and people" aria-haspopup="dialog" onClick={() => setIsOpen(true)} className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 text-sm text-neutral-500 hover:border-emerald-300 dark:border-neutral-800 dark:bg-neutral-900 md:w-full md:max-w-md"><Search size={17} /><span className="hidden flex-1 text-left md:block">Search your basecamp…</span><kbd className="hidden rounded border border-neutral-200 px-1.5 py-0.5 text-[10px] dark:border-neutral-700 md:block">⌘ / Ctrl K</kbd></button>{isOpen && <SearchDialog isOpen onClose={() => setIsOpen(false)} currentUserId={currentUserId} />}</>
}
