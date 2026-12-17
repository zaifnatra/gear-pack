import { isTripGearAccessible, removeGearFromTrip, updateTripGear } from '@/lib/services/tripGear'
import { getApiUser } from '@/lib/supabase/api'
import { forbidden, parseBody, respond, unauthorized } from '@/lib/api/respond'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }

const PackedSchema = z.object({
    isPacked: z.boolean().optional(),
    quantity: z.number().int().min(1).max(100).optional(),
    carriedById: z.string().min(1).max(100).optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'Choose a change')

export async function PATCH(request: Request, { params }: Params) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const { id } = await params
    if (!await isTripGearAccessible(id, auth.user.id)) {
        return forbidden('Only trip participants can modify the gear list')
    }

    const parsed = await parseBody(request, PackedSchema)
    if (parsed.response) return parsed.response

    return respond(await updateTripGear(id, auth.user.id, parsed.data))
}

export async function DELETE(request: Request, { params }: Params) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const { id } = await params
    if (!await isTripGearAccessible(id, auth.user.id)) {
        return forbidden('Only trip participants can modify the gear list')
    }

    const result = await removeGearFromTrip(id, auth.user.id)
    return respond({ success: result.success, ...(result.error ? { error: result.error } : {}) })
}
