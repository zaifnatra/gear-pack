import { createReport, getModerationReports, isModerator, ReportInputSchema, ReportStatusSchema } from '@/lib/services/moderation'
import { getApiUser } from '@/lib/supabase/api'
import { badRequest, forbidden, parseBody, respond, unauthorized } from '@/lib/api/respond'

export async function POST(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    const parsed = await parseBody(request, ReportInputSchema)
    if (parsed.response) return parsed.response

    return respond(await createReport(auth.user.id, parsed.data))
}

export async function GET(request: Request) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  if ('response' in auth) return auth.response
  if (!(await isModerator(auth.user.id))) return forbidden('Moderator access required')
  const params = new URL(request.url).searchParams
  const status = ReportStatusSchema.safeParse(params.get('status') ?? 'OPEN')
  if (!status.success) return badRequest('Choose a valid review status')
  return respond(await getModerationReports(auth.user.id, status.data, params.get('cursor') ?? undefined))
}
