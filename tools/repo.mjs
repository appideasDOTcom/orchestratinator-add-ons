/**
 * Where things are in this repository, and how one add-on's folder in it is
 * read and written. An add-on's folder holds its files as they are (so a
 * pull request can be read line by line), the archive of those same files
 * (what the app fetches), and release.json (what pins the archive).
 */

import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { faultsOf, indexEntry, manifestIn, namesOf, sha256 } from './addon.mjs';
import { ArchiveFault, packTgz, unpackTgz } from './tar.mjs';

/** The repository's top folder: the one above tools/, or the one a test names. */
export function rootOf(argv = process.argv) {
  const at = argv.indexOf('--root');
  return at === -1 ? resolve(dirname(fileURLToPath(import.meta.url)), '..') : resolve(argv[at + 1]);
}

export const RELEASE = 1;
export const INDEX = 1;
/** The most index.json may be: past it the app takes no list at all, for anybody. */
export const INDEX_MOST = 1024 * 1024;

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Whether something is there and is a link, to a file or a folder, or to nothing. */
export const isLink = (path) => { try { return lstatSync(path).isSymbolicLink(); } catch { return false; } };

/**
 * The links among what this list is made of. GitHub gives an app a link's own
 * text (`../elsewhere/index.json`) and not what it leads to, while every
 * reader here follows it: so a list with one in it can pass each check and be
 * unreadable to everybody. None is ever needed.
 */
export function linksIn(root) {
  const top = ['add-ons', 'index.json', 'featured.json'].filter((n) => isLink(join(root, n)));
  if (top.includes('add-ons')) return top;
  return [...top, ...idsIn(root).flatMap((id) => readdirSync(join(root, 'add-ons', id)).filter((n) => isLink(join(root, 'add-ons', id, n))).map((n) => `add-ons/${id}/${n}`))];
}

const inAddons = (root) => (existsSync(join(root, 'add-ons')) ? readdirSync(join(root, 'add-ons')).filter((n) => n !== '.DS_Store').sort() : []);
const isId = (root, n) => /^[a-z][a-z0-9-]{0,23}$/.test(n) && lstatSync(join(root, 'add-ons', n)).isDirectory();

/** The ids that have a folder under add-ons/, in order. */
export function idsIn(root) {
  return inAddons(root).filter((n) => isId(root, n));
}

/** What else is under add-ons/: a file, a link, or a folder whose name can't be an id. No reader here looks into one, so it is said. */
export function straysIn(root) {
  return inAddons(root).filter((n) => !isId(root, n));
}

/** The names the listed add-ons have, as { id, name }, read from the files beside their archives. */
function namesIn(root) {
  return idsIn(root).flatMap((id) => {
    try { return [{ id, name: String(JSON.parse(readFileSync(join(root, 'add-ons', id, 'addon.json'), 'utf8')).name).trim() }]; } catch { return []; }
  });
}

/** Every two listed add-ons with one name, as the app compares them: a board can't hold both. */
export function sameNames(root) {
  const all = namesIn(root);
  return all.flatMap((a, i) => all.slice(0, i).filter((b) => b.name.toLowerCase() === a.name.toLowerCase()).map((b) => `add-ons/${b.id} and add-ons/${a.id} are both named "${a.name}".`));
}

/** release.json for a set of files and their archive. */
export function releaseOf(files, archive) {
  const m = manifestIn(files);
  return {
    release: RELEASE,
    id: m.id,
    version: m.version,
    compatibility: m.compatibility,
    archive: `${m.id}-${m.version}.tgz`,
    size: archive.length,
    sha256: sha256(archive),
    files: Object.fromEntries(namesOf(m).map((name) => [name, sha256(files.get(name))])),
  };
}

