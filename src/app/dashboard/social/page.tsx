import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getFriends, getPendingRequests, getSentRequests } from '@/app/actions/social'
import { SocialDashboardView } from '@/components/social/SocialDashboardView'

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
    const { view } = await searchParams
    const initialView = view === 'requests' || view === 'search' ? view : 'friends'
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        redirect('/login')
    }

    const [friends, requests, sentRequests] = await Promise.all([
        getFriends(user.id), getPendingRequests(user.id), getSentRequests(user.id),
    ])
    if (!friends.success || !requests.success || !sentRequests.success) throw new Error('Could not load friends')

    return (
        <SocialDashboardView
            key={`${user.id}:${initialView}`}
            initialView={initialView}
            userId={user.id}
            friends={friends.data || []}
            requests={requests.data || []}
            sentRequests={sentRequests.data || []}
        />
    )
}
