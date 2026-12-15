import type { BackboardRun } from '@/lib/ai/chat/types'

const BACKBOARD_API_URL = process.env.BACKBOARD_API_URL || "https://app.backboard.io/api"

/**
 * Generic fetch wrapper for Backboard API
 */
export const BACKBOARD_REQUEST_TIMEOUT_MS = 20_000

async function backboardFetch(endpoint: string, options: RequestInit = {}) {
    if (!process.env.BACKBOARD_API_KEY) throw new Error('PackBot is not configured')
    const headers = new Headers(options.headers)
    headers.set('X-API-Key', process.env.BACKBOARD_API_KEY)
    const method = options.method?.toUpperCase() || 'GET'
    if (!(options.body instanceof FormData) && method !== 'GET' && method !== 'HEAD') {
        headers.set('Content-Type', 'application/json')
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), BACKBOARD_REQUEST_TIMEOUT_MS)
    const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
    try {
        const response = await fetch(`${BACKBOARD_API_URL}${endpoint}`, { ...options, headers, signal })
        if (!response.ok) {
            // Do not read/log provider error bodies: they can echo submitted private context.
            console.error(JSON.stringify({ event: 'backboard_http_error', status: response.status }))
            throw new Error('PackBot provider request failed')
        }
        const body = await response.text()
        if (!body) return {}
        try { return JSON.parse(body) } catch { throw new Error('PackBot provider response was invalid') }
    } catch {
        if (signal.aborted) {
            console.error(JSON.stringify({ event: 'backboard_request_aborted' }))
            throw new Error('PackBot request timed out or was cancelled')
        }
        throw new Error('PackBot provider request failed')
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Creates a new Thread
 */
export async function createThread(assistantId?: string) {
    try {
        const asstId = assistantId || await getAssistantId()
        const res = await backboardFetch(`/assistants/${asstId}/threads`, {
            method: 'POST',
            body: JSON.stringify({})
        })
        return res.thread_id
    } catch {
        console.error(JSON.stringify({ event: 'backboard_thread_creation_failed' }))
        return null
    }
}

/**
 * Adds a message to a thread and triggers the assistant
 * Returns the Run object (or message object acting as run)
 */
export async function addMessage(threadId: string, role: 'user' | 'system', content: string) {
    // Backboard requires Multipart/Form-Data for messages
    const formData = new FormData()
    formData.append("role", role)
    formData.append("content", content)

    const res = await backboardFetch(`/threads/${threadId}/messages`, {
        method: 'POST',
        body: formData
    })
    return res // This is the "Run" object based on debug logs
}

// createRun is NOT needed as addMessage triggers it.
// We keep submitToolOutputs as that is still required for tool handling.


/**
 * Submits the complete tool-output batch to its originating run
 */
export async function submitToolOutputs(threadId: string, runId: string, toolOutputs: { tool_call_id: string, output: string }[], signal?: AbortSignal) {
    if (!runId || !toolOutputs.length) throw new Error('PackBot tool response is missing its run')
    return backboardFetch(`/threads/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/submit-tool-outputs`, {
        method: 'POST',
        body: JSON.stringify({ tool_outputs: toolOutputs }),
        signal,
    })
}

function responseContent(content: BackboardRun['content']): string {
    if (Array.isArray(content)) return content.map(c => c.text?.value || '').join('\n')
    return typeof content === 'string' ? content : ''
}

/** Refresh only this turn; never substitute an older assistant response from the thread. */
export async function getRunState(threadId: string, run: BackboardRun, signal?: AbortSignal): Promise<BackboardRun | null> {
    const runId = run.run_id
    const messageId = run.message_id || run.id
    if (!runId && !messageId) throw new Error('PackBot response is missing its identity')
    const thread = await backboardFetch(`/threads/${encodeURIComponent(threadId)}`, { signal })
    const messages: BackboardRun[] = Array.isArray(thread.messages) ? thread.messages : []
    return messages.findLast(message => message.role === 'assistant' && (
        (runId && message.run_id === runId) ||
        (messageId && (message.message_id === messageId || message.id === messageId))
    )) ?? null
}

export async function getLatestResponse(threadId: string, run: BackboardRun): Promise<string> {
    const current = await getRunState(threadId, run)
    if (current?.status?.toLowerCase() !== 'completed') throw new Error('PackBot response is not complete')
    const content = responseContent(current.content)
    if (!content.trim()) throw new Error('PackBot returned an empty response')
    return content
}

export { responseContent }

/**
 * Gets the full thread history
 */
export async function getThreadHistory(threadId: string) {
    try {
        const threadData = await backboardFetch(`/threads/${threadId}`)
        return threadData.messages || []
    } catch {
        console.error(JSON.stringify({ event: 'backboard_history_failed' }))
        return []
    }
}

/**
 * Gets or sets an ephemeral Assistant ID
 * Since we want to configure it with specific tools/instructions,
 * we might need to create it once or use a predefined one.
 * For MVP, let's assume valid ID is provided in ENV.
 */
export async function getAssistantId() {
    if (process.env.BACKBOARD_ASSISTANT_ID) {
        return process.env.BACKBOARD_ASSISTANT_ID
    }
    throw new Error("BACKBOARD_ASSISTANT_ID is missing.")
}

// Export fetcher for specialized use if needed
export { backboardFetch }
