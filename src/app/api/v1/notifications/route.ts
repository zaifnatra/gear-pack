import { getNotifications, NotificationPageSchema } from '@/lib/services/notifications'
import { getApiUser } from '@/lib/supabase/api'
import { badRequest, respond, unauthorized } from '@/lib/api/respond'

export async function GET(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const params = new URL(request.url).searchParams
    const parsed = NotificationPageSchema.safeParse({
      ...(params.has('cursor') ? { cursor: params.get('cursor') } : {}),
      ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}),
    })
    if (!parsed.success) return badRequest('Choose a valid notification page')
    return respond(await getNotifications(auth.user.id, parsed.data))
}
