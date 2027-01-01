#!/usr/bin/env node
/**
 * Whether what this list holds an add-on to is still what the app does.
 *
 *   node tools/same-as-app.mjs <a folder with the app's repository in it>
 *
 * Three tools are the app's own files, byte for byte. The icon rules are
 * written twice, since the app only needs a yes or no and an author needs a
 * sentence: each rule in one has to be in the other.
 *
 * The app's repository: https://github.com/appideasDOTcom/appideas-mcp-orchestratinator
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tools = dirname(fileURLToPath(import.meta.url));
const app = process.argv[2];
if (!app || app.startsWith('-')) {
  console.error("Usage: node tools/same-as-app.mjs <a folder with the app's repository in it>");
  process.exit(2);
}

const COPIES = [
  ['addon-manifest.mjs', 'src/addon-manifest.js'],
  ['addon-guard.mjs', 'host/addon-guard.js'],
  ['tar.mjs', 'host/addon-tar.js'],
];
/** What only this list asks of an icon: without it a browser draws nothing, and the app would show an empty tile. */
const OURS_ALONE = [String.raw`!/<svg[^>]*\sxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/`];

/** The patterns in one function of a file, each with a "!" when it has to match, or null when the function is not there. */
function patternsIn(text, name) {
  const from = text.indexOf(`function ${name}(`);
  const to = text.indexOf('\n}', from);
  if (from === -1 || to === -1) return null;
  return text.slice(from, to).match(/(?<=[\s([])!?\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/g) ?? [];
}

const faults = [];
const inApp = (path) => {
  if (existsSync(join(app, path))) return readFileSync(join(app, path));
  faults.push(`The app has no ${path}. If it was moved, change its place in tools/same-as-app.mjs.`);
  return null;
};

for (const [ours, theirs] of COPIES) {
  const file = inApp(theirs);
  if (file && !file.equals(readFileSync(join(tools, ours)))) faults.push(`tools/${ours} is not the app's ${theirs}. A change starts in the app and is copied here.`);
}

const list = inApp('src/addon-list.js');
if (list) {
  const theirs = patternsIn(list.toString(), 'iconInOrder');
  const ours = patternsIn(readFileSync(join(tools, 'addon.mjs'), 'utf8'), 'iconFaults');
  if (!theirs?.length || !ours?.length) {
    faults.push("The icon rules can't be read: iconFaults in tools/addon.mjs, or iconInOrder in the app's src/addon-list.js.");
  } else {
    for (const p of theirs) if (!ours.includes(p)) faults.push(`The app has an icon rule that tools/addon.mjs doesn't: ${p}`);
    for (const p of ours) if (!theirs.includes(p) && !OURS_ALONE.includes(p)) faults.push(`tools/addon.mjs has an icon rule that the app doesn't: ${p}`);
  }
}

if (faults.length) {
  for (const f of faults) console.error(f);
  process.exit(1);
}
console.log(`The same as the app: ${COPIES.map(([ours]) => ours).join(', ')} and the icon rules.`);
