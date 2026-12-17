// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { allTrailsSource, parseGpxRoute, MAX_GPX_BYTES } from '../destinations';

it('calculates route metrics without connecting separate segments', () => {
  const value = parseGpxRoute(readFileSync('scripts/trails/fixtures/synthetic-route.gpx', 'utf8'));
  expect(value).toMatchObject({ name: 'Synthetic fixture route', distanceKm: 0.222, elevationGainMeters: 10, pointCount: 4, latitude: 43, longitude: -79, source: 'AllTrails GPX export' });
  expect(value).not.toHaveProperty('trackPoints');
});
it('keeps missing elevation unknown and accepts zero coordinates and route points', () => {
  const value = parseGpxRoute('<gpx><rte><name>Route</name><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>');
  expect(value.latitude).toBe(0);
  expect(value.elevationGainMeters).toBeUndefined();
  expect(value.distanceKm).toBeCloseTo(0.111, 3);
});
it.each(['<!DOCTYPE gpx><gpx/>', '<gpx><rte><rtept lat="NaN" lon="0"/><rtept lat="0" lon="0"/></rte></gpx>', '<gpx><wpt lat="0" lon="0"/></gpx>', '<not-gpx/>'])('rejects unsafe or unusable GPX %s', raw => {
  expect(() => parseGpxRoute(raw)).toThrow();
});
it('bounds file size before parsing', () => expect(() => parseGpxRoute('x'.repeat(MAX_GPX_BYTES + 1))).toThrow('under 2 MB'));
it.each(['https://alltrails.com.evil/trail/a', 'https://user:secret@alltrails.com/trail/a', 'javascript:alert(1)', 'https://alltrails.com:443/trail/a', 'https://alltrails.com/other'])('rejects unsafe source %s', source => {
  // URL normalizes the default HTTPS port; it remains the same trusted origin.
  if (source.includes(':443')) expect(allTrailsSource(source)).toBe('https://www.alltrails.com/trail/a');
  else expect(allTrailsSource(source)).toBeUndefined();
});
