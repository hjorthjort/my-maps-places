import { buildGoogleMapsUrl } from './google-maps.js';
import { cleanText } from './utils.js';

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?\d[\d\s().-]{6,}\d)/;
const ADDRESS_PATTERN = /\b\d{1,5}\s+[A-Z0-9][A-Z0-9.\-'\s]{2,}\s(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|way|platz|allee)\b/i;
const ACCESS_PATTERN = /\b(?:gate code|door code|entry code|alarm|keypad|passcode|password|wifi|wi-fi|buzzer|intercom|key under|lockbox|pin)\b/i;
const BOOKING_PATTERN = /\b(?:booking|reservation|confirm(?:ation)?|pnr|locator|ticket|itinerary)\b/i;

const EXISTS_NAME_PATTERNS = [
  /did not match any locations/i,
  /not on the map/i,
  /place you'?re looking for.*not/i,
  /no results found/i,
  /couldn'?t find/i,
];

export function filterPlacesByBounds(places, bounds) {
  if (!bounds) {
    return [...places];
  }

  return places.filter((place) => {
    if (place.latitude === null || place.longitude === null) {
      return false;
    }

    return (
      place.latitude <= bounds.north &&
      place.latitude >= bounds.south &&
      place.longitude <= bounds.east &&
      place.longitude >= bounds.west
    );
  });
}

export async function buildAreaReport(places, { bounds = null, checkExistence = true } = {}) {
  const filteredPlaces = filterPlacesByBounds(places, bounds);
  const analyzedPlaces = await mapWithConcurrency(
    filteredPlaces,
    4,
    async (place) => analyzePlace(place, { checkExistence }),
  );

  return {
    bounds,
    places: analyzedPlaces,
    summary: summariseAreaReport(places, analyzedPlaces),
    sheet: buildSheetPayload(analyzedPlaces),
  };
}

export function buildSheetPayload(places) {
  const headers = [
    'Title',
    'Description',
    'Still Exists',
    'Exists Reason',
    'Collection',
    'Address',
    'Latitude',
    'Longitude',
    'Google Maps URL',
    'Personal Note',
    'Sensitive Note?',
    'Sensitivity Reasons',
  ];

  const rows = places.map((place) => ({
    values: [
      place.name,
      place.description,
      toExistsLabel(place.stillExistsStatus),
      place.stillExistsReason,
      place.collection,
      place.address,
      place.latitude ?? '',
      place.longitude ?? '',
      place.googleMapsUrl,
      place.note,
      place.sensitiveNote ? 'Review' : '',
      place.sensitiveNoteReasons.join('; '),
    ],
    sensitive: place.sensitiveNote,
  }));

  return {
    headers,
    rows,
  };
}

async function analyzePlace(place, { checkExistence }) {
  const noteAnalysis = analyzeNoteSensitivity(place.note);
  const existence = checkExistence
    ? await checkPlaceStillExists(place)
    : { status: 'unknown', reason: 'Existence check skipped' };

  return {
    ...place,
    sensitiveNote: noteAnalysis.flagged,
    sensitiveNoteReasons: noteAnalysis.reasons,
    stillExistsStatus: existence.status,
    stillExistsReason: existence.reason,
  };
}

export function analyzeNoteSensitivity(note) {
  const cleaned = cleanText(note);
  const reasons = [];

  if (!cleaned) {
    return { flagged: false, reasons };
  }

  if (EMAIL_PATTERN.test(cleaned)) {
    reasons.push('Contains an email address');
  }

  if (PHONE_PATTERN.test(cleaned)) {
    reasons.push('Contains a phone number');
  }

  if (ADDRESS_PATTERN.test(cleaned)) {
    reasons.push('Looks like a street address');
  }

  if (ACCESS_PATTERN.test(cleaned)) {
    reasons.push('Looks like access or security information');
  }

  if (BOOKING_PATTERN.test(cleaned)) {
    reasons.push('Looks like booking or confirmation details');
  }

  return {
    flagged: reasons.length > 0,
    reasons,
  };
}

async function checkPlaceStillExists(place) {
  const lookupUrl = withEnglishLookupUrl(
    place.googleMapsUrl ||
      buildGoogleMapsUrl({
        name: place.name,
        address: place.address,
        latitude: place.latitude,
        longitude: place.longitude,
      }),
  );

  if (!lookupUrl) {
    return {
      status: 'unknown',
      reason: 'No Google Maps lookup URL available',
    };
  }

  try {
    const response = await fetch(lookupUrl, {
      headers: {
        'accept-language': 'en',
        'user-agent': 'Mozilla/5.0 (compatible; MapsExtractor/1.0)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return {
        status: 'unknown',
        reason: `Lookup returned HTTP ${response.status}`,
      };
    }

    const html = await response.text();

    if (EXISTS_NAME_PATTERNS.some((pattern) => pattern.test(html))) {
      return {
        status: 'no',
        reason: 'Google Maps returned a no-result page',
      };
    }

    if (place.name && html.toLowerCase().includes(place.name.toLowerCase())) {
      return {
        status: 'likely',
        reason: 'Place name still appears in the Google Maps result',
      };
    }

    if (html.includes('APP_INITIALIZATION_STATE')) {
      return {
        status: 'unknown',
        reason: 'Google Maps responded, but the result could not be confirmed',
      };
    }

    return {
      status: 'unknown',
      reason: 'Lookup was inconclusive',
    };
  } catch (error) {
    return {
      status: 'unknown',
      reason: error instanceof Error ? error.message : 'Lookup failed',
    };
  }
}

function withEnglishLookupUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('hl', 'en');
    parsed.searchParams.set('gl', 'us');
    return parsed.toString();
  } catch {
    return '';
  }
}

function summariseAreaReport(allPlaces, filteredPlaces) {
  const sensitiveCount = filteredPlaces.filter((place) => place.sensitiveNote).length;
  const likelyExistsCount = filteredPlaces.filter((place) => place.stillExistsStatus === 'likely').length;
  const noLongerExistsCount = filteredPlaces.filter((place) => place.stillExistsStatus === 'no').length;
  const unknownExistsCount = filteredPlaces.filter((place) => place.stillExistsStatus === 'unknown').length;

  return {
    totalPlaces: allPlaces.length,
    selectedPlaces: filteredPlaces.length,
    sensitiveNotes: sensitiveCount,
    likelyExists: likelyExistsCount,
    noLongerExists: noLongerExistsCount,
    unknownExists: unknownExistsCount,
  };
}

function toExistsLabel(status) {
  switch (status) {
    case 'likely':
      return 'Likely';
    case 'no':
      return 'No';
    default:
      return 'Unknown';
  }
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  const workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(workers);
  return results;
}
