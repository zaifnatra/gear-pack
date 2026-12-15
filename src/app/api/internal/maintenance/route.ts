import { timingSafeEqual } from 'node:crypto'
import { runMaintenance } from '@/lib/services/accountDeletion'

export const maxDuration = 60

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET
  const provided = request.headers.get('authorization') ?? ''
  const expectedBytes = Buffer.from(`Bearer ${expected ?? ''}`)
  const providedBytes = Buffer.from(provided)
  if (!expected || providedBytes.length !== expectedBytes.length || !timingSafeEqual(providedBytes, expectedBytes)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return Response.json(await runMaintenance())
  } catch {
    console.error(JSON.stringify({ event: 'maintenance_failed' }))
    return Response.json({ error: 'Maintenance failed' }, { status: 503 })
  }
}
