import { isModerator, ReportStatusSchema, updateReportStatus, withdrawReportedListing } from '@/lib/services/moderation'
import { getApiUser } from '@/lib/supabase/api'
import { forbidden, parseBody, respond, unauthorized } from '@/lib/api/respond'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }
export async function PATCH(request: Request, { params }: Params) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  if ('response' in auth) return auth.response
  if (!(await isModerator(auth.user.id))) return forbidden('Moderator access required')
  const parsed = await parseBody(request, z.union([
    z.object({ status: ReportStatusSchema }).strict(),
    z.object({ operation: z.literal('WITHDRAW_LISTING') }).strict(),
  ]))
  if (parsed.response) return parsed.response
  const id = (await params).id
  return respond('operation' in parsed.data ? await withdrawReportedListing(auth.user.id, id) : await updateReportStatus(auth.user.id, id, parsed.data.status))
}
