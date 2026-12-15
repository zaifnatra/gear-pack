import { getApiUser } from '@/lib/supabase/api'
import { parseBody, respond, unauthorized } from '@/lib/api/respond'
import { applyPlannedKit, getTripPlanContext } from '@/lib/services/tripPlans'
import { z } from 'zod'
const schema = z.object({ gearIds: z.array(z.string().uuid()).min(1).max(100) }).strict()
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  return respond(await getTripPlanContext(auth.user.id, undefined, (await context.params).id))
}
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  const parsed = await parseBody(request, schema)
  if (parsed.response) return parsed.response
  return respond(await applyPlannedKit(auth.user.id, (await context.params).id, parsed.data.gearIds))
}
