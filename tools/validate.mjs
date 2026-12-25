#!/usr/bin/env node
/**
 * Check an add-on's folder before it is packed or submitted.
 *
 *   node tools/validate.mjs <folder>
 *
 * Says every fault as a sentence and ends with 1, or says what it found and
 * ends with 0. It starts the connector, on this computer, the way
 * Orchestratinator does (Node's permission flags, a folder of its own, only
 * the environment the manifest names) and asks for its tools. It calls none
 * of them, so it needs no key and reaches no service.
 */

import { resolve } from 'node:path';

import { faultsOf, manifestIn, needNode, readFolder } from './addon.mjs';

const folder = process.argv[2];
if (!folder || folder.startsWith('--')) {
  console.error('Usage: node tools/validate.mjs <folder>');
  process.exit(2);
}
needNode();
const read = readFolder(resolve(folder));
const faults = read.fault ? [read.fault] : await faultsOf(read.files);
if (faults.length) {
  for (const f of faults) console.error(f);
  process.exit(1);
}
const m = manifestIn(read.files);
for (const name of read.left) console.log(`${name} is in the folder and is not packed: an add-on is the files its manifest names, LICENSE and README.md.`);
console.log(`${m.name} ${m.version} (${m.id}): ${[m.server && `${m.server.tools.length} tools`, m.view && 'a view'].filter(Boolean).join(', ')}. Nothing wrong.`);
// For whoever reads it before it is on the list: these are the calls nobody is asked about.
if (m.server?.everyday) console.log(`Runs without asking: ${m.server.everyday.map((e) => (typeof e === 'string' ? e : `${e.tool} (asks with ${e.unless.join(', ')})`)).join(', ')}.`);
// Said every time, so "nothing wrong" is not read as "it works".
if (m.server?.entry_point) console.log('The connector started and listed its tools. No tool was called.');
