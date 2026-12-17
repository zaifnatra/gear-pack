import { updateTripImage } from '@/lib/services/trips'
import { getApiUser } from '@/lib/supabase/api'
import { parseBody, respond, unauthorized } from '@/lib/api/respond'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }

const ImageSchema = z.object({
    imageUrl: z.string().url().max(2048),
    expectedImageUrl: z.string().url().max(2048).nullable().optional(),
})

export async function PATCH(request: Request, { params }: Params) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const { id } = await params
    const parsed = await parseBody(request, ImageSchema)
    if (parsed.response) return parsed.response

    return respond(await updateTripImage(id, parsed.data.imageUrl, auth.user.id, parsed.data.expectedImageUrl))
}
