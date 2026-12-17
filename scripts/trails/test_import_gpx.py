import unittest
from pathlib import Path
from import_gpx import parse_gpx, source_url

class ImportTests(unittest.TestCase):
    def test_segment_gaps_are_not_added_to_distance_or_elevation(self):
        result = parse_gpx((Path(__file__).parent / 'fixtures/synthetic-route.gpx').read_text())
        self.assertAlmostEqual(result['distanceKm'], 0.222, places=3)
        self.assertEqual(result['elevationGainMeters'], 10)
        self.assertEqual(result['pointCount'], 4)
        self.assertNotIn('trackPoints', result)

    def test_missing_elevation_is_unknown(self):
        result = parse_gpx('<gpx><rte><name>Route</name><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>')
        self.assertNotIn('elevationGainMeters', result)
        self.assertEqual(result['name'], 'Route')

    def test_empty_track_falls_back_to_named_route(self):
        result = parse_gpx('<gpx><trk><name>Empty</name><trkseg/></trk><rte><name>Actual</name><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte></gpx>')
        self.assertEqual(result['name'], 'Actual')
        self.assertEqual(result['pointCount'], 2)

    def test_isolated_points_do_not_choose_destination_or_hide_gain(self):
        result = parse_gpx('<gpx><trk><trkseg><trkpt lat="0" lon="0"/></trkseg><trkseg><trkpt lat="43" lon="-79"><ele>100</ele></trkpt><trkpt lat="43.01" lon="-79"><ele>125</ele></trkpt></trkseg></trk></gpx>')
        self.assertEqual((result['latitude'], result['longitude']), (43, -79))
        self.assertEqual(result['elevationGainMeters'], 25)
        self.assertEqual(result['pointCount'], 3)

    def test_rejects_disconnected_points_and_multiple_routes(self):
        track = '<trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.001"/></trkseg></trk>'
        route = '<rte><rtept lat="0" lon="0"/><rtept lat="0" lon="0.001"/></rte>'
        for contents in [track * 2, route * 2, track + route, '<trk><trkseg><trkpt lat="0" lon="0"/></trkseg><trkseg><trkpt lat="1" lon="1"/></trkseg></trk>']:
            with self.subTest(contents=contents), self.assertRaises(ValueError):
                parse_gpx(f'<gpx>{contents}</gpx>')

    def test_ignores_author_and_point_provenance_but_accepts_route_link(self):
        link = 'https://www.alltrails.com/trail/canada/ontario/actual'
        raw = f'<gpx><metadata><author><link href="{link}"/></author></metadata><rte><name>Route</name><rtept lat="0" lon="0"><link href="{link}"/></rtept><rtept lat="0" lon="0.001"/></rte></gpx>'
        self.assertEqual(parse_gpx(raw)['source'], 'GPX file')
        self.assertEqual(parse_gpx(raw.replace('<name>Route</name>', f'<name>Route</name><link href="{link}"/>'))['sourceUrl'], link)

    def test_valid_xml_whitespace_and_namespace(self):
        result = parse_gpx('<g:gpx xmlns:g="http://www.topografix.com/GPX/1/1"><g:rte><g:name>Route</g:name><g:rtept lat="0" lon="0"/><g:rtept lat="0" lon="0.001"/></g:rte></g:gpx ><!-- export -->')
        self.assertEqual(result['name'], 'Route')

    def test_rejects_entities_and_invalid_coordinates(self):
        for value in ['<!DOCTYPE gpx><gpx/>', '<gpx><rte><rtept lat="nan" lon="0"/><rtept lat="0" lon="0"/></rte></gpx>']:
            with self.assertRaises(ValueError):
                parse_gpx(value)

    def test_rejects_spoofed_source_links(self):
        for value in ['https://alltrails.com.evil/trail/a', 'https://user:secret@alltrails.com/trail/a', 'javascript:alert(1)']:
            self.assertIsNone(source_url(value))

if __name__ == '__main__':
    unittest.main()
