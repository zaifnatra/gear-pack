import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ geocode: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/ai/open-meteo', () => ({ geocodeLocationName: mocks.geocode }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mocks.limit }));
import { GET } from '@/app/api/v1/destinations/route';
import { searchDestinations } from '@/lib/services/destinations';
beforeEach(() => { vi.clearAllMocks(); mocks.limit.mockResolvedValue({ allowed: true }); mocks.geocode.mockResolvedValue([{ name: 'Toronto', latitude: 43.7, longitude: -79.4, country: 'Canada', countryCode: 'CA', admin1: 'Ontario' }]); });
it('lets guests search Canadian places and returns verified coordinates', async () => {
  const response = await GET(new Request('https://gear-pack.vercel.app/api/v1/destinations?q=Toronto'));
  expect(response.status).toBe(200);
  expect((await response.json()).data[0]).toMatchObject({ kind: 'place', latitude: 43.7, longitude: -79.4, source: 'GeoNames via Open-Meteo' });
  expect(mocks.geocode).toHaveBeenCalledWith('Toronto', 6, 'CA');
});
it('rejects invalid searches without consuming quota or calling a provider', async () => {
  expect((await GET(new Request('https://gear-pack.vercel.app/api/v1/destinations?q=x'))).status).toBe(400);
  expect(mocks.limit).not.toHaveBeenCalled();
  expect(mocks.geocode).not.toHaveBeenCalled();
});
it('enforces shared search limits before calling the provider', async () => {
  mocks.limit.mockResolvedValue({ allowed: false });
  expect((await GET(new Request('https://gear-pack.vercel.app/api/v1/destinations?q=Toronto'))).status).toBe(429);
  expect(mocks.geocode).not.toHaveBeenCalled();
});
it('does not pass through foreign or invalid place coordinates', async () => {
  mocks.geocode.mockResolvedValue([{ name: 'Foreign', latitude: 40, longitude: -80, countryCode: 'US' }, { name: 'Invalid', latitude: 100, longitude: -80, countryCode: 'CA' }]);
  expect(await searchDestinations('Park')).toEqual({ success: true, data: [] });
});
it('returns an actionable provider failure instead of inventing a place', async () => {
  mocks.geocode.mockRejectedValue(new Error('offline'));
  const response = await GET(new Request('https://gear-pack.vercel.app/api/v1/destinations?q=Toronto'));
  expect(response.status).toBe(503);
  expect((await response.json()).error).toContain('enter a location manually');
});
