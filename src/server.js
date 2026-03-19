import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import multer from 'multer';

import { extractPlaces } from './core/extractor.js';
import {
  createGoogleSheet,
  getGoogleOAuthClientId,
  getGoogleSheetsScope,
} from './core/google-sheets.js';
import { buildAreaReport } from './core/reporting.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 500,
  },
});

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist')));
app.use('/vendor/leaflet-draw', express.static(path.join(__dirname, '..', 'node_modules', 'leaflet-draw', 'dist')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/config', (_req, res) => {
  res.json({
    googleOAuthClientId: getGoogleOAuthClientId(),
    googleSheetsScope: getGoogleSheetsScope(),
  });
});

app.post('/api/extract', upload.array('files', 500), async (req, res) => {
  try {
    const files = req.files || [];

    if (files.length === 0) {
      res.status(400).json({ error: 'Upload at least one file, folder, zip, KML, KMZ, JSON, CSV, or HTML export.' });
      return;
    }

    const rawPaths = Array.isArray(req.body.paths)
      ? req.body.paths
      : req.body.paths
        ? [req.body.paths]
        : [];

    const entries = files.map((file, index) => ({
      relativePath: rawPaths[index] || file.originalname,
      buffer: file.buffer,
    }));

    const result = await extractPlaces(entries);
    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unknown extraction error',
    });
  }
});

app.post('/api/report', async (req, res) => {
  try {
    const places = Array.isArray(req.body.places) ? req.body.places : [];
    const bounds = req.body.bounds || null;

    if (places.length === 0) {
      res.status(400).json({ error: 'Provide extracted places to analyze.' });
      return;
    }

    const result = await buildAreaReport(places, {
      bounds,
      checkExistence: true,
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to build report',
    });
  }
});

app.post('/api/google-sheet', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';
    const title = req.body.title || 'Saved places report';
    const sheetPayload = req.body.sheetPayload;

    if (!sheetPayload?.headers || !sheetPayload?.rows) {
      res.status(400).json({ error: 'Missing sheet payload.' });
      return;
    }

    const result = await createGoogleSheet({
      accessToken,
      title,
      sheetPayload,
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create Google Sheet',
    });
  }
});

const port = Number.parseInt(process.env.PORT || '3000', 10);
app.listen(port, () => {
  process.stdout.write(`Google Maps extractor running at http://localhost:${port}\n`);
});
