import Papa from 'papaparse';

export function renderJson(places) {
  return JSON.stringify(places, null, 2);
}

export function renderCsv(places) {
  const rows = places.map((place) => ({
    id: place.id,
    collection: place.collection,
    collections: place.collections.join(' | '),
    name: place.name,
    description: place.description,
    note: place.note,
    address: place.address,
    latitude: place.latitude ?? '',
    longitude: place.longitude ?? '',
    googleMapsUrl: place.googleMapsUrl,
    website: place.website,
    sourceFile: place.sourceFile,
    sourceFiles: place.sourceFiles.join(' | '),
    sourceFormat: place.sourceFormat,
    sourceFormats: place.sourceFormats.join(' | '),
    sourcePath: place.sourcePath,
  }));

  return Papa.unparse(rows);
}

export function renderGeoJson(places) {
  const featureCollection = {
    type: 'FeatureCollection',
    features: places
      .filter((place) => place.latitude !== null && place.longitude !== null)
      .map((place) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [place.longitude, place.latitude],
        },
        properties: {
          id: place.id,
          name: place.name,
          collection: place.collection,
          collections: place.collections,
          description: place.description,
          note: place.note,
          address: place.address,
          googleMapsUrl: place.googleMapsUrl,
          website: place.website,
          sourceFile: place.sourceFile,
          sourceFormats: place.sourceFormats,
          sourcePath: place.sourcePath,
        },
      })),
  };

  return JSON.stringify(featureCollection, null, 2);
}

export function renderMarkdown(places) {
  const groups = groupByCollection(places);
  const lines = ['# Google Maps Export', ''];

  for (const [collection, groupPlaces] of groups) {
    lines.push(`## ${collection}`, '');

    for (const place of groupPlaces) {
      const link = place.googleMapsUrl ? `[Open in Google Maps](${place.googleMapsUrl})` : '';
      const coords =
        place.latitude !== null && place.longitude !== null
          ? ` (${place.latitude}, ${place.longitude})`
          : '';

      lines.push(`- **${place.name}**${coords}${link ? ` - ${link}` : ''}`);

      if (place.description) {
        lines.push(`  Description: ${place.description}`);
      }

      if (place.note) {
        lines.push(`  Note: ${place.note}`);
      }

      if (place.address) {
        lines.push(`  Address: ${place.address}`);
      }

      if (place.website) {
        lines.push(`  Website: ${place.website}`);
      }

      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

function groupByCollection(places) {
  const groups = new Map();

  for (const place of places) {
    const group = groups.get(place.collection) || [];
    group.push(place);
    groups.set(place.collection, group);
  }

  return [...groups.entries()];
}
