# Hike and place planning

In **New trip**, choose friends, continue to trip details, then search for a Canadian place or expand **Import a GPX route**. Select an authorized `.gpx` file under 2 MB. Review the suggested name, location, distance, and elevation before saving. Gear selection still uses the crew's closets.

Without an account, create a trip from the demo crew's closets and choose **Add a destination** on its trip page. Search or import the route there. The destination stays with the demo when packing, navigating, or reloading the tab. Account creation leads to a review of that destination, a fresh trip date, and real gear/friends; sample assignments are never silently copied into an account.

## Data handling

The browser parses GPX locally; it never uploads the file or stores the track. It saves the name, starting coordinates, calculated distance and elevation gain in existing trip fields. A valid embedded HTTPS AllTrails trail link becomes the optional route source. The link is attribution from the file, not independent verification of the trail. No database migration is needed.

The importer accepts tracks or routes with 2–50,000 points. It rejects unsafe XML declarations, malformed files and invalid coordinates. Distance uses the haversine formula within each segment; disconnected segments are never joined. Elevation gain is the sum of positive changes within segments and remains unknown if any point lacks elevation. GPS noise can inflate gain. The starting point is not guaranteed to be a public trailhead or parking entrance. Difficulty, duration, permits, closures and current conditions must be checked separately.

Canadian place search uses the [Open-Meteo geocoding API](https://open-meteo.com/en/docs/geocoding-api), backed by GeoNames. It filters Canada before retrieving six results, validates returned coordinates, caches successful fetches for an hour, and enforces an atomic per-IP limit of 20 searches per minute. Guests can call the search API without signup. This is place-name search, not comprehensive trail search. Empty results and provider errors preserve manual entry and GPX import.

Open-Meteo's public endpoint is for non-commercial use. Before commercial operation, configure a licensed customer endpoint/key or another appropriately licensed provider; this release does not configure commercial credentials. Place results show GeoNames/Open-Meteo attribution.

## Offline Scrapling importer

[Scrapling](https://github.com/D4Vinci/Scrapling) is used for offline CSS selection after strict XML validation and namespace normalization. It does not fetch AllTrails pages. Normal AllTrails trail requests returned HTTP 403 during research; this workflow uses the authorized GPX exports instead.

```bash
python3.11 -m venv /tmp/gearpack-gpx-venv
/tmp/gearpack-gpx-venv/bin/python -m pip install -r scripts/trails/requirements.txt
mkdir -p scripts/trails/private
/tmp/gearpack-gpx-venv/bin/python scripts/trails/import_gpx.py \
  scripts/trails/private/route.gpx \
  --output scripts/trails/private/route.json
```

Copy your export into the ignored `scripts/trails/private/` directory first. An optional `--source-url https://www.alltrails.com/trail/...` adds the original route attribution when the export lacks it. The command writes metadata only, rejects unsafe source URLs, and refuses to overwrite an existing output file. The JSON output is for inspection or a future reviewed catalog import; the app currently imports GPX directly, not this JSON.

```bash
/tmp/gearpack-gpx-venv/bin/python -m unittest discover -s scripts/trails -p 'test_*.py'
```

The committed GPX fixture is synthetic, including its example source URL. It tests separated segments and measurements and is never presented as a real hike. No user's AllTrails export or real trail catalog has been bundled.
