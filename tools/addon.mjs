/**
 * What this list holds an add-on to, in one place: the validator, the pack
 * step, the index and the whole-repository check all read an add-on through
 * here, so a rule cannot be true in one of them and not in another.
 *
 * The manifest's own rules are Orchestratinator's (addon-manifest.mjs, a
 * byte copy of the app's file). The rest are this list's: a licence and a
 * README, the app version it needs, files that are text a person can read,
 * and a connector that starts and lists its tools the way the app runs it.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { guarded } from './addon-guard.mjs';
import { envOf, strictFaults, validateManifest } from './addon-manifest.mjs';

const KB = 1024;
const MOST_WORDS = 100 * KB;
/** What the app sends a connector as the protocol's version today. */
export const PROTOCOL = '2025-11-25';
/** How long the app gives a connector to answer initialize; the list gives the same. */
export const ANSWER_MS = 5000;
const END_MS = 3000;

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** What template/addon.json has for an author, so that a copy nobody finished is not listed under a name nobody chose. */
const TEMPLATE_AUTHOR = 'Your name';

/**
 * Stop with a sentence on a Node that cannot start a connector as the app
 * does. Without it an older Node refuses the permission flags, and the fault
 * reads as though the author's connector had failed.
 */
export function needNode() {
  if (Number(process.versions.node.split('.')[0]) >= 24) return;
  console.error(`This needs Node 24 or later (this is ${process.versions.node}): it starts a connector as Orchestratinator does.`);
  process.exit(2);
}

/** The files a release holds, by its manifest, in the order every list here uses. */
export function namesOf(manifest) {
  return ['addon.json', manifest.server?.entry_point, manifest.view?.entry_point, manifest.icon, 'LICENSE', 'README.md'].filter(Boolean);
}

function textOf(data) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    return text.includes('\u0000') ? null : text;
  } catch {
    return null;
  }
}

/** A parsed addon.json out of a file's bytes, or the sentence that says why not. */
export function manifestOf(data) {
  const text = data ? textOf(data) : null;
  if (text === null) return { fault: data ? 'addon.json is not text.' : 'addon.json is not in the folder.' };
  try {
    return { raw: JSON.parse(text) };
  } catch {
    return { fault: 'addon.json is not JSON.' };
  }
}

/**
 * Read an add-on's folder: the manifest and the files it names, with LICENSE
 * and README.md. Anything else in the folder is left where it is, as the app
 * leaves it, and named in `left` so its author is told (a picture a README
 * shows would otherwise go missing without a word). Gives { files: Map(name
 * -> bytes), left } or { fault, files } when the manifest cannot be read.
 */
export function readFolder(dir) {
  const at = (name) => join(dir, name);
  const read = (name) => (existsSync(at(name)) && statSync(at(name)).isFile() ? readFileSync(at(name)) : null);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return { fault: `${dir} is not a folder.` };
  const files = new Map();
  const take = (names) => { for (const name of names) { const data = read(name); if (data) files.set(name, data); } };
  take(['addon.json', 'LICENSE', 'README.md']);
  const parsed = manifestOf(files.get('addon.json'));
  const checked = parsed.fault ? null : validateManifest(parsed.raw);
  // With a manifest that cannot be read the names of its files are not
  // known: faultsOf still says everything it can from the three above.
  if (!checked?.ok) return { files, left: [] };
  take(namesOf(checked.manifest));
  const left = readdirSync(dir).filter((n) => !n.startsWith('.') && !files.has(n)).sort();
  return { files, left };
}

/**
 * An icon is drawn as an image, so nothing in it runs wherever it is shown.
 * These are refused all the same: the list's own pages and other people's
 * tools may show it another way, and none of them is needed to draw a mark.
 */
