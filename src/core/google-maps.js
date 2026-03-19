import { asNumber, cleanText } from './utils.js';

const GOOGLE_MAPS_HOST_PATTERN = /(google\.[^/]+|maps\.app\.goo\.gl|goo\.gl)$/i;

export function isGoogleMapsUrl(value) {
  try {
    const url = new URL(value);
    const hostMatches = GOOGLE_MAPS_HOST_PATTERN.test(url.hostname);
    if (!hostMatches) {
      return false;
    }

    const isDedicatedMapsHost = url.hostname.startsWith('maps.google.');

    return (
      url.hostname === 'maps.app.goo.gl' ||
      url.hostname === 'goo.gl' ||
      isDedicatedMapsHost ||
      url.pathname.includes('/maps')
    );
  } catch {
    return false;
  }
}

export function absolutizeGoogleMapsHref(value) {
  const href = cleanText(value);

  if (!href) {
    return '';
  }

  if (href.startsWith('/')) {
    return new URL(href, 'https://www.google.com').toString();
  }

  return href;
}

export function parseGoogleMapsUrl(value) {
  const href = absolutizeGoogleMapsHref(value);

  if (!href) {
    return {};
  }

  let url;

  try {
    url = new URL(href);
  } catch {
    return {};
  }

  const output = {
    googleMapsUrl: url.toString(),
    latitude: null,
    longitude: null,
    query: '',
  };

  const latLngFromPath = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (latLngFromPath) {
    output.latitude = asNumber(latLngFromPath[1]);
    output.longitude = asNumber(latLngFromPath[2]);
  }

  const q = cleanText(url.searchParams.get('q') || url.searchParams.get('query') || '');
  if (q) {
    output.query = q;

    const qLatLng = q.match(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
    if (qLatLng && output.latitude === null && output.longitude === null) {
      output.latitude = asNumber(qLatLng[1]);
      output.longitude = asNumber(qLatLng[2]);
    }
  }

  const center = cleanText(url.searchParams.get('center') || url.searchParams.get('ll') || '');
  if (center && output.latitude === null && output.longitude === null) {
    const centerMatch = center.match(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
    if (centerMatch) {
      output.latitude = asNumber(centerMatch[1]);
      output.longitude = asNumber(centerMatch[2]);
    }
  }

  const pbLatLng = url.toString().match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pbLatLng && output.latitude === null && output.longitude === null) {
    output.latitude = asNumber(pbLatLng[1]);
    output.longitude = asNumber(pbLatLng[2]);
  }

  return output;
}

export function buildGoogleMapsUrl({ googleMapsUrl, latitude, longitude, name, address }) {
  if (googleMapsUrl) {
    return absolutizeGoogleMapsHref(googleMapsUrl);
  }

  if (latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;
  }

  const query = cleanText([name, address].filter(Boolean).join(', '));
  if (query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  return '';
}
