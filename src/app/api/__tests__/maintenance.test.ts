import { afterEach, describe, expect, it, vi } from 'vitest'

const maintenance = vi.hoisted(() => vi.fn())
vi.mock('@/lib/services/accountDeletion', () => ({ runMaintenance: maintenance }))
import { GET } from '@/app/api/internal/maintenance/route'

describe('internal maintenance authorization', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); maintenance.mockReset() })
  it('denies missing configuration and invalid credentials', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await GET(new Request('https://app.test/api/internal/maintenance'))).status).toBe(401)
    vi.stubEnv('CRON_SECRET', 'configured-secret')
    for (const authorization of ['', 'Bearer wrong', 'Bearer ééééééééééééééééé']) {
      expect((await GET(new Request('https://app.test/api/internal/maintenance', { headers: { authorization } }))).status).toBe(401)
    }
    expect(maintenance).not.toHaveBeenCalled()
  })
  it('runs authorized maintenance and hides failure details', async () => {
    vi.stubEnv('CRON_SECRET', 'configured-secret')
    const request = new Request('https://app.test/api/internal/maintenance', { headers: { authorization: 'Bearer configured-secret' } })
    maintenance.mockResolvedValueOnce({ attempted: 1, completed: 1, expiredBuckets: 2 })
    expect(await (await GET(request)).json()).toMatchObject({ completed: 1 })
    maintenance.mockRejectedValueOnce(new Error('private-credential'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await GET(request)
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('private-credential')
  })
})
