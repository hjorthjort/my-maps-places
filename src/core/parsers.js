import fs from 'node:fs/promises';
import path from 'node:path';

import AdmZip from 'adm-zip';
import { load } from 'cheerio';
import { XMLParser } from 'fast-xml-parser';
import Papa from 'papaparse';

import {
  absolutizeGoogleMapsHref,
  buildGoogleMapsUrl,
  isGoogleMapsUrl,
  parseGoogleMapsUrl,
} from './google-maps.js';
import {
  asArray,
  asNumber,
  baseNameWithoutExtension,
  cleanText,
  isObject,
  maybeE7,
  pickFirstArrayString,
  pickFirstString,
  stripHtml,
} from './utils.js';

const xmlParser = new XMLParser({
  attributeNamePrefix: '',
  cdataPropName: '__cdata',
  ignoreAttributes: false,
  parseTagValue: false,
  trimValues: false,
});

const PLACE_NAME_KEYS = [
  'name',
  'namn',
  'title',
  'titel',
  'label',
  'placeName',
  'displayName',
  'businessName',
  'locationName',
  'venue',
];
const DESCRIPTION_KEYS = ['description', 'details', 'summary', 'about', 'text', 'body', 'reviewTextPublished'];
const NOTE_KEYS = ['note', 'notes', 'comment', 'comments', 'memo', 'annotation', 'personalNote', 'anteckning', 'kommentar'];
const ADDRESS_KEYS = ['address', 'formattedAddress', 'fullAddress', 'vicinity', 'adress'];
const COLLECTION_KEYS = ['listName', 'list', 'folder', 'folderName', 'mapName', 'layer', 'category', 'group', 'collection'];
const URL_KEYS = ['url', 'href', 'link', 'googleMapsUrl', 'googleMapsUri', 'mapsUrl', 'placeUrl', 'shareUrl', 'webbadress'];
const WEBSITE_KEYS = ['website', 'site', 'homepage'];
const PLACE_ARRAY_KEYS = new Set([
  'places',
  'items',
  'pins',
  'saved',
  'bookmarks',
  'locations',
  'entries',
  'features',
  'results',
  'destinations',
  'favorites',
  'wanttogo',
  'want_to_go',
  'starred',
]);

export function supportsEntryExtension(filePath) {
  return [
    '.zip',
    '.kmz',
    '.kml',
    '.json',
    '.geojson',
    '.csv',
    '.html',
    '.htm',
  ].includes(path.extname(filePath).toLowerCase());
}

export async function parseEntryToPlaces(entry, options = {}) {
  const extension = path.extname(entry.relativePath).toLowerCase();

  try {
    const fileContext = {
      defaultCollection: baseNameWithoutExtension(entry.relativePath),
      sourceFile: entry.relativePath,
      sourceFormat: extension.replace('.', '') || 'unknown',
    };
    const buffer = await getEntryBuffer(entry);

    switch (extension) {
      case '.zip':
      case '.kmz':
        return parseZipEntry({ ...entry, buffer }, options);
      case '.kml':
        return parseKmlEntry(buffer, fileContext);
      case '.geojson':
        return parseGeoJsonEntry(buffer, fileContext);
      case '.json':
        return parseJsonEntry(buffer, fileContext);
      case '.csv':
        return parseCsvEntry(buffer, fileContext);
      case '.html':
      case '.htm':
        return parseHtmlEntry(buffer, fileContext);
      default:
        return [];
    }
  } catch (error) {
    emitWarning(options, entry.relativePath, error);
    return [];
  }
}

async function parseZipEntry(entry, options) {
  const zip = new AdmZip(entry.buffer);
  const output = [];

  for (const nestedEntry of zip.getEntries()) {
    if (nestedEntry.isDirectory) {
      continue;
    }

    const nestedRelativePath = path.join(entry.relativePath, nestedEntry.entryName);
    if (!supportsEntryExtension(nestedRelativePath)) {
      continue;
    }

    const nestedPlaces = await parseEntryToPlaces(
      {
        buffer: nestedEntry.getData(),
        relativePath: nestedRelativePath,
      },
      options,
    );

    output.push(...nestedPlaces);
  }

  return output;
}

