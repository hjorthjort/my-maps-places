import assert from 'node:assert/strict';
import test from 'node:test';

import {
  analyzeNoteSensitivity,
  buildAreaReport,
  filterPlacesByBounds,
} from '../src/core/reporting.js';

test('filters places within a bounding box', () => {
  const places = [
    { name: 'Inside', latitude: 48.85, longitude: 2.33 },
    { name: 'Outside', latitude: 40.71, longitude: -74.0 },
    { name: 'No coords', latitude: null, longitude: null },
  ];

  const result = filterPlacesByBounds(places, {
    north: 49,
    south: 48,
    east: 3,
    west: 2,
  });

  assert.deepEqual(result.map((place) => place.name), ['Inside']);
});

test('flags clearly sensitive personal notes', () => {
  const result = analyzeNoteSensitivity(
    'Wifi password is basil-2026, ring the buzzer, or text me at +49 171 555 1212',
  );

  assert.equal(result.flagged, true);
  assert.match(result.reasons.join(' '), /access or security information/i);
  assert.match(result.reasons.join(' '), /phone number/i);
});

test('builds a sheet-ready report without existence lookups when disabled', async () => {
  const places = [
    {
      id: '1',
      name: 'Cafe de Flore',
      collection: 'Favorites',
      description: 'Classic cafe',
      note: 'Meet Sam here',
      address: '172 Boulevard Saint-Germain',
      latitude: 48.85463,
      longitude: 2.333249,
      googleMapsUrl: 'https://www.google.com/maps/place/Cafe+de+Flore/@48.85463,2.333249,17z',
    },
  ];

  const report = await buildAreaReport(places, {
    bounds: {
      north: 49,
      south: 48,
      east: 3,
      west: 2,
    },
    checkExistence: false,
  });

  assert.equal(report.summary.selectedPlaces, 1);
  assert.equal(report.sheet.headers[0], 'Title');
  assert.equal(report.sheet.rows[0].values[0], 'Cafe de Flore');
  assert.equal(report.places[0].stillExistsStatus, 'unknown');
});
