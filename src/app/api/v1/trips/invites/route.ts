import { getTripInvitePage } from '@/lib/services/trips'
import { getApiUser } from '@/lib/supabase/api'
import { respond, unauthorized } from '@/lib/api/respond'

export async function GET(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const params = new URL(request.url).searchParams
    return respond(await getTripInvitePage(auth.user.id, {
        cursor: params.get('cursor'),
        limit: params.has('limit') ? Number(params.get('limit')) : undefined,
    }))
}