function parseKmlEntry(buffer, fileContext) {
  const text = bufferToText(buffer);
  const parsed = xmlParser.parse(text);
  const root = parsed.kml || parsed;
  const output = [];

  walkKmlNode(root.Document || root, [], fileContext, output);
  return output;
}

function walkKmlNode(node, folderPath, fileContext, output) {
  if (!node || typeof node !== 'object') {
    return;
  }

  for (const documentNode of asArray(node.Document)) {
    const nextFolderPath = withFolderName(folderPath, readNodeText(documentNode.name));
    walkKmlNode(documentNode, nextFolderPath, fileContext, output);
  }

  for (const folderNode of asArray(node.Folder)) {
    const nextFolderPath = withFolderName(folderPath, readNodeText(folderNode.name));
    walkKmlNode(folderNode, nextFolderPath, fileContext, output);
  }

  for (const placemark of asArray(node.Placemark)) {
    const place = placemarkToPlace(placemark, folderPath, fileContext);
    if (place) {
      output.push(place);
    }
  }
}

function placemarkToPlace(placemark, folderPath, fileContext) {
  const descriptionHtml = readNodeText(placemark.description);
  const extendedData = extractKmlExtendedData(placemark.ExtendedData);
  const coordinates =
    parseKmlCoordinates(placemark.Point?.coordinates) ||
    parseKmlCoordinates(placemark.LookAt?.longitude && placemark.LookAt?.latitude
      ? `${placemark.LookAt.longitude},${placemark.LookAt.latitude}`
      : '');

  const googleMapsUrl =
    firstMapsUrl([
      pickFirstString(extendedData, URL_KEYS),
      pickFirstString(extendedData, WEBSITE_KEYS),
      descriptionHtml,
    ]) ||
    buildGoogleMapsUrl({
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
      name: readNodeText(placemark.name),
    });

  return {
    name: readNodeText(placemark.name),
    description: stripHtml(descriptionHtml),
    note: pickFirstString(extendedData, NOTE_KEYS),
    address: pickFirstString(extendedData, ADDRESS_KEYS),
    website: pickFirstString(extendedData, WEBSITE_KEYS),
    googleMapsUrl,
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    collection: folderPath.at(-1) || fileContext.defaultCollection,
    sourcePath: folderPath.join(' / '),
    sourceFile: fileContext.sourceFile,
    sourceFormat: fileContext.sourceFormat,
  };
}

function extractKmlExtendedData(extendedData) {
  const output = {};

  for (const item of asArray(extendedData?.Data)) {
    const key = cleanText(item?.name);
    const value = readNodeText(item?.value);
    if (key && value) {
      output[key] = value;
    }
  }

  for (const schema of asArray(extendedData?.SchemaData)) {
    for (const item of asArray(schema?.SimpleData)) {
      const key = cleanText(item?.name);
      const value = readNodeText(item);
      if (key && value) {
        output[key] = value;
      }
    }
  }

  return output;
}

function parseGeoJsonEntry(buffer, fileContext) {
  const text = bufferToText(buffer);
  return parseGeoJsonValue(JSON.parse(text), fileContext);
}

