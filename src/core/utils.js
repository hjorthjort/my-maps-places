import crypto from 'node:crypto';
import path from 'node:path';

import { load } from 'cheerio';

export function cleanText(value) {
  if (value === null || value === undefined) {
    return '';
  }

  return String(value).replace(/\s+/g, ' ').trim();
}

export function stripHtml(value) {
  const text = cleanText(value);

  if (!text) {
    return '';
  }

  const $ = load(`<body>${text}</body>`);
  return cleanText($.text());
}

export function asArray(value) {
  if (value === null || value === undefined) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

export function asNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

export function maybeE7(value) {
  const numeric = asNumber(value);

  if (numeric === null) {
    return null;
  }

  if (Math.abs(numeric) > 1000) {
    return numeric / 1e7;
  }

  return numeric;
}

export function pickFirstString(object, keys) {
  if (!object || typeof object !== 'object') {
    return '';
  }

  const valueMap = buildNormalisedObjectMap(object);

  for (const key of keys) {
    const value = valueMap.get(normaliseLookupKey(key));

    if (typeof value === 'string') {
      const cleaned = cleanText(value);
      if (cleaned) {
        return cleaned;
      }
    }
  }

  return '';
}

export function pickFirstArrayString(object, keys) {
  if (!object || typeof object !== 'object') {
    return '';
  }

  const valueMap = buildNormalisedObjectMap(object);

  for (const key of keys) {
    const value = valueMap.get(normaliseLookupKey(key));

    if (Array.isArray(value)) {
      const stringValue = value.find((item) => typeof item === 'string' && cleanText(item));
      if (stringValue) {
        return cleanText(stringValue);
      }
    }
  }

  return '';
}

export function stableId(seed) {
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12);
}

export function roundCoordinate(value) {
  if (value === null || value === undefined) {
    return null;
  }

  return Math.round(value * 1e6) / 1e6;
}

export function baseNameWithoutExtension(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

export function ensureLeadingSlash(value) {
  return value.startsWith('/') ? value : `/${value}`;
}

export function compactObject(object) {
  return Object.fromEntries(
    Object.entries(object).filter(([, value]) => {
      if (value === null || value === undefined || value === '') {
        return false;
      }

      if (Array.isArray(value) && value.length === 0) {
        return false;
      }

      return true;
    }),
  );
}

export function uniqueStrings(values) {
  return [...new Set(values.map(cleanText).filter(Boolean))];
}

export function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function buildNormalisedObjectMap(object) {
  const map = new Map();

  for (const [key, value] of Object.entries(object)) {
    map.set(normaliseLookupKey(key), value);
  }

  return map;
}

function normaliseLookupKey(value) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
}
