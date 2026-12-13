export default function DashboardLoading() {
  return <div role="status" aria-label="Loading your basecamp" className="space-y-7"><div className="h-12 w-64 animate-pulse rounded-xl bg-neutral-200 dark:bg-neutral-800" /><div className="h-64 animate-pulse rounded-3xl bg-neutral-200 dark:bg-neutral-800" /><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map(item => <div key={item} className="h-36 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />)}</div><span className="sr-only">Loading your basecamp…</span></div>
}
