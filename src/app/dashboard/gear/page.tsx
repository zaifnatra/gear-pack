import { getGearItems } from "@/app/actions/gear"
import { GearClosetView } from "@/components/gear/GearClosetView"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"

interface GearPageProps {
    searchParams?: Promise<{
        intent?: string
        category?: string
    }>
}

export default async function GearPage({ searchParams }: GearPageProps) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        redirect('/login')
    }

    const { data: gearItems } = await getGearItems(user.id)
    const resolvedSearchParams = await searchParams

    return (
        <GearClosetView
            userId={user.id}
            initialItems={gearItems || []}
            initialAddIntent={resolvedSearchParams?.intent === 'add'}
            initialRequestedCategory={resolvedSearchParams?.category || null}
        />
    )
}
