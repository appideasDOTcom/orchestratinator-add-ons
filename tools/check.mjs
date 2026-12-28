#!/usr/bin/env node
/**
 * Check the whole list: every add-on's folder, and index.json.
 *
 *   node tools/check.mjs [--base <git ref>] [--no-start]
 *
 * This is what runs on every pull request. With --base it also holds the
 * change to what a submission may be: one add-on's folder and index.json,
 * and a version that only goes up. Which add-ons are featured is the
 * repository's owner's to say, so it is never part of a submission. Nor is
 * taking an add-on off the list: a pull request that does is always refused
 * here, and the owner removes one on the main branch.
 *
 * It also says in words what kind of change it is, and who sent the last
 * version of an add-on: "Nothing wrong" would otherwise read as a word on a
 * change to the tools, or on whose add-on this is, and it is neither.
 *
 * --no-start judges the files alone and starts no connector.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { needNode } from './addon.mjs';
import { INDEX_MOST, checkAddon, featuredIn, idsIn, indexText, isLink, linksIn, rootOf, sameNames, straysIn, versionOrder } from './repo.mjs';

needNode();
const root = rootOf();
const at = process.argv.indexOf('--base');
const base = at === -1 ? null : process.argv[at + 1];
if (at !== -1 && (!base || base.startsWith('-'))) {
  console.error('Usage: node tools/check.mjs [--base <git ref>] [--no-start]');
  process.exit(2);
}
const faults = [];
/** What a person has to know beside the faults: what kind of change this is. */
const said = [];
const ids = idsIn(root);
const link = (path) => `${path} is a link. Every file in the list is the file itself.`;
const links = linksIn(root);
for (const path of links) faults.push(link(path));
for (const name of straysIn(root)) faults.push(`add-ons/${name} is not an add-on's folder. add-ons/ holds one folder for each add-on, named for its id, and nothing else.`);
for (const id of ids) faults.push(...(await checkAddon(root, id, { start: !process.argv.includes('--no-start') })).faults);
faults.push(...sameNames(root));

const index = await indexText(root);
const indexPath = join(root, 'index.json');
faults.push(...featuredIn(root).faults);
if (!faults.length && (!existsSync(indexPath) || readFileSync(indexPath, 'utf8') !== index.text)) {
  faults.push('index.json is not what the archives and featured.json say. Run tools/build-index.mjs.');
}
if (Buffer.byteLength(index.text) > INDEX_MOST) faults.push('index.json is larger than 1 MB, and the app takes no list larger than that.');

if (base) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  // --no-renames: a file that was moved is otherwise named by its new place
  // alone, and nobody is told what is gone. -z: a name is given as it is.
  const changed = git('diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`).split('\0').filter(Boolean);
  // Anywhere else in the repository too, when a pull request brings it.
  for (const path of changed) if (!links.includes(path) && !path.startsWith('add-ons/') && isLink(join(root, path))) faults.push(link(path));
  const touched = [...new Set(changed.filter((p) => p.startsWith('add-ons/')).map((p) => p.split('/')[1]))];
  const others = changed.filter((p) => !p.startsWith('add-ons/') && p !== 'index.json');
  // A submission that also changes the tools has changed its own judge: the
  // two never arrive in one pull request.
  if (touched.length && others.length) faults.push(`This changes an add-on and also ${others.slice(0, 5).join(', ')}. A submission changes one add-on's folder and index.json.`);
  if (touched.length > 1) faults.push(`This changes ${touched.length} add-ons (${touched.join(', ')}). One a pull request.`);
  if (others.length && !touched.length) said.push(`This changes no add-on, and nothing here has judged what it does change: ${others.slice(0, 5).join(', ')}${others.length > 5 ? ` and ${others.length - 5} more` : ''}. A person has to read it.`);
  for (const id of touched) {
    let before = null;
    // Its words are not shown: "fatal: path ... not in main" is git's way of saying the add-on is new.
    try { before = JSON.parse(execFileSync('git', ['show', `${base}:add-ons/${id}/release.json`], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { /* new here */ }
    const nowPath = join(root, 'add-ons', id, 'release.json');
    if (before && !existsSync(nowPath)) faults.push(`This takes add-ons/${id} off the list. Only the list's owner does that, on the main branch, so a pull request that does is always refused.`);
    if (!before && existsSync(nowPath)) said.push(`This adds a new add-on, add-ons/${id}.`);
    if (!before || !existsSync(nowPath)) continue;
    // Whose it is cannot be checked here: git's name for a sender is what they typed. The commit is where GitHub shows the account.
    const [commit, sender] = git('log', '-1', '--format=%h%x00%an', base, '--', `add-ons/${id}/release.json`).trim().split('\0');
    said.push(`This changes add-ons/${id}. Its last version, ${before.version}, was sent by ${JSON.stringify((sender ?? '').replace(/\p{C}/gu, ''))} in commit ${commit}. This has to come from the same account.`);
    let now = null;
    try { now = JSON.parse(readFileSync(nowPath, 'utf8')); } catch { /* checkAddon has said it */ }
    if (!now) continue;
    const order = versionOrder(String(now.version), String(before.version));
    if (order < 0) faults.push(`add-ons/${id}: ${before.version} is listed, and ${now.version} is older.`);
    if (order === 0 && now.sha256 !== before.sha256) faults.push(`add-ons/${id}: ${now.version} is already listed with other files. A change is a new version.`);
  }
}

for (const s of said) console.log(s);
if (faults.length) {
  for (const f of faults) console.error(f);
  process.exit(1);
}
console.log(`${ids.length} add-on${ids.length === 1 ? '' : 's'}. Nothing wrong.`);