function parseGeoJsonValue(parsed, fileContext) {
  const features =
    parsed.type === 'FeatureCollection'
      ? parsed.features || []
      : Array.isArray(parsed)
        ? parsed
        : parsed.type === 'Feature'
          ? [parsed]
          : [];

  return features
    .map((feature) => {
      const coordinates =
        extractCoordinatesFromValue(feature.geometry?.coordinates, 'coordinates') ||
        extractCoordinatesFromValue(feature.geometry, 'geometry');
      const props = feature.properties || {};
      const location = isObject(props.location) ? props.location : {};
      const placeDetails = isObject(props.place) ? props.place : {};
      const name =
        pickFirstString(props, PLACE_NAME_KEYS) ||
        pickFirstString(location, PLACE_NAME_KEYS) ||
        pickFirstString(placeDetails, PLACE_NAME_KEYS);
      const address =
        pickFirstString(props, ADDRESS_KEYS) ||
        pickFirstString(location, ADDRESS_KEYS) ||
        pickFirstString(placeDetails, ADDRESS_KEYS);
      const googleMapsUrl =
        firstMapsUrl([
          pickFirstString(props, URL_KEYS),
          pickFirstString(location, URL_KEYS),
          pickFirstString(placeDetails, URL_KEYS),
          pickFirstString(props, WEBSITE_KEYS),
        ]) ||
        buildGoogleMapsUrl({
          latitude: coordinates?.latitude ?? null,
          longitude: coordinates?.longitude ?? null,
          name,
          address,
        });

      return {
        name: name || fileContext.defaultCollection,
        description: stripHtml(pickFirstString(props, DESCRIPTION_KEYS)),
        note: stripHtml(pickFirstString(props, NOTE_KEYS)),
        address,
        website: pickFirstString(props, WEBSITE_KEYS),
        googleMapsUrl,
        latitude: coordinates?.latitude ?? null,
        longitude: coordinates?.longitude ?? null,
        collection:
          pickFirstString(props, COLLECTION_KEYS) ||
          fileContext.defaultCollection,
        sourcePath: '',
        sourceFile: fileContext.sourceFile,
        sourceFormat: fileContext.sourceFormat,
      };
    })
    .filter((place) => place.name || place.googleMapsUrl || (place.latitude !== null && place.longitude !== null));
}

function parseJsonEntry(buffer, fileContext) {
  const text = bufferToText(buffer);
  const parsed = JSON.parse(text);

  if (looksLikeGeoJsonValue(parsed)) {
    return parseGeoJsonValue(parsed, fileContext);
  }

  const output = [];

  walkJsonValue(parsed, { ...fileContext, collection: fileContext.defaultCollection, path: [] }, output);

  return output;
}

function looksLikeGeoJsonValue(value) {
  if (Array.isArray(value)) {
    return value.every((item) => isObject(item) && (item.type === 'Feature' || item.geometry || item.properties));
  }

  if (!isObject(value)) {
    return false;
  }

  return value.type === 'FeatureCollection' || value.type === 'Feature' || Array.isArray(value.features);
}

function walkJsonValue(value, context, output) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walkJsonValue(item, { ...context, path: [...context.path, String(index)] }, output);
    });
    return;
  }

  if (!isObject(value)) {
    return;
  }

  const candidate = placeCandidateFromObject(value, context);
  if (candidate) {
    output.push(candidate);
  }

  for (const [key, child] of Object.entries(value)) {
    let nextCollection = context.collection;
    if (Array.isArray(child) && child.some((item) => isObject(item))) {
      nextCollection =
        guessCollectionName(value, key, context) ||
        nextCollection;
    }

    walkJsonValue(child, { ...context, collection: nextCollection, path: [...context.path, key] }, output);
  }
}

