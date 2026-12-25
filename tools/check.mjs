#!/usr/bin/env node
/**
 * Check the whole list: every add-on's folder, and index.json.
 *
 *   node tools/check.mjs [--base <git ref>]
 *
 * This is what runs on every pull request. With --base it also holds the
 * change to what a submission may be: one add-on's folder and index.json,
 * and a version that only goes up. Which add-ons are featured is the
 * repository's owner's to say, so it is never part of a submission.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { needNode } from './addon.mjs';
import { checkAddon, featuredIn, idsIn, indexText, rootOf, versionOrder } from './repo.mjs';

needNode();
const root = rootOf();
const faults = [];
const ids = idsIn(root);
for (const id of ids) faults.push(...(await checkAddon(root, id)).faults);

const index = await indexText(root);
const indexPath = join(root, 'index.json');
faults.push(...featuredIn(root).faults);
if (!faults.length && (!existsSync(indexPath) || readFileSync(indexPath, 'utf8') !== index.text)) {
  faults.push('index.json is not what the archives and featured.json say. Run tools/build-index.mjs.');
}

const at = process.argv.indexOf('--base');
if (at !== -1) {
  const base = process.argv[at + 1];
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
  const touched = [...new Set(changed.filter((p) => p.startsWith('add-ons/')).map((p) => p.split('/')[1]))];
  const others = changed.filter((p) => !p.startsWith('add-ons/') && p !== 'index.json');
  // A submission that also changes the tools has changed its own judge: the
  // two never arrive in one pull request.
  if (touched.length && others.length) faults.push(`This changes an add-on and also ${others.slice(0, 5).join(', ')}. A submission changes one add-on's folder and index.json.`);
  if (touched.length > 1) faults.push(`This changes ${touched.length} add-ons (${touched.join(', ')}). One a pull request.`);
  for (const id of touched) {
    let before = null;
    // Its words are not shown: "fatal: path ... not in main" is git's way of saying the add-on is new.
    try { before = JSON.parse(execFileSync('git', ['show', `${base}:add-ons/${id}/release.json`], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { /* new here */ }
    const nowPath = join(root, 'add-ons', id, 'release.json');
    if (!before || !existsSync(nowPath)) continue;
    const now = JSON.parse(readFileSync(nowPath, 'utf8'));
    const order = versionOrder(String(now.version), String(before.version));
    if (order < 0) faults.push(`add-ons/${id}: ${before.version} is listed, and ${now.version} is older.`);
    if (order === 0 && now.sha256 !== before.sha256) faults.push(`add-ons/${id}: ${now.version} is already listed with other files. A change is a new version.`);
  }
}

if (faults.length) {
  for (const f of faults) console.error(f);
  process.exit(1);
}
console.log(`${ids.length} add-on${ids.length === 1 ? '' : 's'}. Nothing wrong.`);
