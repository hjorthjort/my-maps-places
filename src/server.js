import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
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
const uploadDir = path.join(os.tmpdir(), 'google-maps-extractor-uploads');
const maxUploadFileSizeBytes = 1024 * 1024 * 1024;

fs.mkdirSync(uploadDir, { recursive: true });

const app = express();
const upload = multer({
  dest: uploadDir,
  limits: {
    fileSize: maxUploadFileSizeBytes,
    files: 2000,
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

app.post('/api/extract', upload.array('files', 2000), async (req, res) => {
  const files = req.files || [];

  try {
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
      filePath: file.path,
    }));

    const result = await extractPlaces(entries);
    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unknown extraction error',
    });
  } finally {
    await cleanupUploadedFiles(files);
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

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        error: `Upload too large. The current limit is 1 GB per file. Your 322 MB archive should fit after restarting the server.`,
      });
      return;
    }

    if (error.code === 'LIMIT_FILE_COUNT') {
      res.status(413).json({
        error: 'Too many uploaded files. The current limit is 2000 files per upload.',
      });
      return;
    }
  }

  res.status(500).json({
    error: error instanceof Error ? error.message : 'Unexpected server error',
  });
});

const port = Number.parseInt(process.env.PORT || '3000', 10);
app.listen(port, () => {
  process.stdout.write(`Google Maps extractor running at http://localhost:${port}\n`);
});

async function cleanupUploadedFiles(files) {
  await Promise.allSettled(
    files.map((file) => {
      if (!file?.path) {
        return Promise.resolve();
      }

      return fsp.rm(file.path, { force: true });
    }),
  );
}