function placeCandidateFromObject(object, context) {
  const name = pickFirstString(object, PLACE_NAME_KEYS) || pickFirstArrayString(object, PLACE_NAME_KEYS);
  const description = stripHtml(pickFirstString(object, DESCRIPTION_KEYS));
  const note = stripHtml(pickFirstString(object, NOTE_KEYS));
  const address = pickFirstString(object, ADDRESS_KEYS);
  const collection = pickFirstString(object, COLLECTION_KEYS) || context.collection || context.defaultCollection;
  const googleMapsUrl = firstMapsUrl([
    pickFirstString(object, URL_KEYS),
    findMapsUrlInValue(object),
  ]);
  const coordinates = extractCoordinatesFromValue(object);
  const fromUrl = googleMapsUrl ? parseGoogleMapsUrl(googleMapsUrl) : {};
  const derivedName =
    !name && fromUrl.query && !/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(fromUrl.query)
      ? fromUrl.query
      : '';
  const website = pickFirstString(object, WEBSITE_KEYS);

  const score =
    (name || derivedName ? 1 : 0) +
    (googleMapsUrl ? 2 : 0) +
    (coordinates ? 2 : 0) +
    (description || note ? 1 : 0) +
    (address ? 1 : 0);

  if (score < 3) {
    return null;
  }

  if (looksLikeContainerObject(object) && !googleMapsUrl && !coordinates) {
    return null;
  }

  return {
    name: name || derivedName || context.defaultCollection,
    description,
    note,
    address,
    website,
    googleMapsUrl:
      googleMapsUrl ||
      buildGoogleMapsUrl({
        latitude: coordinates?.latitude ?? fromUrl.latitude ?? null,
        longitude: coordinates?.longitude ?? fromUrl.longitude ?? null,
        name: name || derivedName,
        address,
      }),
    latitude: coordinates?.latitude ?? fromUrl.latitude ?? null,
    longitude: coordinates?.longitude ?? fromUrl.longitude ?? null,
    collection,
    sourcePath: context.path.join(' / '),
    sourceFile: context.sourceFile,
    sourceFormat: context.sourceFormat,
  };
}

function parseCsvEntry(buffer, fileContext) {
  const text = bufferToText(buffer);
  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => cleanText(header),
  });

  return (parsed.data || [])
    .map((row, index) =>
      placeCandidateFromObject(row, {
        ...fileContext,
        collection: fileContext.defaultCollection,
        path: [String(index)],
      }),
    )
    .filter(Boolean);
}

function parseHtmlEntry(buffer, fileContext) {
  const text = bufferToText(buffer);
  const $ = load(text);
  const output = [];

  $('a[href]').each((_, anchor) => {
    const href = absolutizeGoogleMapsHref($(anchor).attr('href') || '');
    if (!href || !(isGoogleMapsUrl(href) || href.includes('/maps/'))) {
      return;
    }

    const parsedUrl = parseGoogleMapsUrl(href);
    const anchorText =
      cleanText($(anchor).text()) ||
      cleanText($(anchor).attr('title') || '') ||
      cleanText($(anchor).attr('aria-label') || '');

    const container = $(anchor).closest('li, article, tr, section, div, p');
    const containerText = cleanText(container.text());
    const description = stripHtml(containerText.replace(anchorText, ''));
    const heading = findNearestHeading($, container);

    output.push({
      name: anchorText || parsedUrl.query || fileContext.defaultCollection,
      description,
      note: '',
      address: '',
      website: '',
      googleMapsUrl: href,
      latitude: parsedUrl.latitude ?? null,
      longitude: parsedUrl.longitude ?? null,
      collection: heading || fileContext.defaultCollection,
      sourcePath: heading || '',
      sourceFile: fileContext.sourceFile,
      sourceFormat: fileContext.sourceFormat,
    });
  });

  return output;
}

