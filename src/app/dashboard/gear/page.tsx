import { getGearItems } from "@/app/actions/gear"
import { GearClosetView } from "@/components/gear/GearClosetView"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"

export default async function GearPage() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        redirect('/login')
    }

    const result = await getGearItems(user.id)
    if (!result.success) throw new Error('Gear closet could not be loaded')
    const gearItems = result.data

    return (
        <GearClosetView
            userId={user.id}
            initialItems={gearItems || []}
        />
    )
}
