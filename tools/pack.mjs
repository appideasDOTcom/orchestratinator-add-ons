#!/usr/bin/env node
/**
 * Put an add-on into this list: check its folder, then write add-ons/<id>/
 * (its files, their archive, release.json) and index.json.
 *
 *   node tools/pack.mjs <folder> [--again]
 *
 * Nothing is written when anything is wrong with it. --again packs a
 * version over your own earlier pack of the same version, before it has
 * been shared.
 */

import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { faultsOf, needNode, readFolder } from './addon.mjs';
import { indexText, rootOf, writeAddon } from './repo.mjs';

const folder = process.argv[2];
if (!folder || folder.startsWith('--')) {
  console.error('Usage: node tools/pack.mjs <folder> [--again]');
  process.exit(2);
}
needNode();
const root = rootOf();
const read = readFolder(resolve(folder));
const faults = read.fault ? [read.fault] : await faultsOf(read.files);
if (!faults.length) {
  const wrote = writeAddon(root, read.files, { again: process.argv.includes('--again') });
  if (wrote.fault) faults.push(wrote.fault);
  else {
    const index = await indexText(root);
    faults.push(...index.faults);
    if (!index.faults.length) {
      writeFileSync(join(root, 'index.json'), index.text);
      const r = wrote.release;
      for (const name of read.left) console.log(`${name} is in the folder and is not packed.`);
      console.log(wrote.unchanged ? `add-ons/${r.id} already holds ${r.version}.` : `add-ons/${r.id}/${r.archive}, ${r.size} bytes, sha256 ${r.sha256}`);
    }
  }
}
if (faults.length) {
  for (const f of faults) console.error(f);
  process.exit(1);
}
