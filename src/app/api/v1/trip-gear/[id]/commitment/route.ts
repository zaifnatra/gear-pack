import { GearCommitmentSchema, isTripGearAccessible, setGearCommitment } from '@/lib/services/tripGear'
import { getApiUser } from '@/lib/supabase/api'
import { forbidden, parseBody, respond, unauthorized } from '@/lib/api/respond'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }

export async function POST(request: Request, { params }: Params) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  if ('response' in auth) return auth.response
  const { id } = await params
  const parsed = await parseBody(request, z.object({ action: GearCommitmentSchema }).strict())
  if (parsed.response) return parsed.response
  if (!await isTripGearAccessible(id, auth.user.id, parsed.data.action))
    return forbidden('Only the organizer, owner, or carrier can manage this gear')
  return respond(await setGearCommitment(id, auth.user.id, parsed.data.action))
}
