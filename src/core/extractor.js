import fs from 'node:fs/promises';
import path from 'node:path';

import { buildGoogleMapsUrl } from './google-maps.js';
import { parseEntryToPlaces } from './parsers.js';
import {
  cleanText,
  roundCoordinate,
  stableId,
  uniqueStrings,
} from './utils.js';
import {
  renderCsv,
  renderGeoJson,
  renderJson,
  renderMarkdown,
} from './serializers.js';

export async function extractPlaces(entries) {
  const rawPlaces = [];
  const warnings = [];

  for (const entry of entries) {
    rawPlaces.push(...(await parseEntryToPlaces(entry, {
      onWarning: (warning) => warnings.push(warning),
    })));
  }

  const places = dedupePlaces(rawPlaces.map(finalisePlace))
    .sort((left, right) => {
      const collectionCompare = left.collection.localeCompare(right.collection);
      if (collectionCompare !== 0) {
        return collectionCompare;
      }

      return left.name.localeCompare(right.name);
    });

  return {
    places,
    warnings,
    summary: summarisePlaces(places),
    artifacts: {
      json: renderJson(places),
      csv: renderCsv(places),
      geojson: renderGeoJson(places),
      markdown: renderMarkdown(places),
    },
  };
}

export async function loadEntriesFromPaths(inputPaths) {
  const output = [];

  for (const inputPath of inputPaths) {
    const absolutePath = path.resolve(inputPath);
    const stats = await fs.stat(absolutePath);

    if (stats.isDirectory()) {
      output.push(...(await readDirectoryEntries(absolutePath, absolutePath)));
      continue;
    }

    output.push({
      relativePath: path.basename(absolutePath),
      buffer: await fs.readFile(absolutePath),
    });
  }

  return output;
}

async function readDirectoryEntries(rootPath, currentPath) {
  const dirEntries = await fs.readdir(currentPath, { withFileTypes: true });
  const output = [];

  for (const dirEntry of dirEntries) {
    const absolutePath = path.join(currentPath, dirEntry.name);

    if (dirEntry.isDirectory()) {
      output.push(...(await readDirectoryEntries(rootPath, absolutePath)));
      continue;
    }

    output.push({
      relativePath: path.relative(rootPath, absolutePath),
      buffer: await fs.readFile(absolutePath),
    });
  }

  return output;
}

function finalisePlace(place) {
  const latitude = roundCoordinate(place.latitude);
  const longitude = roundCoordinate(place.longitude);
  const name = cleanText(place.name || 'Unnamed place');
  const collection = cleanText(place.collection || 'Imported');
  const description = cleanText(place.description);
  const note = cleanText(place.note);
  const address = cleanText(place.address);
  const googleMapsUrl = buildGoogleMapsUrl({
    googleMapsUrl: cleanText(place.googleMapsUrl),
    latitude,
    longitude,
    name,
    address,
  });
  const sourceFile = cleanText(place.sourceFile);
  const sourceFormat = cleanText(place.sourceFormat);

  const baseRecord = {
    id: '',
    name,
    collection,
    collections: uniqueStrings([collection]),
    description,
    note,
    address,
    latitude,
    longitude,
    googleMapsUrl,
    website: cleanText(place.website),
    sourceFile,
    sourceFiles: uniqueStrings([sourceFile]),
    sourceFormat,
    sourceFormats: uniqueStrings([sourceFormat]),
    sourcePath: cleanText(place.sourcePath),
  };

  baseRecord.id = stableId(signatureForPlace(baseRecord));
  return baseRecord;
}

function dedupePlaces(places) {
  const output = new Map();

  for (const place of places) {
    const signature = signatureForPlace(place);
    const existing = output.get(signature);

    if (!existing) {
      output.set(signature, place);
      continue;
    }

    output.set(signature, mergePlaces(existing, place));
  }

  return [...output.values()];
}

function mergePlaces(left, right) {
  const merged = {
    ...left,
    name: longer(left.name, right.name),
    collection: longer(left.collection, right.collection),
    collections: uniqueStrings([...left.collections, ...right.collections]),
    description: longer(left.description, right.description),
    note: longer(left.note, right.note),
    address: longer(left.address, right.address),
    latitude: left.latitude ?? right.latitude ?? null,
    longitude: left.longitude ?? right.longitude ?? null,
    googleMapsUrl: left.googleMapsUrl || right.googleMapsUrl,
    website: left.website || right.website,
    sourceFile: left.sourceFile || right.sourceFile,
    sourceFiles: uniqueStrings([...left.sourceFiles, ...right.sourceFiles]),
    sourceFormat: left.sourceFormat || right.sourceFormat,
    sourceFormats: uniqueStrings([...left.sourceFormats, ...right.sourceFormats]),
    sourcePath: longer(left.sourcePath, right.sourcePath),
  };

  merged.id = stableId(signatureForPlace(merged));
  return merged;
}

function longer(left, right) {
  return (right?.length || 0) > (left?.length || 0) ? right : left;
}

function signatureForPlace(place) {
  const lat = place.latitude === null ? '' : String(place.latitude);
  const lng = place.longitude === null ? '' : String(place.longitude);
  const url = normaliseUrlForSignature(place.googleMapsUrl);
  return [place.name.toLowerCase(), lat, lng, url].join('|');
}

function normaliseUrlForSignature(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('authuser');
    parsed.searchParams.delete('hl');
    parsed.searchParams.delete('gl');
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return cleanText(url).toLowerCase();
  }
}

function summarisePlaces(places) {
  const collectionCounts = new Map();
  const sourceCounts = new Map();

  for (const place of places) {
    collectionCounts.set(place.collection, (collectionCounts.get(place.collection) || 0) + 1);
    for (const format of place.sourceFormats) {
      sourceCounts.set(format, (sourceCounts.get(format) || 0) + 1);
    }
  }

  return {
    totalPlaces: places.length,
    collections: [...collectionCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    sourceFormats: [...sourceCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
  };
}
