import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import multer from 'multer';

import { extractPlaces } from './core/extractor.js';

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

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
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

const port = Number.parseInt(process.env.PORT || '3000', 10);
app.listen(port, () => {
  process.stdout.write(`Google Maps extractor running at http://localhost:${port}\n`);
});
