// src/app/actions/ai-chat/history.ts
'use server'

import { getActionUserId } from '@/lib/action-auth'
import { getChatHistory as getChatHistoryService } from '@/lib/services/aiChat'
import type { ChatResponse } from '@/lib/ai/chat/types'

export async function getChatHistory(): Promise<ChatResponse[]> {
  const actorId = await getActionUserId()
  if (!actorId) return []
  return getChatHistoryService(actorId)
}
