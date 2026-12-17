import { AIAccountUnavailableError, AIRateLimitError, getChatHistory } from '@/lib/services/aiChat'
import { getApiUser } from '@/lib/supabase/api'
import { forbidden, tooManyRequests, unauthorized } from '@/lib/api/respond'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
    const auth = await getApiUser(request)
    if (!auth) return unauthorized()
    if ('response' in auth) return auth.response

    try {
        const history = await getChatHistory(auth.user.id)
        return NextResponse.json({ success: true, data: history })
    } catch (error) {
        if (error instanceof AIAccountUnavailableError) return forbidden(error.message)
        if (error instanceof AIRateLimitError) return tooManyRequests(error.message)
        console.error('Failed to fetch chat history:', error)
        return NextResponse.json({ success: false, error: 'Failed to fetch chat history' }, { status: 502 })
    }
}
