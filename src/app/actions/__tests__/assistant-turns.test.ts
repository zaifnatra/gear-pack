import { afterAll, beforeEach, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { acquireAssistantTurn, assertAssistantTurn, persistAssistantTurn, releaseAssistantTurn, AITurnBusyError } from '@/lib/services/assistantTurns'
beforeEach(cleanDatabase)
afterAll(cleanDatabase)
it('allows exactly one acquisition across concurrent workers and isolates users', async () => {
  const user = await createTestUser()
  const tokens = await Promise.all(Array.from({ length: 8 }, () => acquireAssistantTurn(user.id)))
  expect(tokens.filter(Boolean)).toHaveLength(1)
  expect((await prisma.assistantTurnLease.findUniqueOrThrow({ where: { userId: user.id } })).expiresAt.getTime()).toBeGreaterThan(Date.now() + 170_000)
  const other = await createTestUser()
  expect(await acquireAssistantTurn(other.id)).toBeTruthy()
})
it('recovers expired leases and prevents stale release or persistence', async () => {
  const user = await createTestUser()
  const stale = (await acquireAssistantTurn(user.id))!
  await prisma.assistantTurnLease.update({ where: { userId: user.id }, data: { expiresAt: new Date(0) } })
  const current = (await acquireAssistantTurn(user.id))!
  expect(current).not.toBe(stale)
  await releaseAssistantTurn(user.id, stale)
  expect(await acquireAssistantTurn(user.id)).toBeNull()
  await expect(persistAssistantTurn(user.id, stale, { backboardThreadId: 'stale-thread', preferences: { stale: true } })).rejects.toBeInstanceOf(AITurnBusyError)
  await persistAssistantTurn(user.id, current, { backboardThreadId: 'current-thread', preferences: { current: true } })
  expect(await prisma.user.findUnique({ where: { id: user.id } })).toMatchObject({ backboardThreadId: 'current-thread', preferences: { current: true } })
  await releaseAssistantTurn(user.id, current)
  expect(await acquireAssistantTurn(user.id)).toBeTruthy()
})
it('rejects expired ownership even before takeover', async () => {
  const user = await createTestUser()
  const token = (await acquireAssistantTurn(user.id))!
  await assertAssistantTurn(user.id, token)
  await prisma.assistantTurnLease.update({ where: { userId: user.id }, data: { expiresAt: new Date(0) } })
  await expect(assertAssistantTurn(user.id, token)).rejects.toBeInstanceOf(AITurnBusyError)
  await expect(persistAssistantTurn(user.id, token, { backboardThreadId: 'expired' })).rejects.toBeInstanceOf(AITurnBusyError)
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).backboardThreadId).toBeNull()
})
