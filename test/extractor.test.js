import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

import AdmZip from 'adm-zip';

import { extractPlaces } from '../src/core/extractor.js';

test('extracts pins from KML placemarks', async () => {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
    <kml>
      <Document>
        <Folder>
          <name>Favorites</name>
          <Placemark>
            <name>Cafe de Flore</name>
            <description><![CDATA[Classic cafe in Saint-Germain.]]></description>
            <Point>
              <coordinates>2.333249,48.85463,0</coordinates>
            </Point>
          </Placemark>
        </Folder>
      </Document>
    </kml>`;

  const result = await extractPlaces([
    {
      relativePath: 'paris.kml',
      buffer: Buffer.from(kml),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].collection, 'Favorites');
  assert.equal(result.places[0].name, 'Cafe de Flore');
  assert.equal(result.places[0].description, 'Classic cafe in Saint-Germain.');
  assert.match(result.places[0].googleMapsUrl, /google\.com\/maps\/search/);
});

test('extracts nested JSON list exports', async () => {
  const json = JSON.stringify({
    listName: 'Want to go',
    places: [
      {
        name: 'Eiffel Tower',
        note: 'Sunset stop',
        url: 'https://www.google.com/maps/place/Eiffel+Tower/@48.85837,2.294481,17z',
        location: {
          latitude: 48.85837,
          longitude: 2.294481,
        },
      },
    ],
  });

  const result = await extractPlaces([
    {
      relativePath: 'Saved Places.json',
      buffer: Buffer.from(json),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].collection, 'Want to go');
  assert.equal(result.places[0].note, 'Sunset stop');
  assert.equal(result.places[0].latitude, 48.85837);
  assert.equal(result.places[0].longitude, 2.294481);
  assert.match(result.artifacts.markdown, /Eiffel Tower/);
});

test('extracts saved places from CSV exports with capitalized headers', async () => {
  const csv = [
    'Title,Comment,Google Maps URL,List Name',
    '"Cafe de Flore","Window table if possible","https://www.google.com/maps/place/Cafe+de+Flore/@48.8546,2.3332,17z","Favorites"',
  ].join('\n');

  const result = await extractPlaces([
    {
      relativePath: 'Saved/Favorites.csv',
      buffer: Buffer.from(csv),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].name, 'Cafe de Flore');
  assert.equal(result.places[0].note, 'Window table if possible');
  assert.equal(result.places[0].collection, 'Favorites');
  assert.match(result.places[0].googleMapsUrl, /google\.com\/maps\/place/);
});

test('extracts saved places from Swedish CSV exports', async () => {
  const csv = [
    'Namn,Anteckning,Webbadress,Taggar,Kommentar',
    '"Cafe du Centre","Brunch stop","https://www.google.com/maps/place/Cafe+du+Centre/data=!4m2!3m1!1s0x123",,""',
  ].join('\n');

  const result = await extractPlaces([
    {
      relativePath: 'Takeout/Sparad/Favoritplatser.csv',
      buffer: Buffer.from(csv),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].name, 'Cafe du Centre');
  assert.equal(result.places[0].note, 'Brunch stop');
  assert.equal(result.places[0].collection, 'Favoritplatser');
  assert.match(result.places[0].googleMapsUrl, /google\.com\/maps\/place/);
});

test('extracts saved places from Takeout feature collections', async () => {
  const json = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [-0.3749191, 39.474009],
        },
        properties: {
          google_maps_url: 'http://maps.google.com/?cid=1701519618424257765',
          location: {
            name: 'Orxateria Daniel',
            address: 'C. del Mar, 4, Ciutat Vella, 46003 València, Valencia, Spanien',
          },
        },
      },
    ],
  });

  const result = await extractPlaces([
    {
      relativePath: 'Takeout/Maps (dina platser)/Sparade platser.json',
      buffer: Buffer.from(json),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].name, 'Orxateria Daniel');
  assert.equal(result.places[0].collection, 'Sparade platser');
  assert.equal(result.places[0].address, 'C. del Mar, 4, Ciutat Vella, 46003 València, Valencia, Spanien');
  assert.equal(result.places[0].latitude, 39.474009);
  assert.equal(result.places[0].longitude, -0.374919);
  assert.equal(result.places[0].googleMapsUrl, 'http://maps.google.com/?cid=1701519618424257765');
});

test('extracts supported files from zip uploads', async () => {
  const html = `
    <html>
      <body>
        <h2>Food</h2>
        <ul>
          <li>
            <a href="https://www.google.com/maps/place/Le+Bon+Marche/@48.8511,2.325,17z">Le Bon Marche</a>
            Great lunch stop near the river.
          </li>
        </ul>
      </body>
    </html>
  `;

  const zip = new AdmZip();
  zip.addFile('Saved/Food.html', Buffer.from(html));

  const result = await extractPlaces([
    {
      relativePath: 'takeout.zip',
      buffer: zip.toBuffer(),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].collection, 'Food');
  assert.equal(result.places[0].name, 'Le Bon Marche');
  assert.match(result.places[0].description, /Great lunch stop/);
});

test('skips malformed files inside zip archives and keeps valid places', async () => {
  const zip = new AdmZip();
  zip.addFile('Saved/bad.json', Buffer.from('{"listName": "Broken"'));
  zip.addFile(
    'Saved/good.json',
    Buffer.from(
      JSON.stringify({
        listName: 'Want to go',
        places: [
          {
            name: 'Eiffel Tower',
            note: 'Evening visit',
            url: 'https://www.google.com/maps/place/Eiffel+Tower/@48.85837,2.294481,17z',
            location: {
              latitude: 48.85837,
              longitude: 2.294481,
            },
          },
        ],
      }),
    ),
  );

  const result = await extractPlaces([
    {
      relativePath: 'takeout.zip',
      buffer: zip.toBuffer(),
    },
  ]);

  assert.equal(result.summary.totalPlaces, 1);
  assert.equal(result.places[0].name, 'Eiffel Tower');
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].error, /JSON|property value|position/i);
});

test('extracts places from disk-backed upload files', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gme-upload-test-'));
  const filePath = path.join(tempDir, 'Saved Places.json');

  try {
    await fs.writeFile(
      filePath,
      JSON.stringify({
        listName: 'Want to go',
        places: [
          {
            name: 'Eiffel Tower',
            note: 'Evening visit',
            url: 'https://www.google.com/maps/place/Eiffel+Tower/@48.85837,2.294481,17z',
            location: {
              latitude: 48.85837,
              longitude: 2.294481,
            },
          },
        ],
      }),
    );

    const result = await extractPlaces([
      {
        relativePath: 'Saved Places.json',
        filePath,
      },
    ]);

    assert.equal(result.summary.totalPlaces, 1);
    assert.equal(result.places[0].name, 'Eiffel Tower');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
