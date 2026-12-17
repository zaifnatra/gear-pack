import { afterEach, expect, it, vi } from 'vitest';
import { geocodeLocationName } from '../open-meteo';

afterEach(() => vi.unstubAllGlobals());
it('requests Canadian results with caching and maps provider attribution fields', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [
    { id: 6167865, name: 'Toronto', latitude: 43.7, longitude: -79.4, country_code: 'CA', country: 'Canada', admin2: 'Toronto' },
    { name: 'Invalid', latitude: '43', longitude: -79 },
  ] }) });
  vi.stubGlobal('fetch', fetcher);
  expect(await geocodeLocationName(' Toronto ', 6, 'CA')).toEqual([
    expect.objectContaining({ id: 6167865, name: 'Toronto', countryCode: 'CA', latitude: 43.7, admin2: 'Toronto' }),
  ]);
  const url = new URL(fetcher.mock.calls[0][0]);
  expect(url.searchParams.get('countryCode')).toBe('CA');
  expect(url.searchParams.get('name')).toBe('Toronto');
  expect(fetcher.mock.calls[0][1]).toMatchObject({ next: { revalidate: 3600 } });
});
it('preserves global lookup for existing callers and surfaces provider failures', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 503, text: async () => 'unavailable' });
  vi.stubGlobal('fetch', fetcher);
  await expect(geocodeLocationName('Toronto')).rejects.toThrow('503');
  expect(new URL(fetcher.mock.calls[0][0]).searchParams.has('countryCode')).toBe(false);
});
