import { createGearItem, getGearItems } from '@/lib/services/gear'
import { getApiUser } from '@/lib/supabase/api'
import { parseBody, respond, unauthorized } from '@/lib/api/respond'
import { GearSchema } from '@/lib/api/schemas'

export async function GET(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    return respond(await getGearItems(auth.user.id))
}

export async function POST(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const parsed = await parseBody(request, GearSchema)
    if (parsed.response) return parsed.response

    return respond(await createGearItem(auth.user.id, parsed.data))
}
