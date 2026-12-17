"""Read authorized local GPX exports using Scrapling; never fetch AllTrails."""
import argparse
import json
import math
from pathlib import Path
from urllib.parse import urlparse
from xml.etree import ElementTree as ET
from scrapling.parser import Selector

MAX_BYTES = 2 * 1024 * 1024

def source_url(value):
    if not value:
        return None
    if any(ord(c) <= 32 or c == '\\' for c in value):
        return None
    try:
        url = urlparse(value)
        if url.scheme != 'https' or url.username or url.password or url.port or url.hostname not in ('alltrails.com', 'www.alltrails.com') or not url.path.startswith('/trail/'):
            return None
        return 'https://www.alltrails.com' + url.path
    except ValueError:
        return None

def km_between(a, b):
    lat, lon = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(lat / 2)**2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(lon / 2)**2
    return 6371.0088 * 2 * math.atan2(math.sqrt(min(1, h)), math.sqrt(max(0, 1 - h)))

def parse_gpx(raw, filename='Imported hike.gpx', override_source=None):
    if len(raw.encode('utf-8')) > MAX_BYTES:
        raise ValueError('Choose a GPX file under 2 MB.')
    if '<!DOCTYPE' in raw.upper() or '<!ENTITY' in raw.upper():
        raise ValueError('Unsupported XML declarations.')
    root = ET.fromstring(raw)
    if root.tag.rsplit('}', 1)[-1] != 'gpx':
        raise ValueError('Expected a GPX document.')
    # Normalize XML namespaces before Scrapling's CSS selection.
    for node in root.iter():
        node.tag = node.tag.rsplit('}', 1)[-1]
    page = Selector(ET.tostring(root, encoding='unicode'))
    tracks = [(track, [segment.css(':scope > trkpt') for segment in track.css(':scope > trkseg')]) for track in page.css('gpx > trk')]
    tracks = [(track, [segment for segment in segments if len(segment)]) for track, segments in tracks]
    tracks = [(track, segments) for track, segments in tracks if segments]
    routes = [(route, route.css(':scope > rtept')) for route in page.css('gpx > rte')]
    routes = [(route, points) for route, points in routes if len(points)]
    if len(tracks) > 1 or len(routes) > 1 or (tracks and routes):
        raise ValueError('This file contains multiple routes. Export one track or route and try again.')
    selected = tracks[0][0] if tracks else routes[0][0] if routes else None
    segments = tracks[0][1] if tracks else [points for _, points in routes]
    count = sum(len(segment) for segment in segments)
    if count < 2 or count > 50000:
        raise ValueError('Choose a route with 2 to 50,000 track points.')
    if not any(len(segment) >= 2 for segment in segments):
        raise ValueError('Choose a route with at least two connected track points.')
    parsed = []
    for segment in segments:
        points = []
        for point in segment:
            lat, lon = float(point.attrib.get('lat', 'nan')), float(point.attrib.get('lon', 'nan'))
            if not math.isfinite(lat) or abs(lat) > 90 or not math.isfinite(lon) or abs(lon) > 180:
                raise ValueError('Invalid route coordinate.')
            elevation = point.css('ele::text').get()
            elevation = float(elevation) if elevation and elevation.strip() else None
            if elevation is not None and not math.isfinite(elevation):
                raise ValueError('Invalid route elevation.')
            points.append((lat, lon, elevation))
        parsed.append(points)
    connected = [segment for segment in parsed if len(segment) >= 2]
    distance = sum(km_between(segment[i-1], segment[i]) for segment in connected for i in range(1, len(segment)))
    has_elevation = all(point[2] is not None for segment in connected for point in segment)
    gain = sum(max(0, segment[i][2] - segment[i-1][2]) for segment in connected for i in range(1, len(segment))) if has_elevation else None
    if distance > 10000 or (gain is not None and gain > 100000):
        raise ValueError('Route exceeds supported trip metrics.')
    first = connected[0][0]
    name = (page.css('gpx > metadata > name::text').get() or selected.css(':scope > name::text').get() or Path(filename).stem).strip()[:120] or 'Imported hike'
    links = page.css('gpx > metadata > link::attr(href)').getall() + selected.css(':scope > link::attr(href)').getall()
    link = source_url(override_source) if override_source else next((source_url(value) for value in links if source_url(value)), None)
    if override_source and not link:
        raise ValueError('Source must be an HTTPS AllTrails trail URL.')
    result = dict(id=f'gpx:{name}:{first[0]}:{first[1]}:{count}', kind='hike', name=name,
                  location=f'{first[0]:.4f}, {first[1]:.4f}', latitude=first[0], longitude=first[1],
                  distanceKm=round(distance, 3), source='AllTrails GPX export' if link else 'GPX file', pointCount=count)
    if gain is not None:
        result['elevationGainMeters'] = round(gain)
    if link:
        result['sourceUrl'] = link
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--source-url')
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Output exists; choose a new filename.')
    try:
        if args.input.stat().st_size > MAX_BYTES:
            raise ValueError('Choose a GPX file under 2 MB.')
        result = parse_gpx(args.input.read_text(encoding='utf-8-sig'), args.input.name, args.source_url)
        with args.output.open('x', encoding='utf-8') as out:
            json.dump(result, out, ensure_ascii=False, indent=2)
            out.write('\n')
    except (ValueError, OSError, ET.ParseError) as error:
        parser.exit(1, f'Import failed: {error}\n')
    print('Imported route metadata. Track points and personal GPX metadata were excluded.')

if __name__ == '__main__':
    main()