function bufferToText(buffer) {
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

async function getEntryBuffer(entry) {
  if (entry.buffer) {
    return entry.buffer;
  }

  if (entry.filePath) {
    return fs.readFile(entry.filePath);
  }

  throw new Error(`Missing upload contents for ${entry.relativePath}`);
}

function emitWarning(options, relativePath, error) {
  if (typeof options.onWarning !== 'function') {
    return;
  }

  options.onWarning({
    file: relativePath,
    error: error instanceof Error ? error.message : String(error),
  });
}

function readNodeText(value) {
  if (typeof value === 'string') {
    return cleanText(value);
  }

  if (isObject(value)) {
    return cleanText(value.__cdata || value['#text'] || '');
  }

  return '';
}

function withFolderName(folderPath, name) {
  const cleaned = cleanText(name);
  return cleaned ? [...folderPath, cleaned] : folderPath;
}

function parseKmlCoordinates(value) {
  const text = cleanText(value);
  if (!text) {
    return null;
  }

  const firstCoordinate = text.split(/\s+/)[0];
  const [longitudeText, latitudeText] = firstCoordinate.split(',');
  const latitude = asNumber(latitudeText);
  const longitude = asNumber(longitudeText);

  if (isValidLatLng(latitude, longitude)) {
    return { latitude, longitude };
  }

  return null;
}

function extractCoordinatesFromValue(value, keyHint = '') {
  if (!value) {
    return null;
  }

  if (Array.isArray(value) && value.length >= 2) {
    const first = asNumber(value[0]);
    const second = asNumber(value[1]);

    if (first !== null && second !== null) {
      if (keyHint.toLowerCase().includes('coord')) {
        if (isValidLatLng(second, first)) {
          return { latitude: second, longitude: first };
        }
      }

      if (isValidLatLng(first, second)) {
        return { latitude: first, longitude: second };
      }

      if (isValidLatLng(second, first)) {
        return { latitude: second, longitude: first };
      }
    }
  }

  if (!isObject(value)) {
    return null;
  }

  const latitude = maybeE7(
    value.lat ??
      value.latitude ??
      value.Latitude ??
      value.latitudeE7 ??
      value.latE7,
  );
  const longitude = maybeE7(
    value.lng ??
      value.lon ??
      value.long ??
      value.longitude ??
      value.Longitude ??
      value.longitudeE7 ??
      value.lngE7,
  );

  if (isValidLatLng(latitude, longitude)) {
    return { latitude, longitude };
  }

  for (const key of ['location', 'geo', 'geometry', 'coordinates', 'point', 'position', 'center']) {
    if (value[key]) {
      const nested = extractCoordinatesFromValue(value[key], key);
      if (nested) {
        return nested;
      }
    }
  }

  return null;
}

function isValidLatLng(latitude, longitude) {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function guessCollectionName(object, childKey, context) {
  const explicit = pickFirstString(object, COLLECTION_KEYS);
  if (explicit) {
    return explicit;
  }

  const containerName = pickFirstString(object, ['title', 'name', 'label']);
  if (containerName && !placeCandidateFromObject(object, { ...context, collection: '', path: context.path })) {
    return containerName;
  }

  if (PLACE_ARRAY_KEYS.has(childKey.toLowerCase())) {
    return humanizeKey(childKey);
  }

  return context.collection;
}

function humanizeKey(value) {
  return cleanText(
    value
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' '),
  )
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function looksLikeContainerObject(object) {
  return Object.entries(object).some(
    ([key, value]) =>
      Array.isArray(value) &&
      value.some((item) => isObject(item)) &&
      (PLACE_ARRAY_KEYS.has(key.toLowerCase()) || value.length > 1),
  );
}

function findMapsUrlInValue(value, depth = 3) {
  if (depth < 0 || value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'string') {
    const href = absolutizeGoogleMapsHref(value);
    return isGoogleMapsUrl(href) || href.includes('/maps/') ? href : '';
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const candidate = findMapsUrlInValue(item, depth - 1);
      if (candidate) {
        return candidate;
      }
    }

    return '';
  }

  if (!isObject(value)) {
    return '';
  }

  for (const nestedValue of Object.values(value)) {
    const candidate = findMapsUrlInValue(nestedValue, depth - 1);
    if (candidate) {
      return candidate;
    }
  }

  return '';
}

function firstMapsUrl(values) {
  for (const value of values) {
    const href = cleanText(value);
    if (!href) {
      continue;
    }

    const directUrl = href.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
    const candidate = absolutizeGoogleMapsHref(directUrl || href);
    if (candidate && (isGoogleMapsUrl(candidate) || candidate.includes('/maps/'))) {
      return candidate;
    }
  }

  return '';
}

function findNearestHeading($, element) {
  let current = element;

  while (current && current.length) {
    const previousHeading = current.prevAll('h1, h2, h3, h4').first();
    if (previousHeading.length) {
      return cleanText(previousHeading.text());
    }

    current = current.parent();
  }

  return cleanText($('h1, h2').first().text());
}
