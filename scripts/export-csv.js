#!/usr/bin/env node
'use strict';

/**
 * Write the whole catalog as a spreadsheet (CSV) to edit in Excel, then `npm run import` it back.
 * The same file as "Download sheet" in the app's Manage screen.
 *
 *   npm run export                       -> prices-YYYY-MM-DD.csv in the current folder
 *   npm run export -- path/to/file.csv
 */
import fs from 'node:fs';
import path from 'node:path';
import config from '../server/config.js';
import { JsonProductRepository } from '../server/repositories/JsonProductRepository.js';
import { createSheetService } from '../server/services/sheetService.js';

(async () => {
  const out = process.argv[2] || `prices-${new Date().toISOString().slice(0, 10)}.csv`;
  const repo = new JsonProductRepository(path.resolve(config.catalogPath));
  const csv = await createSheetService(repo).exportCsv();
  fs.writeFileSync(out, '﻿' + csv); // BOM so Excel shows ₹ and accents correctly
  console.log(`Wrote ${out} (${csv.split('\n').length - 2} products).`);
})().catch(err => { console.error(`Export failed: ${err.message}`); process.exit(1); });
