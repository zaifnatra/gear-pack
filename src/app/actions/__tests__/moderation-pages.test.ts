import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser } from '@/test/db'
import { getModerationReports } from '@/lib/services/moderation'
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn(async () => session.userId ? { user: { id: session.userId } } : null) }))
import { GET } from '@/app/api/v1/reports/route'
beforeEach(cleanDatabase)
afterAll(async () => { await cleanDatabase(); vi.unstubAllEnvs() })
async function fixture() {
  const actor = await createTestUser(), reporter = await createTestUser(), target = await createTestUser()
  vi.stubEnv('GEARPACK_MODERATOR_IDS', actor.id)
  for (let i = 0; i < 32; i++) await prisma.report.create({ data: { reporterId: reporter.id, targetType: 'USER', targetId: target.id, reason: `Report ${i}`, createdAt: new Date('2026-01-01') } })
  return { actor, reporter, target }
}
it.each(['delete', 'status'] as const)('continues tied-date pages after anchor %s', async change => {
  const { actor } = await fixture()
  const ordered = await prisma.report.findMany({ orderBy: { id: 'desc' } })
  const first = await getModerationReports(actor.id)
  expect(first.data?.map(row => row.id)).toEqual(ordered.slice(0, 25).map(row => row.id))
  expect(first.nextCursor).toEqual(expect.any(String))
  const anchor = ordered[24]
  if (change === 'delete') await prisma.report.delete({ where: { id: anchor.id } })
  else await prisma.report.update({ where: { id: anchor.id }, data: { status: 'REVIEWED' } })
  const second = await getModerationReports(actor.id, 'OPEN', first.nextCursor!)
  expect(second.data?.map(row => row.id)).toEqual(ordered.slice(25).map(row => row.id))
  expect(second.nextCursor).toBeNull()
})
it('keeps new cursor usable after reporter deletion removes its anchor', async () => {
  const { actor, reporter } = await fixture()
  const first = await getModerationReports(actor.id)
  const survivor = await createTestUser()
  const remaining = await prisma.report.create({ data: { reporterId: survivor.id, targetType: 'USER', targetId: actor.id, reason: 'Older', createdAt: new Date('2025-01-01') } })
  await prisma.user.delete({ where: { id: reporter.id } })
  expect(await getModerationReports(actor.id, 'OPEN', first.nextCursor!)).toMatchObject({ success: true, data: [{ id: remaining.id }], nextCursor: null })
})
it('accepts legacy IDs when status changed and requests refresh after deletion', async () => {
  const { actor } = await fixture()
  const rows = await prisma.report.findMany({ orderBy: { id: 'desc' } }), anchor = rows[24]
  await prisma.report.update({ where: { id: anchor.id }, data: { status: 'DISMISSED' } })
  expect((await getModerationReports(actor.id, 'OPEN', anchor.id)).data?.map(row => row.id)).toEqual(rows.slice(25).map(row => row.id))
  await prisma.report.delete({ where: { id: anchor.id } })
  expect(await getModerationReports(actor.id, 'OPEN', anchor.id)).toMatchObject({ code: 'CONFLICT' })
})
it('binds new cursors to actor/status and rejects malformed or oversized options', async () => {
  const { actor } = await fixture(), other = await createTestUser()
  vi.stubEnv('GEARPACK_MODERATOR_IDS', `${actor.id},${other.id}`)
  const first = await getModerationReports(actor.id)
  for (const result of [
    await getModerationReports(other.id, 'OPEN', first.nextCursor!),
    await getModerationReports(actor.id, 'REVIEWED', first.nextCursor!),
    await getModerationReports(actor.id, 'OPEN', 'bad'),
    await getModerationReports(actor.id, 'OPEN', 'a'.repeat(501)),
  ]) expect(result).toMatchObject({ success: false, code: 'BAD_REQUEST' })
  await prisma.accountDeletionJob.create({ data: { userId: actor.id } })
  expect(await getModerationReports(actor.id, 'OPEN', first.nextCursor!)).toMatchObject({ code: 'FORBIDDEN' })
})
it('native API exposes keyset cursors and stable invalid/stale statuses', async () => {
  const { actor } = await fixture(); session.userId = actor.id
  const first = await GET(new Request('http://localhost/api/v1/reports'))
  expect(first.status).toBe(200)
  const body = await first.json(), anchor = body.data.at(-1).id
  await prisma.report.delete({ where: { id: anchor } })
  expect((await GET(new Request(`http://localhost/api/v1/reports?cursor=${encodeURIComponent(body.nextCursor)}`))).status).toBe(200)
  expect((await GET(new Request(`http://localhost/api/v1/reports?cursor=${anchor}`))).status).toBe(409)
  expect((await GET(new Request('http://localhost/api/v1/reports?cursor=bad'))).status).toBe(400)
})
