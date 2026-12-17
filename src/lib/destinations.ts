export const MAX_GPX_BYTES = 2 * 1024 * 1024;
export type Destination = {
  id: string;
  kind: "hike" | "place";
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  distanceKm?: number;
  elevationGainMeters?: number;
  source: string;
  sourceUrl?: string;
  pointCount?: number;
};

type Point = { latitude: number; longitude: number; elevation?: number };
const children = (node: Element, name: string) =>
  [...node.children].filter((child) => child.localName === name);
const text = (node: Element, name: string) =>
  children(node, name)[0]?.textContent?.trim();
const descendants = (node: Document, name: string) =>
  [...node.getElementsByTagName("*")].filter(
    (child) => child.localName === name,
  );

export function allTrailsSource(value: string | undefined): string | undefined {
  if (!value || /[\\\u0000-\u0020]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !["alltrails.com", "www.alltrails.com"].includes(url.hostname) ||
      !url.pathname.startsWith("/trail/")
    )
      return undefined;
    return `https://www.alltrails.com${url.pathname}`;
  } catch {
    return undefined;
  }
}

function distance(a: Point, b: Point) {
  const radians = (value: number) => (value * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude),
    dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) *
      Math.cos(radians(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return (
    6371.0088 *
    2 *
    Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)))
  );
}

/** Parse a local export only. Track points never leave the browser. */
export function parseGpxRoute(
  raw: string,
  fileName = "Imported hike.gpx",
): Destination {
  if (new TextEncoder().encode(raw).byteLength > MAX_GPX_BYTES)
    throw new Error("Choose a GPX file under 2 MB.");
  if (/<!DOCTYPE|<!ENTITY/i.test(raw))
    throw new Error("This GPX file contains unsupported XML declarations.");
  let content = raw.trimEnd();
  while (content.endsWith("-->") || content.endsWith("?>")) {
    const opening = content.lastIndexOf(
      content.endsWith("-->") ? "<!--" : "<?",
    );
    if (opening < 0) break;
    content = content.slice(0, opening).trimEnd();
  }
  if (!/<\/(?:[\w.-]+:)?gpx\s*>$/.test(content))
    throw new Error("Choose a complete GPX route file.");
  const doc = new DOMParser().parseFromString(raw, "application/xml");
  if (
    doc.querySelector("parsererror") ||
    doc.documentElement.localName !== "gpx"
  )
    throw new Error("Choose a valid GPX route file.");
  const tracks = descendants(doc, "trk")
    .map((track) => ({
      node: track,
      segments: children(track, "trkseg")
        .map((segment) => children(segment, "trkpt"))
        .filter((segment) => segment.length),
    }))
    .filter((track) => track.segments.length);
  const routes = descendants(doc, "rte")
    .map((route) => ({ node: route, points: children(route, "rtept") }))
    .filter((route) => route.points.length);
  if (
    tracks.length > 1 ||
    routes.length > 1 ||
    (tracks.length && routes.length)
  )
    throw new Error(
      "This file contains multiple routes. Export one track or route and try again.",
    );
  const segments = tracks.length
    ? tracks[0].segments
    : routes.map((route) => route.points);
  const count = segments.reduce((sum, segment) => sum + segment.length, 0);
  if (!segments.some((segment) => segment.length >= 2))
    throw new Error("Choose a route with at least two connected track points.");
  if (count < 2 || count > 50000)
    throw new Error("Choose a route with 2 to 50,000 track points.");
  const parsed = segments.map((segment) =>
    segment.map((node) => {
      const lat = node.getAttribute("lat"),
        lon = node.getAttribute("lon");
      const latitude = lat?.trim() ? Number(lat) : NaN,
        longitude = lon?.trim() ? Number(lon) : NaN;
      if (
        !Number.isFinite(latitude) ||
        Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) ||
        Math.abs(longitude) > 180
      )
        throw new Error("This route has an invalid coordinate.");
      const elevationText = text(node, "ele");
      const elevation = elevationText ? Number(elevationText) : undefined;
      if (elevation !== undefined && !Number.isFinite(elevation))
        throw new Error("This route has an invalid elevation.");
      return { latitude, longitude, elevation };
    }),
  );
  const connected = parsed.filter((segment) => segment.length >= 2);
  let distanceKm = 0,
    elevationGain = 0;
  const hasElevation = connected.every((segment) =>
    segment.every((point) => point.elevation !== undefined),
  );
  for (const segment of connected)
    for (let i = 1; i < segment.length; i++) {
      distanceKm += distance(segment[i - 1], segment[i]);
      if (hasElevation)
        elevationGain += Math.max(
          0,
          segment[i].elevation! - segment[i - 1].elevation!,
        );
    }
  if (distanceKm > 10000 || elevationGain > 100000)
    throw new Error(
      "This route exceeds the supported trip distance or elevation.",
    );
  const first = connected[0]?.[0];
  if (!first) throw new Error("This GPX file has no route points.");
  const root = doc.documentElement;
  const metadata = children(root, "metadata")[0];
  const track = tracks[0]?.node || routes[0]?.node;
  const name = (
    (metadata && text(metadata, "name")) ||
    (track && text(track, "name")) ||
    fileName.replace(/\.gpx$/i, "").trim()
  ).trim().slice(0, 120) || "Imported hike";
  const links = [
    ...(metadata ? children(metadata, "link") : []),
    ...(track ? children(track, "link") : []),
  ].map((link) => allTrailsSource(link.getAttribute("href") || undefined));
  const sourceUrl = links.find(Boolean);
  return {
    id: `gpx:${name}:${first.latitude}:${first.longitude}:${count}`,
    kind: "hike",
    name: name || "Imported hike",
    location: `${first.latitude.toFixed(4)}, ${first.longitude.toFixed(4)}`,
    latitude: first.latitude,
    longitude: first.longitude,
    distanceKm: Math.round(distanceKm * 1000) / 1000,
    ...(hasElevation ? { elevationGainMeters: Math.round(elevationGain) } : {}),
    source: sourceUrl ? "AllTrails GPX export" : "GPX file",
    sourceUrl,
    pointCount: count,
  };
}
