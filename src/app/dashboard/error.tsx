'use client'

import Link from 'next/link'
import { Compass, RotateCcw } from 'lucide-react'

export default function DashboardError({ reset }: { reset: () => void }) {
  return <div role="alert" className="surface mx-auto max-w-xl px-6 py-14 text-center"><Compass size={36} strokeWidth={1.5} className="mx-auto mb-5 text-emerald-700" /><h1 className="font-heading text-2xl font-semibold">A small detour.</h1><p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-neutral-500 dark:text-neutral-400">We couldn’t load this part of your basecamp. Try again in a moment.</p><div className="mt-7 flex flex-wrap justify-center gap-3"><button onClick={reset} className="primary-button"><RotateCcw size={16} />Try again</button><Link href="/dashboard" className="secondary-button">Back to basecamp</Link></div></div>
}
