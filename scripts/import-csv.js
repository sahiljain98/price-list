#!/usr/bin/env node
'use strict';

/**
 * Merge a spreadsheet (CSV) into the catalog, the single source of truth.
 * Same rules as "Upload a sheet" in the app's Manage screen (see server/services/sheetService.js).
 *
 *   npm run import -- path/to/sheet.csv            apply
 *   npm run import -- path/to/sheet.csv --dry-run  only show what would change
 *
 * In Excel: File > Save As > "CSV UTF-8 (Comma delimited)".
 * The running server picks up the change automatically.
 */
import fs from 'node:fs';
import path from 'node:path';
import config from '../server/config.js';
import { JsonProductRepository } from '../server/repositories/JsonProductRepository.js';
import { createSheetService } from '../server/services/sheetService.js';

(async () => {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--'));
  const dryRun = args.includes('--dry-run');
  if (!file) {
    console.error('Usage: npm run import -- <sheet.csv> [--dry-run]');
    process.exit(1);
  }

  const repo = new JsonProductRepository(path.resolve(config.catalogPath));
  const result = await createSheetService(repo).importCsv(fs.readFileSync(file, 'utf8'), { dryRun });
  const s = result.summary;

  if (!result.ok) {
    console.error(`Nothing was saved. ${result.errorCount || result.errors.length} problem(s):`);
    for (const e of result.errors) console.error(`  ${e}`);
    if (result.errorCount > result.errors.length) console.error(`  …and ${result.errorCount - result.errors.length} more`);
    process.exit(1);
  }
  console.log(`${s.rows} rows: ${s.added} new, ${s.updated} updated (${s.priceChanges} price changes), ${s.unchanged} unchanged.`);
  if (s.newBrands.length) console.log(`New brands: ${s.newBrands.join(', ')}`);
  if (s.newLines.length) console.log(`New product lines: ${s.newLines.join(', ')}`);
  console.log(result.saved ? `Saved to ${path.relative(process.cwd(), config.catalogPath)}.`
    : dryRun ? 'Dry run: nothing saved.' : 'No changes to save.');
})().catch(err => { console.error(`Import failed: ${err.message}`); process.exit(1); });
