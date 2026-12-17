// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { allTrailsSource, parseGpxRoute, MAX_GPX_BYTES } from "../destinations";

it("calculates route metrics without connecting separate segments", () => {
  const value = parseGpxRoute(
    readFileSync("scripts/trails/fixtures/synthetic-route.gpx", "utf8"),
  );
  expect(value).toMatchObject({
    name: "Synthetic fixture route",
    distanceKm: 0.222,
    elevationGainMeters: 10,
    pointCount: 4,
    latitude: 43,
    longitude: -79,
    source: "AllTrails GPX export",
  });
  expect(value).not.toHaveProperty("trackPoints");
});
it("keeps missing elevation unknown and accepts zero coordinates and route points", () => {
  const value = parseGpxRoute(
    '<gpx><rte><name>Route</name><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>',
  );
  expect(value.latitude).toBe(0);
  expect(value.elevationGainMeters).toBeUndefined();
  expect(value.distanceKm).toBeCloseTo(0.111, 3);
});
it("rejects isolated points that provide no connected route segment", () => {
  expect(() => parseGpxRoute('<gpx><trk><trkseg><trkpt lat="43" lon="-79"/></trkseg><trkseg><trkpt lat="44" lon="-80"/></trkseg></trk></gpx>')).toThrow('connected');
});
it("uses connected route points for destination and elevation despite isolated points", () => {
  const value = parseGpxRoute('<gpx><trk><trkseg><trkpt lat="0" lon="0"/></trkseg><trkseg><trkpt lat="43" lon="-79"><ele>100</ele></trkpt><trkpt lat="43.01" lon="-79"><ele>125</ele></trkpt></trkseg></trk></gpx>');
  expect(value).toMatchObject({ latitude: 43, longitude: -79, distanceKm: 1.112, elevationGainMeters: 25, pointCount: 3 });
});
it("uses direct route provenance and ignores author or point links", () => {
  const author = 'https://www.alltrails.com/trail/canada/ontario/unrelated';
  const actual = 'https://www.alltrails.com/trail/canada/ontario/actual';
  const raw = `<gpx><metadata><author><link href="${author}"/></author></metadata><rte><name>My route</name><rtept lat="43" lon="-79"><link href="${author}"/></rtept><rtept lat="43.01" lon="-79"/></rte></gpx>`;
  expect(parseGpxRoute(raw)).toMatchObject({ source: 'GPX file', sourceUrl: undefined });
  expect(parseGpxRoute(raw.replace('<name>My route</name>', `<name>My route</name><link href="${actual}"/>`))).toMatchObject({ source: 'AllTrails GPX export', sourceUrl: actual });
});
it("accepts whitespace in valid closing tags while rejecting truncated routes", () => {
  const raw = '<gpx><rte><rtept lat="43" lon="-79"/><rtept lat="43.01" lon="-79"/></rte></gpx >';
  expect(parseGpxRoute(raw)).toMatchObject({ pointCount: 2 });
  expect(parseGpxRoute(raw + '<!-- export -->')).toMatchObject({ pointCount: 2 });
  expect(() => parseGpxRoute(raw.slice(0, -1))).toThrow();
});
it.each([
  "<!DOCTYPE gpx><gpx/>",
  '<gpx><rte><rtept lat="NaN" lon="0"/><rtept lat="0" lon="0"/></rte></gpx>',
  '<gpx><wpt lat="0" lon="0"/></gpx>',
  "<not-gpx/>",
])("rejects unsafe or unusable GPX %s", (raw) => {
  expect(() => parseGpxRoute(raw)).toThrow();
});
it("bounds file size before parsing", () =>
  expect(() => parseGpxRoute("x".repeat(MAX_GPX_BYTES + 1))).toThrow(
    "under 2 MB",
  ));
it("uses a valid route when track segments are empty", () => {
  const value = parseGpxRoute(
    '<gpx><trk><name>Empty track</name><trkseg/></trk><rte><name>Actual route</name><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>',
  );
  expect(value).toMatchObject({
    name: "Actual route",
    pointCount: 2,
    distanceKm: 0.111,
  });
});
it("accepts trailing XML comments and processing instructions without accepting truncation", () => {
  const value =
    '<gpx><!-- inside --><rte><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>';
  expect(
    parseGpxRoute(value + "<!-- exported --><?export complete?>"),
  ).toMatchObject({ pointCount: 2 });
  expect(() =>
    parseGpxRoute(value.replace("</gpx>", "") + "<!-- exported -->"),
  ).toThrow();
  expect(() => parseGpxRoute(value + "<!-- unfinished")).toThrow();
  expect(() =>
    parseGpxRoute(
      '<gpx><rte><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></gpx><!-- exported -->',
    ),
  ).toThrow();
});
it.each([
  '<trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.001"/></trkseg></trk>'.repeat(
    2,
  ),
  '<rte><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte>'.repeat(2),
  '<trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.001"/></trkseg></trk><rte><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte>',
])("rejects ambiguous multiple routes with an actionable message", (routes) => {
  expect(() => parseGpxRoute(`<gpx>${routes}</gpx>`)).toThrow(
    "Export one track or route",
  );
});
it.each([
  "https://alltrails.com.evil/trail/a",
  "https://user:secret@alltrails.com/trail/a",
  "javascript:alert(1)",
  "https://alltrails.com:443/trail/a",
  "https://alltrails.com/other",
])("rejects unsafe source %s", (source) => {
  // URL normalizes the default HTTPS port; it remains the same trusted origin.
  if (source.includes(":443"))
    expect(allTrailsSource(source)).toBe("https://www.alltrails.com/trail/a");
  else expect(allTrailsSource(source)).toBeUndefined();
});

it('uses a nonempty fallback for a whitespace-only GPX filename', () => {
  const raw = '<gpx><rte><rtept lat="43" lon="-79"/><rtept lat="43.01" lon="-79"/></rte></gpx>';
  expect(parseGpxRoute(raw, '   .gpx')).toMatchObject({ name: 'Imported hike', latitude: 43, longitude: -79 });
  expect(parseGpxRoute(raw, '  Trail loop .gpx')).toMatchObject({ name: 'Trail loop' });
});