/** Two versions, as numbers: above 0 when a is the later. */
export function versionOrder(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * Write an add-on's folder here from files that have passed faultsOf.
 * A version that is already listed is never written over with other bytes:
 * a computer that holds 1.2.0 must hold what everyone's 1.2.0 is. This
 * cannot tell a version the public list holds from one its author packed a
 * minute ago and has not shared, so `again` writes over the second kind;
 * the pull request's own check (check.mjs --base) is what holds the first.
 */
export function writeAddon(root, files, { again = false } = {}) {
  const m = manifestIn(files);
  const dir = join(root, 'add-ons', m.id);
  const before = existsSync(join(dir, 'release.json')) ? JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8')) : null;
  if (before) {
    const order = versionOrder(m.version, before.version);
    const same = namesOf(m).length === Object.keys(before.files).length && namesOf(m).every((n) => before.files[n] === sha256(files.get(n)));
    if (order === 0 && same) return { dir, release: before, unchanged: true };
    if (order === 0 && !again) return { fault: `${m.id} ${m.version} is already in add-ons/ with other files. If the public list holds it, a change is a new version. If only your own earlier pack does, pack again with --again.` };
    if (order < 0) return { fault: `${m.id} ${before.version} is listed, and ${m.version} is older.` };
  }
  const taken = namesIn(root).find((o) => o.id !== m.id && o.name.toLowerCase() === m.name.toLowerCase());
  if (taken) return { fault: `add-ons/${taken.id} is already named "${taken.name}", and one board can't hold two add-ons with one name.` };
  const archive = packTgz(namesOf(m).map((name) => ({ name, data: files.get(name) })), m.id);
  const release = releaseOf(files, archive);
  if (existsSync(dir)) for (const n of readdirSync(dir)) rmSync(join(dir, n), { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of namesOf(m)) writeFileSync(join(dir, name), files.get(name));
  writeFileSync(join(dir, release.archive), archive);
  writeFileSync(join(dir, 'release.json'), json(release));
  return { dir, release };
}

/**
 * Read one add-on's folder here and say everything wrong with it. What it
 * proves, in order: release.json pins the archive that is there; the archive
 * unpacks to exactly the files beside it, so what was read in review is what
 * is installed; and those files pass the list's rules.
 */
export async function checkAddon(root, id, { start = true } = {}) {
  const dir = join(root, 'add-ons', id);
  const faults = [];
  const say = (text) => faults.push(`add-ons/${id}: ${text}`);
  const here = readdirSync(dir).filter((n) => n !== '.DS_Store');
  let release = null;
  try { release = JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8')); } catch { /* said below */ }
  if (!release || typeof release !== 'object') { say('release.json is missing or is not JSON. Run tools/pack.mjs.'); return { faults }; }
  const archivePath = join(dir, String(release.archive));
  if (typeof release.archive !== 'string' || !/^[a-z][a-z0-9-]{0,23}-[0-9.]+\.tgz$/.test(release.archive) || !existsSync(archivePath)) {
    say(`the archive release.json names, ${JSON.stringify(release.archive ?? null)}, is not there.`);
    return { faults };
  }
  const archive = readFileSync(archivePath);
  if (archive.length !== release.size) say(`${release.archive} is ${archive.length} bytes and release.json says ${release.size}.`);
  if (sha256(archive) !== release.sha256) say(`${release.archive} does not have the sha256 release.json gives.`);
  let files = null;
  let folder = null;
  try {
    const unpacked = unpackTgz(archive);
    folder = unpacked.folder;
    files = new Map(unpacked.files.map((f) => [f.name, f.data]));
  } catch (e) {
    if (!(e instanceof ArchiveFault)) throw e;
    say(e.message);
    return { faults };
  }
  const found = await faultsOf(files, { start });
  for (const f of found) say(f);
  if (found.length) return { faults };

  const m = manifestIn(files);
  if (m.id !== id) say(`the archive's addon.json says id "${m.id}", and the folder is ${id}.`);
  if (folder !== m.id) say(`the archive unpacks to a folder named ${folder}, and its addon.json says id "${m.id}".`);
  const expected = releaseOf(files, archive);
  if (json(release) !== json(expected)) say('release.json is not what tools/pack.mjs writes for this archive. Run tools/pack.mjs.');
  const names = [...namesOf(m), release.archive, 'release.json'];
  for (const n of here) if (!names.includes(n)) say(`${n} is in the folder and is not part of the release.`);
  for (const name of namesOf(m)) {
    const beside = existsSync(join(dir, name)) && statSync(join(dir, name)).isFile() ? readFileSync(join(dir, name)) : null;
    if (!beside) say(`${name} is in the archive and not in the folder.`);
    else if (!beside.equals(files.get(name))) say(`${name} in the folder is not the ${name} in the archive.`);
  }
  return { faults, files, release: expected };
}

/**
 * The ids featured.json names, { ids, faults }. Kept at the top of the
 * repository and not in an add-on's own files, so that no author can feature
 * their own.
 *
 * `faults` is for tools/check.mjs alone. The index is built past every one
 * of them, with what can be read: whoever packs an add-on cannot put right a
 * file that is not theirs to change. An index with none featured is one the
 * app features all of.
 */
export function featuredIn(root) {
  const path = join(root, 'featured.json');
  if (!existsSync(path)) return { ids: [], faults: [] };
  let said = null;
  try { said = JSON.parse(readFileSync(path, 'utf8'))?.featured; } catch { /* said below */ }
  if (!Array.isArray(said) || !said.every((id) => typeof id === 'string')) return { ids: [], faults: ['featured.json is not { "featured": [ids] }.'] };
  const listed = idsIn(root);
  const faults = [];
  for (const id of new Set(said)) {
    if (!listed.includes(id)) faults.push(`featured.json names ${JSON.stringify(id.slice(0, 80))}, which is not in add-ons/.`);
    if (said.indexOf(id) !== said.lastIndexOf(id)) faults.push(`featured.json names ${JSON.stringify(id.slice(0, 80))} twice.`);
  }
  return { ids: said, faults };
}

/** index.json's text for this repository as it stands, from the archives and featured.json alone. */
export async function indexText(root) {
  const addons = [];
  const faults = [];
  const featured = featuredIn(root);
  for (const id of idsIn(root)) {
    const r = await checkAddon(root, id, { start: false });
    if (r.faults.length) faults.push(...r.faults);
    else addons.push(indexEntry(r.files, r.release, { featured: featured.ids.includes(id) }));
  }
  return { text: json({ index: INDEX, addons }), faults };
}
