import { beforeEach, afterAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cleanDatabase, createTestUser, createTestCategory } from '@/test/db'
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn(async () => session.userId ? { user: { id: session.userId } } : null) }))
import { GET, POST } from '@/app/api/v1/trips/[id]/gear/route'
import { POST as bulk } from '@/app/api/v1/trips/[id]/gear/bulk/route'
import { PATCH, DELETE } from '@/app/api/v1/trip-gear/[id]/route'

describe('trip packing API access', () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>, outsider: typeof owner
  let trip: Awaited<ReturnType<typeof prisma.trip.create>>, row: Awaited<ReturnType<typeof prisma.tripGear.create>>
  const request = (method = 'GET') => new Request(`http://localhost/api/v1/trips/${trip.id}/gear`, { method, ...(method !== 'GET' ? { body: JSON.stringify({ gearId: row.gearId, gearIds: [row.gearId], isPacked: true }), headers: { 'Content-Type': 'application/json' } } : {}) })
  const context = () => ({ params: Promise.resolve({ id: trip.id }) })
  beforeEach(async () => {
    await cleanDatabase(); owner = await createTestUser(); outsider = await createTestUser()
    const category = await createTestCategory()
    const gear = await prisma.gearItem.create({ data: { userId: owner.id, categoryId: category.id, name: 'Crew tent', notes: 'Private closet notes' } })
    trip = await prisma.trip.create({ data: { name: 'Public hike', visibility: 'PUBLIC', organizerId: owner.id, startDate: new Date(), participants: { create: { userId: owner.id, status: 'ACCEPTED' } } } })
    row = await prisma.tripGear.create({ data: { tripId: trip.id, gearId: gear.id, isShared: true, carriedById: owner.id, ownerApproval: 'ACCEPTED', carrierAcceptance: 'ACCEPTED' } })
    session.userId = outsider.id
  })
  afterAll(cleanDatabase)
  it('rejects unauthenticated packing list reads', async () => {
    session.userId = null
    expect((await GET(request(), context())).status).toBe(401)
  })
  it('does not expose a public trip’s packing list to signed-in outsiders', async () => {
    const response = await GET(request(), context())
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toMatch(/Crew tent|Private closet notes/)
  })
  it.each(['INVITED','DECLINED'])('rejects %s membership even with an accepted friendship', async status => {
    await prisma.participant.create({ data: { tripId: trip.id, userId: outsider.id, status: status as 'INVITED' | 'DECLINED' } })
    await prisma.friendship.create({ data: { userId: owner.id, friendId: outsider.id, status: 'ACCEPTED' } })
    expect((await GET(request(), context())).status).toBe(403)
  })
  it('returns safe packing gear to accepted crew members', async () => {
    await prisma.participant.create({ data: { tripId: trip.id, userId: outsider.id, status: 'ACCEPTED' } })
    const response = await GET(request(), context()); expect(response.status).toBe(200)
    const body = await response.json(); expect(body.data[0].gear.name).toBe('Crew tent')
    expect(body.data[0].gear).not.toHaveProperty('notes')
    expect(JSON.stringify(body)).not.toContain('Private closet notes')
  })
  it('also guards every neighboring packing mutation for outsiders', async () => {
    expect((await POST(request('POST'), context())).status).toBe(403)
    expect((await bulk(request('POST'), context())).status).toBe(403)
    const rowContext = { params: Promise.resolve({ id: row.id }) }
    expect((await PATCH(request('PATCH'), rowContext)).status).toBe(403)
    expect((await DELETE(request('DELETE'), rowContext)).status).toBe(403)
    expect(await prisma.tripGear.findUnique({ where: { id: row.id } })).not.toBeNull()
  })
})
