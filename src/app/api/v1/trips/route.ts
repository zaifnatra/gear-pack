import { createTrip, getTripPage } from '@/lib/services/trips'
import { getApiUser } from '@/lib/supabase/api'
import { badRequest, parseBody, respond, unauthorized } from '@/lib/api/respond'
import { TripSchema } from '@/lib/api/schemas'

export async function GET(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const params = new URL(request.url).searchParams
    const filter = params.get('filter') ?? 'all'
    if (!['all', 'upcoming', 'past'].includes(filter)) return badRequest('Invalid trip filter')
    const limit = params.has('limit') ? Number(params.get('limit')) : undefined
    return respond(await getTripPage(auth.user.id, {
        filter: filter as 'all' | 'upcoming' | 'past',
        query: params.get('query') ?? '', cursor: params.get('cursor'), limit,
    }))
}

export async function POST(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const parsed = await parseBody(request, TripSchema)
    if (parsed.response) return parsed.response

    return respond(await createTrip(auth.user.id, parsed.data))
}
