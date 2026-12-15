import { GearCommitmentSchema, isTripGearAccessible, setGearCommitment } from '@/lib/services/tripGear'
import { getApiUser } from '@/lib/supabase/api'
import { forbidden, parseBody, respond, unauthorized } from '@/lib/api/respond'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }

export async function POST(request: Request, { params }: Params) {
  const auth = await getApiUser(request)
  if (!auth) return unauthorized()
  const { id } = await params
  if (!await isTripGearAccessible(id, auth.user.id))
    return forbidden('Only the organizer, owner, or carrier can manage this gear')
  const parsed = await parseBody(request, z.object({ action: GearCommitmentSchema }).strict())
  if (parsed.response) return parsed.response
  return respond(await setGearCommitment(id, auth.user.id, parsed.data.action))
}
