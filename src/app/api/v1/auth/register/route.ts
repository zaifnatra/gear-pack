import { register } from '@/lib/services/auth'
import { getClientIp, parseBody, respond, tooManyRequests } from '@/lib/api/respond'
import { checkRateLimit } from '@/lib/rate-limit'
import { RegistrationSchema as RegisterSchema } from '@/lib/auth-schemas'

export async function POST(request: Request) {
    const { allowed } = await checkRateLimit(`api:register:${getClientIp(request)}`, 5, 15 * 60 * 1000)
    if (!allowed) return tooManyRequests('Too many registration attempts. Please try again later.')

    const parsed = await parseBody(request, RegisterSchema)
    if (parsed.response) return parsed.response

    return respond(await register(parsed.data))
}
