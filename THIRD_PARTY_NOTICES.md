# Third-Party Notices

This project uses a small number of third-party libraries and services.

## Fonts

This app does not bundle or download any font files.

The CSS only references local system font families such as:

- `Avenir Next`
- `Segoe UI`
- `Iowan Old Style`
- `Palatino Linotype`

Those fonts are only used if they already exist on the user’s machine, so this repository does not redistribute any font assets and does not need to ship separate font license files.

## Bundled client-side assets

These assets are redistributed by the app because they are served from local `node_modules` files through the Express server.

### Leaflet 1.9.4

- Homepage: https://leafletjs.com/
- Upstream repository: https://github.com/Leaflet/Leaflet
- License: BSD-2-Clause
- Shipped files: `node_modules/leaflet/dist/*`
- Public notice copy: [public/licenses/leaflet-bsd-2-clause.txt](/Users/hjort/code/google-maps-extractor/public/licenses/leaflet-bsd-2-clause.txt)

### Leaflet.draw 1.0.4

- Upstream repository: https://github.com/Leaflet/Leaflet.draw
- License: MIT
- Shipped files: `node_modules/leaflet-draw/dist/*`
- Public notice copy: [public/licenses/leaflet-draw-mit.txt](/Users/hjort/code/google-maps-extractor/public/licenses/leaflet-draw-mit.txt)

Upstream also notes that some toolbar icons are either from Glyphicons or inspired by them. The npm package itself is published under MIT and does not include a separate Glyphicons license file.

## Server-side npm libraries

These direct dependencies are used by the app runtime and are currently declared with permissive licenses in their package metadata:

- `adm-zip` — MIT
- `cheerio` — MIT
- `commander` — MIT
- `express` — MIT
- `fast-xml-parser` — MIT
- `multer` — MIT
- `papaparse` — MIT

## External services and hosted assets

These are not redistributed as local files by this repository, but their usage still has compliance requirements.

### OpenStreetMap tiles and data

The map view requests raster tiles from `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.

Requirements relevant to this app:

- visible attribution must be shown
- the correct tile URL must be used
- web requests must continue sending a valid `Referer`
- the app must not bulk-download or prefetch tiles for offline use

The app already shows visible `© OpenStreetMap contributors` attribution in the Leaflet map control.

### Google Identity Services

Google’s sign-in library is loaded from:

- `https://accounts.google.com/gsi/client`

This script is not open source and should not be vendored locally in this project. Google’s documentation says it is intended to be loaded from Google’s hosted URL rather than self-hosted.

## Compliance note

This file improves notice and attribution coverage for the way this repository is currently shipped. Final compliance obligations can still depend on how you distribute the software:

- source repo only
- Docker image
- packaged binary
- hosted web service

If distribution changes, re-check bundled assets, transitive dependency licenses, and map tile provider terms.
