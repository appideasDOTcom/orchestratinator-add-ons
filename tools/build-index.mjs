#!/usr/bin/env node
/**
 * Write index.json from the archives under add-ons/.
 *
 *   node tools/build-index.mjs
 *
 * The index is never edited by hand: each line of it is read out of an
 * archive's own addon.json, and tools/check.mjs fails when the two differ.
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { indexText, rootOf } from './repo.mjs';

const root = rootOf();
const index = await indexText(root);
if (index.faults.length) {
  for (const f of index.faults) console.error(f);
  process.exit(1);
}
writeFileSync(join(root, 'index.json'), index.text);
console.log('index.json written.');
