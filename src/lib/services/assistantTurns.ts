import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

export const ASSISTANT_TURN_LEASE_SECONDS = 180
export class AITurnBusyError extends Error {
  constructor(message = 'PackBot is still answering your last message. Wait a moment, then send this message again.') {
    super(message)
    this.name = 'AITurnBusyError'
  }
}

/** Atomic across instances; no transaction stays open during a provider request. */
export async function acquireAssistantTurn(userId: string): Promise<string | null> {
  const token = randomUUID()
  const rows = await prisma.$queryRaw<{ token: string }[]>`
    INSERT INTO "AssistantTurnLease" ("userId", "token", "expiresAt")
    VALUES (${userId}, ${token}, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + (${ASSISTANT_TURN_LEASE_SECONDS}::int * INTERVAL '1 second'))
    ON CONFLICT ("userId") DO UPDATE SET "token" = EXCLUDED."token", "expiresAt" = EXCLUDED."expiresAt"
    WHERE "AssistantTurnLease"."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
    RETURNING "token"
  `
  return rows[0]?.token ?? null
}

export async function assertAssistantTurn(userId: string, token: string) {
  const rows = await prisma.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "AssistantTurnLease"
    WHERE "userId" = ${userId} AND "token" = ${token} AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
  `
  if (!rows.length) throw new AITurnBusyError('Your PackBot request expired. Please send your message again.')
}

/** The lease row lock fences writes against expired-token takeover. */
export async function persistAssistantTurn(userId: string, token: string, data: Prisma.UserUpdateInput) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ userId: string }[]>`
      SELECT "userId" FROM "AssistantTurnLease"
      WHERE "userId" = ${userId} AND "token" = ${token} AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      FOR UPDATE
    `
    if (!rows.length) throw new AITurnBusyError('Your PackBot request expired. Please send your message again.')
    return tx.user.update({ where: { id: userId }, data })
  })
}

/** A stale worker can never release a newer worker's lease. */
export async function releaseAssistantTurn(userId: string, token: string) {
  try { await prisma.assistantTurnLease.deleteMany({ where: { userId, token } }) }
  catch { console.error(JSON.stringify({ event: 'assistant_turn_release_failed' })) }
}
