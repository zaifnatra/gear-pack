import { getApiUser } from '@/lib/supabase/api'
import { parseBody, respond, unauthorized } from '@/lib/api/respond'
import { createReviewedTrip, getTripPlanContext, ReviewedTripSchema } from '@/lib/services/tripPlans'
export async function GET(request: Request) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  if ('response' in auth) return auth.response
  const source = new URL(request.url).searchParams.get('source') || undefined
  return respond(await getTripPlanContext(auth.user.id, source))
}
export async function POST(request: Request) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  if ('response' in auth) return auth.response
  const parsed = await parseBody(request, ReviewedTripSchema)
  if (parsed.response) return parsed.response
  return respond(await createReviewedTrip(auth.user.id, parsed.data))
}
