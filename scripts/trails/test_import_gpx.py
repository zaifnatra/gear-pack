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

    def test_rejects_entities_and_invalid_coordinates(self):
        for value in ['<!DOCTYPE gpx><gpx/>', '<gpx><rte><rtept lat="nan" lon="0"/><rtept lat="0" lon="0"/></rte></gpx>']:
            with self.assertRaises(ValueError):
                parse_gpx(value)

    def test_rejects_spoofed_source_links(self):
        for value in ['https://alltrails.com.evil/trail/a', 'https://user:secret@alltrails.com/trail/a', 'javascript:alert(1)']:
            self.assertIsNone(source_url(value))

if __name__ == '__main__':
    unittest.main()
