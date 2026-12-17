import { SettingsView } from './SettingsView'
import Link from 'next/link'
import { getActionUserId } from '@/lib/action-auth'
import { isModerator } from '@/lib/services/moderation'

export const metadata = {
    title: 'Settings | Gear-Pack',
    description: 'Manage your account settings',
}

export default async function SettingsPage() {
    const actorId = await getActionUserId()
    const moderator = actorId ? await isModerator(actorId) : false
    return (
        <div className="container mx-auto max-w-5xl p-6">
            <SettingsView actorId={actorId || undefined} />
            <nav aria-label="Safety settings" className="mt-6 flex flex-wrap gap-6 border-t border-neutral-200 pt-4 text-sm"><Link href="/dashboard/settings/blocked" className="min-h-11 py-3 text-emerald-700">Blocked users</Link>{moderator && <Link href="/dashboard/moderation" className="min-h-11 py-3 text-emerald-700">Review reports</Link>}</nav>
        </div>
    )
}
