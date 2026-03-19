# Google Maps Extractor

Local browser app and CLI for turning Google Maps saved places or My Maps pins into shareable files.

It accepts:

- Google Takeout zips or extracted folders
- My Maps `KML` or `KMZ`
- Raw `JSON`, `CSV`, `HTML`, or `GeoJSON` exports

It produces:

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
- If a place only has coordinates, it still gets a generated Google Maps search URL.
- If Google does not include a place description or note in the export, the output will not invent one.

## Test

```bash
npm test
```
