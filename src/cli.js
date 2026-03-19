#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';

import { Command } from 'commander';

import { extractPlaces, loadEntriesFromPaths } from './core/extractor.js';

const program = new Command();

program
  .name('gme')
  .description('Extract Google Maps saved places or My Maps pins into shareable formats.')
  .argument('<inputs...>', 'One or more files or directories to scan')
  .option('-o, --out <directory>', 'Output directory', 'output')
  .action(async (inputs, options) => {
    const entries = await loadEntriesFromPaths(inputs);
    const result = await extractPlaces(entries);

    const outDir = path.resolve(options.out);
    await fs.mkdir(outDir, { recursive: true });

    await Promise.all([
      fs.writeFile(path.join(outDir, 'places.json'), result.artifacts.json),
      fs.writeFile(path.join(outDir, 'places.csv'), result.artifacts.csv),
      fs.writeFile(path.join(outDir, 'places.geojson'), result.artifacts.geojson),
      fs.writeFile(path.join(outDir, 'places.md'), result.artifacts.markdown),
    ]);

    process.stdout.write(
      [
        `Extracted ${result.summary.totalPlaces} places.`,
        `Collections: ${result.summary.collections.map((item) => `${item.name} (${item.count})`).join(', ') || 'none'}.`,
        `Wrote output to ${outDir}.`,
      ].join('\n') + '\n',
    );
  });

program.parseAsync(process.argv);