function iconFaults(text) {
  const faults = [];
  if (!/^\s*(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(text)) faults.push('icon.svg does not begin with <svg.');
  if (!/<svg[^>]*\bviewBox\s*=\s*["']0 0 24 24["']/i.test(text)) faults.push('icon.svg does not have viewBox="0 0 24 24".');
  const refused = [
    [/<script[\s>/]/i, 'a script'], [/<foreignObject[\s>/]/i, 'a foreignObject'], [/<text[\s>/]/i, 'text'],
    [/<image[\s>/]/i, 'an image'], [/<a[\s>/]/i, 'a link'], [/<style[\s>/]/i, 'a style sheet'],
    [/<!(DOCTYPE|ENTITY)/i, 'a document type'], [/\son[a-z]+\s*=/i, 'an event attribute'],
    [/\b(xlink:)?href\s*=\s*["'](?!#)/i, 'an address'], [/url\(\s*["']?(?!#)/i, 'an address'],
  ];
  for (const [re, what] of refused) if (re.test(text)) faults.push(`icon.svg has ${what} in it.`);
  return [...new Set(faults)];
}

/**
 * What a connector loads, as far as its text says: a module named in a
 * require or an import that is not one of Node's own. A name built while it
 * runs cannot be read this way; the start under the app's own flags, in a
 * folder that holds nothing but the add-on, is what proves the rest.
 */
function connectorFaults(name, text) {
  const own = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
  const found = new Set();
  const patterns = [
    /(?:^|[;\n])\s*(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) if (!own.has(m[1])) found.add(m[1]);
  return [...found].map((m) => `${name} loads ${JSON.stringify(m.slice(0, 80))}, which is not one of Node's built-in modules.`);
}

/**
 * A view is shown with nothing but itself: no script, style, image, font or
 * frame by address. The app's frame refuses each of these without a word, so
 * the list says them, and an author reads it here instead of in a window
 * that drew half a page. An <a href> is not one of them: it is how a view
 * names the link it asks the app to open.
 */
function viewFaults(name, text) {
  const faults = [];
  const refused = [
    [/<script\b[^>]*\bsrc\s*=/i, 'a script loaded by address'], [/<link\b[^>]*\bhref\s*=/i, 'a <link> to another file'],
    [/<(iframe|frame|object|embed|base)[\s>/]/i, 'a frame, an object or a base address'],
    [/<meta\b[^>]*\bhttp-equiv\s*=/i, 'a <meta http-equiv>'], [/@import\b/i, 'an @import'],
    [/\b(src|action|poster|srcset|data)\s*=\s*["']?\s*(https?:)?\/\//i, 'something it loads or sends to by address'],
    [/url\(\s*["']?\s*(https?:)?\/\//i, 'something it loads or sends to by address'],
  ];
  for (const [re, what] of refused) if (re.test(text)) faults.push(`${name} has ${what}. A view is one file with no network of its own.`);
  return [...new Set(faults)];
}

/** A value for each setting, so a connector starts as it does once a person has filled the form. */
function standIns(manifest) {
  const values = {};
  for (const [key, s] of Object.entries(manifest.user_config ?? {})) {
    if (s.default !== undefined && s.default !== null && s.default !== '') continue;
    values[key] = s.options ? s.options[0] : s.type === 'boolean' ? false : s.type === 'number' ? 1 : 'test';
  }
  return values;
}

/**
 * Start the connector as the app does and ask for its tools.
 *
 * In a new folder holding only the add-on's files, by its real path, under
 * Node's permission flags, with only the environment its manifest names:
 * the command line is the app's, flag for flag. No tool is called, so
 * nothing goes to the service the add-on is for, and no key is needed.
 */
function startAndList(manifest, files) {
  return inOwnFolder(files, (dir) => talk(manifest, dir));
}

/**
 * Do `work(dir)` with the add-on's files alone in a new folder, given by its
 * real path, and remove the folder afterwards. A connector started there can
 * read nothing its author happened to have beside it.
 */
export async function inOwnFolder(files, work) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'addon-check-')));
  try {
    for (const [name, data] of files) writeFileSync(join(dir, name), data);
    return await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The command line and the environment the app starts a connector with, for
 * these settings' values. It is in one place so that the validator and
 * tools/call.mjs start a connector the same way, flag for flag. `ahead` is
 * flags to load something else in front of it (call.mjs's stand-in), in
 * place of the guard that keeps it off this computer (addon-guard.mjs).
 */
export function startOf(manifest, dir, values, ahead = null) {
  const file = join(dir, manifest.server.entry_point);
  // On Windows a program is given the person's value of these when they are left out, so they are given empty, as the app gives them.
  const own = process.platform === 'win32' ? { ...Object.fromEntries(['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'PATH', 'SYSTEMDRIVE', 'TEMP', 'USERDOMAIN', 'USERNAME', 'WINDIR'].map((k) => [k, ''])), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } : {};
  return {
    args: ['--permission', `--allow-fs-read=${dir}`, '--disallow-code-generation-from-strings', ...(ahead ? [...ahead, file] : guarded(file))],
    env: { ...own, ...envOf(manifest, values) },
  };
}

function talk(manifest, dir) {
  const entry = manifest.server.entry_point;
  const { args, env } = startOf(manifest, dir, standIns(manifest));
  return new Promise((resolve) => {
    const faults = [];
    let said = '';
    let done = false;
    let child = null;
    const waits = new Map();
    let nextId = 0;
    const quote = () => {
      const line = said.trim().split('\n').pop()?.trim().slice(0, 160);
      return line ? ` It said: ${line}` : '';
    };
    const finish = (fault) => {
      if (done) return;
      done = true;
      if (fault) faults.push(fault);
      for (const w of waits.values()) clearTimeout(w.timer);
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      resolve(faults);
    };
    try {
      child = spawn(process.execPath, args, { cwd: dirname(dir), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      finish(`${entry} could not be started: ${e.message}`);
      return;
    }
    child.on('error', (e) => finish(`${entry} could not be started: ${e.message}`));
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => { said = (said + d).slice(-4000); });
    child.on('exit', (code) => {
      if (!done) finish(`${entry} ended${code === null ? '' : ` with code ${code}`} before it had answered.${quote()}`);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      let m = null;
      try { m = JSON.parse(line); } catch { finish(`${entry} wrote a line to stdout that is not JSON; stdout carries only its answers.`); return; }
      const w = waits.get(m?.id);
      if (!w) return;
      waits.delete(m.id);
      clearTimeout(w.timer);
      w.resolve(m);
    });
    const request = (method, params) => new Promise((res) => {
      const id = ++nextId;
      const timer = setTimeout(() => finish(`${entry} did not answer ${method} within ${ANSWER_MS / 1000} seconds.${quote()}`), ANSWER_MS);
      waits.set(id, { resolve: res, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
    });
    (async () => {
      const init = await request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'orchestratinator', version: '1' } });
      if (!init.result) { finish(`${entry} answered initialize with an error.${quote()}`); return; }
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const list = await request('tools/list');
      const tools = list.result?.tools;
      if (!Array.isArray(tools)) { finish(`${entry} answered tools/list with no list of tools.${quote()}`); return; }
      const names = tools.map((t) => t?.name);
      const declared = manifest.server.tools;
      for (const n of declared) if (!names.includes(n)) faults.push(`server.tools names "${n}", and ${entry} does not list it.`);
      for (const n of names) if (!declared.includes(n)) faults.push(`${entry} lists a tool, ${JSON.stringify(String(n).slice(0, 80))}, that server.tools does not name.`);
      for (const t of tools) {
        if (typeof t?.description !== 'string' || !t.description.trim()) faults.push(`The tool "${t?.name}" has no description.`);
        if (t?.inputSchema?.type !== 'object') faults.push(`The tool "${t?.name}" has no inputSchema of type "object".`);
      }
      // A name that no argument has would never make it ask.
      for (const e of manifest.server.everyday ?? []) {
        const args = tools.find((t) => t?.name === e.tool)?.inputSchema?.properties ?? {};
        for (const a of e.unless ?? []) if (!Object.hasOwn(args, a)) faults.push(`server.everyday has "${e.tool}" ask with "${a}", and that tool has no such argument.`);
      }
      // It ends when stdin closes: a connector that stays is a process left
      // on someone's computer each time a desk closes.
      const gone = () => child.exitCode !== null || child.signalCode !== null;
      const ended = new Promise((res) => { if (gone()) res(true); else child.once('exit', () => res(true)); });
      done = true;
      child.stdin.end();
      const timer = setTimeout(() => {
        faults.push(`${entry} did not end within ${END_MS / 1000} seconds of stdin closing.`);
        child.kill('SIGKILL');
      }, END_MS);
      await ended;
      clearTimeout(timer);
      resolve(faults);
    })();
  });
}

/**
 * Every fault this list finds in an add-on's files (Map of name -> bytes),
 * as plain sentences; empty when it may be listed. `start: false` leaves the
 * connector unstarted, for a reader that only needs the files judged.
 *
 * The app's own validator stops at a manifest's first fault, so that is the
 * one manifest fault said; everything this list can still judge is said with
 * it, so an author does not fix one line to be shown the next.
 */
export async function faultsOf(files, { start = true } = {}) {
  const words = [];
  for (const name of ['LICENSE', 'README.md']) {
    if (!files.has(name)) words.push(`${name} is not in the folder.`);
    else if (files.get(name).length > MOST_WORDS) words.push(`${name} is larger than ${MOST_WORDS / KB} KB.`);
  }
  const parsed = manifestOf(files.get('addon.json'));
  if (parsed.fault) return [parsed.fault, ...words];
  const { raw } = parsed;
  const strict = strictFaults(raw);
  if (raw?.author?.name === TEMPLATE_AUTHOR) strict.push(`author.name is still the template's "${TEMPLATE_AUTHOR}".`);
  if (raw && typeof raw === 'object' && !raw.compatibility) strict.push('compatibility.orchestratinator is missing: the list says which version of Orchestratinator an add-on needs, as ">=0.20.0".');
  const first = validateManifest(raw);
  if (!first.ok) return [first.fault, ...strict, ...words];
  const size = (name) => (name && files.has(name) ? files.get(name).length : null);
  const m = first.manifest;
  const sized = validateManifest(raw, { connector: size(m.server?.entry_point), view: size(m.view?.entry_point), icon: size(m.icon) });

  const faults = [...(sized.ok ? [] : [sized.fault]), ...strict, ...words];
  const names = namesOf(m);
  for (const name of files.keys()) if (!names.includes(name)) faults.push(`${name} is with the add-on and its manifest does not name it.`);
  const texts = new Map();
  for (const [name, data] of files) {
    const text = textOf(data);
    if (text === null) faults.push(`${name} is not text.`);
    else if (!text.trim()) faults.push(`${name} is empty.`);
    else texts.set(name, text);
  }
  if (m.icon && texts.has(m.icon)) faults.push(...iconFaults(texts.get(m.icon)));
  if (m.view && texts.has(m.view.entry_point)) faults.push(...viewFaults(m.view.entry_point, texts.get(m.view.entry_point)));
  if (m.server && texts.has(m.server.entry_point)) {
    const loads = connectorFaults(m.server.entry_point, texts.get(m.server.entry_point));
    faults.push(...loads);
    if (start && !loads.length && sized.ok) faults.push(...await startAndList(m, files));
  }
  return faults;
}

/** The normalised manifest of files that have already passed faultsOf. */
export function manifestIn(files) {
  return validateManifest(manifestOf(files.get('addon.json')).raw).manifest;
}

/**
 * An add-on's line in index.json: its packed addon.json whole, its icon as
 * text, and what is needed to fetch the archive. Nothing here is typed by
 * hand or picked out, so the list cannot show one thing and the archive hold
 * another: the app draws an add-on from `manifest` before it is added, and
 * will not add an archive whose own addon.json says anything else.
 *
 * `featured` is the one thing in it that is not the add-on's: this
 * repository's owner says it, in featured.json (featuredIn, repo.mjs). A line
 * that is not featured does not have the field.
 */
export function indexEntry(files, release, { featured = false } = {}) {
  const { raw } = manifestOf(files.get('addon.json'));
  return {
    manifest: raw,
    icon: raw.icon ? textOf(files.get(raw.icon)) : null,
    path: `add-ons/${raw.id}`,
    archive: release.archive,
    size: release.size,
    sha256: release.sha256,
    ...(featured ? { featured: true } : {}),
  };
}
