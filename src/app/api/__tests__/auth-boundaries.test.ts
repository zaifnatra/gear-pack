import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase/api', () => ({ getApiUser: vi.fn().mockResolvedValue(null), getBearerToken: vi.fn().mockReturnValue(null) }))
import * as route0 from '@/app/api/v1/account/route'
import * as route1 from '@/app/api/v1/ai/chat/route'
import * as route2 from '@/app/api/v1/ai/history/route'
import * as route3 from '@/app/api/v1/auth/logout/route'
import * as route4 from '@/app/api/v1/auth/sync/route'
import * as route5 from '@/app/api/v1/categories/route'
import * as route6 from '@/app/api/v1/conversations/[id]/archive/route'
import * as route7 from '@/app/api/v1/conversations/[id]/messages/route'
import * as route8 from '@/app/api/v1/conversations/[id]/read/route'
import * as route9 from '@/app/api/v1/conversations/route'
import * as route10 from '@/app/api/v1/friends/requests/[id]/respond/route'
import * as route11 from '@/app/api/v1/friends/requests/[id]/route'
import * as route12 from '@/app/api/v1/friends/requests/route'
import * as route13 from '@/app/api/v1/friends/requests/sent/route'
import * as route14 from '@/app/api/v1/friends/route'
import * as route15 from '@/app/api/v1/gear/[id]/route'
import * as route16 from '@/app/api/v1/gear/route'
import * as route17 from '@/app/api/v1/me/route'
import * as route18 from '@/app/api/v1/messages/[id]/reactions/route'
import * as route19 from '@/app/api/v1/messages/[id]/route'
import * as route20 from '@/app/api/v1/messages/unread-count/route'
import * as route21 from '@/app/api/v1/notifications/[id]/read/route'
import * as route22 from '@/app/api/v1/notifications/read-all/route'
import * as route23 from '@/app/api/v1/notifications/route'
import * as route24 from '@/app/api/v1/notifications/unread-count/route'
import * as route25 from '@/app/api/v1/reports/route'
import * as route26 from '@/app/api/v1/search/route'
import * as route27 from '@/app/api/v1/trip-gear/[id]/route'
import * as route28 from '@/app/api/v1/trips/[id]/conversation/route'
import * as route29 from '@/app/api/v1/trips/[id]/gear/bulk/route'
import * as route30 from '@/app/api/v1/trips/[id]/gear/route'
import * as route31 from '@/app/api/v1/trips/[id]/image/route'
import * as route32 from '@/app/api/v1/trips/[id]/invite/route'
import * as route33 from '@/app/api/v1/trips/[id]/respond/route'
import * as route34 from '@/app/api/v1/trips/[id]/route'
import * as route35 from '@/app/api/v1/trips/friends/route'
import * as route36 from '@/app/api/v1/trips/invites/route'
import * as route37 from '@/app/api/v1/trips/route'
import * as route38 from '@/app/api/v1/users/[id]/block/route'
import * as route39 from '@/app/api/v1/users/[id]/gear/route'
import * as route40 from '@/app/api/v1/users/[id]/route'
import * as route41 from '@/app/api/v1/users/search/route'
import * as route42 from '@/app/api/v1/weather/route'

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>
const cases: [string, Handler, string][] = [
  ['DELETE /api/v1/account', route0.DELETE, 'DELETE'],
  ['POST /api/v1/ai/chat', route1.POST, 'POST'],
  ['GET /api/v1/ai/history', route2.GET, 'GET'],
  ['POST /api/v1/auth/logout', route3.POST, 'POST'],
  ['POST /api/v1/auth/sync', route4.POST, 'POST'],
  ['GET /api/v1/categories', route5.GET, 'GET'],
  ['POST /api/v1/conversations/[id]/archive', route6.POST, 'POST'],
  ['GET /api/v1/conversations/[id]/messages', route7.GET, 'GET'],
  ['POST /api/v1/conversations/[id]/messages', route7.POST, 'POST'],
  ['POST /api/v1/conversations/[id]/read', route8.POST, 'POST'],
  ['GET /api/v1/conversations', route9.GET, 'GET'],
  ['POST /api/v1/conversations', route9.POST, 'POST'],
  ['POST /api/v1/friends/requests/[id]/respond', route10.POST, 'POST'],
  ['DELETE /api/v1/friends/requests/[id]', route11.DELETE, 'DELETE'],
  ['GET /api/v1/friends/requests', route12.GET, 'GET'],
  ['POST /api/v1/friends/requests', route12.POST, 'POST'],
  ['GET /api/v1/friends/requests/sent', route13.GET, 'GET'],
  ['GET /api/v1/friends', route14.GET, 'GET'],
  ['PATCH /api/v1/gear/[id]', route15.PATCH, 'PATCH'],
  ['DELETE /api/v1/gear/[id]', route15.DELETE, 'DELETE'],
  ['GET /api/v1/gear', route16.GET, 'GET'],
  ['POST /api/v1/gear', route16.POST, 'POST'],
  ['GET /api/v1/me', route17.GET, 'GET'],
  ['PATCH /api/v1/me', route17.PATCH, 'PATCH'],
  ['POST /api/v1/messages/[id]/reactions', route18.POST, 'POST'],
  ['PATCH /api/v1/messages/[id]', route19.PATCH, 'PATCH'],
  ['DELETE /api/v1/messages/[id]', route19.DELETE, 'DELETE'],
  ['GET /api/v1/messages/unread-count', route20.GET, 'GET'],
  ['POST /api/v1/notifications/[id]/read', route21.POST, 'POST'],
  ['POST /api/v1/notifications/read-all', route22.POST, 'POST'],
  ['GET /api/v1/notifications', route23.GET, 'GET'],
  ['GET /api/v1/notifications/unread-count', route24.GET, 'GET'],
  ['POST /api/v1/reports', route25.POST, 'POST'],
  ['GET /api/v1/search', route26.GET, 'GET'],
  ['PATCH /api/v1/trip-gear/[id]', route27.PATCH, 'PATCH'],
  ['DELETE /api/v1/trip-gear/[id]', route27.DELETE, 'DELETE'],
  ['POST /api/v1/trips/[id]/conversation', route28.POST, 'POST'],
  ['POST /api/v1/trips/[id]/gear/bulk', route29.POST, 'POST'],
  ['GET /api/v1/trips/[id]/gear', route30.GET, 'GET'],
  ['POST /api/v1/trips/[id]/gear', route30.POST, 'POST'],
  ['PATCH /api/v1/trips/[id]/image', route31.PATCH, 'PATCH'],
  ['POST /api/v1/trips/[id]/invite', route32.POST, 'POST'],
  ['POST /api/v1/trips/[id]/respond', route33.POST, 'POST'],
  ['GET /api/v1/trips/[id]', route34.GET, 'GET'],
  ['DELETE /api/v1/trips/[id]', route34.DELETE, 'DELETE'],
  ['GET /api/v1/trips/friends', route35.GET, 'GET'],
  ['GET /api/v1/trips/invites', route36.GET, 'GET'],
  ['GET /api/v1/trips', route37.GET, 'GET'],
  ['POST /api/v1/trips', route37.POST, 'POST'],
  ['POST /api/v1/users/[id]/block', route38.POST, 'POST'],
  ['DELETE /api/v1/users/[id]/block', route38.DELETE, 'DELETE'],
  ['GET /api/v1/users/[id]/gear', route39.GET, 'GET'],
  ['GET /api/v1/users/[id]', route40.GET, 'GET'],
  ['GET /api/v1/users/search', route41.GET, 'GET'],
  ['GET /api/v1/weather', route42.GET, 'GET'],
]
describe('every authenticated API endpoint', () => {
  it.each(cases)('%s rejects requests without a session', async (_name, handler, method) => {
    const response = await handler(new Request('http://localhost/api/v1/test', { method }), { params: Promise.resolve({ id: 'missing' }) })
    expect(response.status).toBe(401)
  })
})
