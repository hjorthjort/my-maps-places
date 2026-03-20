# Saved Places Reporter

Local website and CLI for turning Google Maps saved places or My Maps pins into a filtered report.

The website flow is:

1. Upload a Google Takeout zip/folder, My Maps `KML`/`KMZ`, or raw `JSON`/`CSV`/`HTML`/`GeoJSON`
2. Draw a rectangle on a map to limit the geographic area
3. Build a report with:
   - title
   - description
   - personal note
   - whether the place still appears to exist
   - a sensitivity warning when a personal note looks risky
4. Create a Google Sheet with the filtered rows and note highlights

It also still produces:

- `places.json`
- `places.csv`
- `places.geojson`
- `places.md`

## Install

```bash
npm install
```

## Run the browser app

```bash
npm start
```

Open `http://localhost:3000`.

The web uploader now accepts files up to `1 GB` each and writes uploads to a temp directory first, so large archives do not have to sit entirely in request memory.

## Enable Google Sheet creation

The report website can create a real Google Sheet in your Google account, but you need a browser OAuth client first.

1. Create a Google Cloud project
2. Enable the Google Sheets API
3. Create an OAuth client for a web application
4. Add `http://localhost:3000` as an authorized JavaScript origin
5. Run the app with:

```bash
GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com npm start
```

Without that env var, the app still works for extraction, area filtering, review, and downloads.

## Run the CLI

```bash
npm run cli -- ./path/to/export.zip
```

You can also point it at a folder:

```bash
npm run cli -- ./path/to/takeout-folder --out ./output
```

## Typical inputs

### Google Takeout

Export the Google Maps saved places data from Takeout, then upload either:

- the zip file directly
- the extracted folder

### My Maps

Export a custom map as `KML` or `KMZ`, then upload that file.

## Notes

- The extractor is schema-tolerant. It uses heuristics so it can handle different export shapes without one exact file format.
- Geographic filtering only applies to places that have coordinates.
- The existence check is best-effort. It checks the Google Maps result page and classifies rows as `Likely`, `No`, or `Unknown`.
- Sensitive note detection is also heuristic. It currently flags things that look like phone numbers, email addresses, street addresses, access/security info, or booking details.
- The browser upload limit is currently `1 GB` per file.
- If Google does not include a place description or note in the export, the output will not invent one.

## Licensing And Asset Compliance

- The repository now includes a project [LICENSE](/Users/hjort/code/google-maps-extractor/LICENSE) file.
- Third-party asset and service notices are documented in [THIRD_PARTY_NOTICES.md](/Users/hjort/code/google-maps-extractor/THIRD_PARTY_NOTICES.md).
- The shipped web app exposes a public notices page at `/third-party.html`.
- No webfonts are bundled. The CSS uses local system font names only.
- Leaflet and Leaflet.draw are bundled and redistributed with license notice copies under [public/licenses/leaflet-bsd-2-clause.txt](/Users/hjort/code/google-maps-extractor/public/licenses/leaflet-bsd-2-clause.txt) and [public/licenses/leaflet-draw-mit.txt](/Users/hjort/code/google-maps-extractor/public/licenses/leaflet-draw-mit.txt).
- The map uses OpenStreetMap raster tiles, so visible attribution must remain in place and usage must continue following the OSM tile policy.
- Google Identity Services is loaded from Google’s hosted script URL and is not vendored locally.

## Test

```bash
npm test
```
