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

import { guarded } from './addon-guard.mjs';
import { envOf, strictFaults, validateManifest } from './addon-manifest.mjs';

const KB = 1024;
const MOST_WORDS = 100 * KB;
/** What the app sends a connector as the protocol's version today. */
export const PROTOCOL = '2025-11-25';
/** How long the app gives a connector to answer initialize; the list gives the same. */
export const ANSWER_MS = 5000;
const END_MS = 3000;
/** The longest line the app reads from a connector. */
const LINE_MOST = 16 * KB * KB;
/** What is said of a longer one, after the connector's name. */
export const LONG = `wrote a line longer than ${LINE_MOST / KB / KB} MB, or never ended one.`;

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * What the template says of itself, so that a copy nobody finished is not
 * listed: under a name nobody chose, or with a page about another add-on.
 * tools/test.mjs holds these to the template as it is.
 */
const TEMPLATE = { author: 'Your name', id: 'sample', name: 'Sample', description: 'A small add-on to copy:', readme: ["This becomes your add-on's own page", 'A small add-on to copy and make your own.'] };

/**
 * What a LICENSE file says when it holds the license its manifest names.
 * Loose on purpose: a short notice that names the license passes, and
 * another license's text does not.
 */
const LICENSE_SAYS = [
  [/^AGPL-3\.0/, /affero general public license[^]*version 3/i],
  [/^LGPL-3\.0/, /lesser general public license[^]*version 3/i],
  [/^LGPL-2\.1/, /lesser general public license[^]*version 2\.1/i],
  [/^GPL-3\.0/, /gnu general public license[^]*version 3/i],
  [/^GPL-2\.0/, /gnu general public license[^]*version 2/i],
  [/^Apache-2\.0$/, /apache license[^]*version 2\.0/i],
  [/^MIT$/, /permission is hereby granted, free of charge[^]*notice shall be included/i],
  [/^MIT-0$/, /^(?![^]*notice shall be included)[^]*permission is hereby granted, free of charge/i],
  [/^(ISC|0BSD)$/, /permission to use, copy, modify,? and(\/or)? distribute this software/i],
  [/^BSD-[23]-Clause$/, /redistribution and use in source and binary forms/i],
  [/^MPL-2\.0$/, /mozilla public license[^]*2\.0/i],
  [/^Unlicense$/, /free and unencumbered software/i],
  [/^CC0-1\.0$/, /cc0 1\.0|creative commons zero/i],
  [/^Zlib$/, /provided ['‘]as-is['’], without any express or implied warranty/i],
  [/^BSL-1\.0$/, /boost software license/i],
  [/^Artistic-2\.0$/, /artistic license 2\.0/i],
];

/**
 * Characters nobody can see, or that turn the text around them the other way:
 * with one, a name can read as another add-on's. The joiner is left alone
 * after an emoji, where it is part of one, and both joiners after a letter of
 * a script that is spelled with them, such as Persian or Hindi.
 */
const JOINED = ['Arabic', 'Syriac', 'Mongolian', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Khmer', 'Myanmar'].map((s) => `\\p{Script=${s}}`).join('');
const HIDDEN = new RegExp(`[\\u00ad\\u061c\\u180e\\u200b\\u200e\\u200f\\u202a-\\u202e\\u2060-\\u206f\\ufeff\\u{e0000}-\\u{e007f}]|(?<![${JOINED}])\\u200c|(?<![${JOINED}\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\ufe0f])\\u200d`, 'u');
const hiddenIn = (text) => { const c = HIDDEN.exec(text)?.[0]; return c ? `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}` : null; };

/**
 * The same for a file people or agents read, with the line it is on: a view
 * or a connector can show one name and hold another, and a reviewer reads
 * past it. The manifest's texts are looked at one by one (hiddenFaults).
 */
function hiddenLine(name, text) {
  const at = HIDDEN.exec(text);
  if (!at) return [];
  const code = `U+${at[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  return [`${name} has a character in it that can't be seen (${code}), on line ${text.slice(0, at.index).split('\n').length}. Take it out. In code, write it as an escape.`];
}

/** The same for every text in a manifest, by its path. */
function hiddenFaults(value, at = '') {
  if (typeof value === 'string') {
    const c = hiddenIn(value);
    return c ? [`${at} has a character in it that can't be seen (${c}).`] : [];
  }
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => hiddenFaults(v, Array.isArray(value) ? `${at}[${k}]` : at ? `${at}.${k}` : k));
}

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

/**
 * Give each line a program writes to `onLine`. A line ends at "\n" and
 * nowhere else, as MCP has it. Not node:readline, which also ends one at
 * U+2028 and U+2029: JSON writes those as they are, so a tool whose text had
 * one in it (it comes along with pasted text) read as "not JSON".
 *
 * A line longer than the app reads is where it stops, and `onLong` says so.
 */
export function linesOf(stream, onLine, onLong) {
  let rest = '';
  let over = false;
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    let from = 0;
    for (let at = chunk.indexOf('\n'); at !== -1 && !over; at = chunk.indexOf('\n', from)) {
      onLine(rest + chunk.slice(from, at));
      rest = '';
      from = at + 1;
    }
    if (over) return;
    rest += chunk.slice(from);
    if (rest.length <= LINE_MOST) return;
    over = true;
    rest = '';
    stream.pause();
    onLong();
  });
  stream.on('end', () => { if (rest) onLine(rest); });
}

/** A parsed addon.json out of a file's bytes, or the sentence that says why not. */
export function manifestOf(data) {
  // Decoding drops it without a word, and the app's own reader does not.
  if (data && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return { fault: 'addon.json starts with a byte order mark, which Orchestratinator can\'t read. Save it as UTF-8 without one.' };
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
 * Why a browser would refuse an icon as XML, as part of a sentence, or null.
 * Node has no reader for XML, and an icon needs little of it: tags that
 * close in order, attributes in quotes and once each, and one element around
 * the rest.
 */
function xmlFault(text) {
  const body = text.replace(/^\s*<\?xml[^>]*\?>/, '').replace(/<!--[^]*?-->/g, '');
  const tag = /<(\/?)([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[A-Za-z_:][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  const open = [];
  const prefixes = new Set(['xml', 'xmlns', ...[...body.matchAll(/\sxmlns:([\w.-]+)\s*=/g)].map((m) => m[1])]);
  let seen = false;
  for (let at = 0; at < body.length;) {
    if (body[at] !== '<') {
      const next = body.indexOf('<', at);
      const words = body.slice(at, next === -1 ? body.length : next);
      if (!open.length && words.trim()) return 'there is text outside its <svg>';
      if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(words)) return 'it has an "&" that is not written as "&amp;"';
      at += words.length;
      continue;
    }
    tag.lastIndex = at;
    const m = tag.exec(body);
    if (!m) return `what starts with ${JSON.stringify(body.slice(at, at + 30))} is not a tag`;
    const [whole, closes, name, attributes, empty] = m;
    const names = [...attributes.matchAll(/([A-Za-z_:][\w.:-]*)\s*=\s*(?:"[^"]*"|'[^']*')/g)].map((a) => a[1]);
    if (new Set(names).size !== names.length) return `<${name}> has an attribute twice`;
    for (const n of [name, ...names]) if (n.includes(':') && !prefixes.has(n.split(':')[0])) return `"${n}" has a prefix the file does not declare`;
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(attributes)) return 'it has an "&" that is not written as "&amp;"';
    if (closes) {
      if (open.pop() !== name) return `</${name}> closes a tag that is not open`;
    } else {
      if (!open.length && seen) return 'it has more than one element at the top';
      seen = true;
      if (!empty) open.push(name);
    }
    at += whole.length;
  }
  return open.length ? `<${open.at(-1)}> is not closed` : null;
}

/**
 * An icon is drawn as an image, so nothing in it runs wherever it is shown.
 * These are refused all the same: the list's own pages and other people's
 * tools may show it another way, and none of them is needed to draw a mark.
 */
function iconFaults(text) {
  const faults = [];
  const broken = xmlFault(text);
  if (broken) faults.push(`icon.svg is not whole: ${broken}. A browser draws nothing of it.`);
  if (!/<svg[^>]*\sxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(text)) faults.push('icon.svg does not have xmlns="http://www.w3.org/2000/svg", so a browser draws nothing of it.');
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
 * folder that holds nothing but the add-on, is what proves the rest. So a
 * line that is a comment is passed over, and nothing cleverer is tried.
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
  const comment = (at) => /^\s*(\/\/|\/?\*)/.test(text.slice(text.lastIndexOf('\n', at) + 1, at + 1));
  // (an import's own match can start at the line break before it)
  for (const re of patterns) for (const m of text.matchAll(re)) if (!own.has(m[1]) && !comment(m.index + m[0].search(/\S/))) found.add(m[1]);
  return [...found].map((m) => `${name} loads ${JSON.stringify(m.slice(0, 80))}, which is not one of Node's built-in modules.`);
}

/**
 * A view is shown with nothing but itself: no script, style, image, font or
 * frame by address. The app's frame refuses each of these without a word, so
 * the list says them, and an author reads it here instead of in a window
 * that drew half a page. An <a href> is not one of them: it is how a view
 * names the link it asks the app to open.
 *
 * Then the ways out that the frame does not close (contract board.addons,
 * "the view"): with one of them a view can send out what it reads. They are
 * looked for as words, wherever they stand, since a script can make each of
 * them. A word put together while the view runs is not found: a person's
 * reading does that.
 */
function viewFaults(name, text) {
  const faults = [];
  const refused = [
    [/<script\b[^>]*\bsrc\s*=/i, 'a script loaded by address'], [/<link\b[^>]*\bhref\s*=/i, 'a <link> to another file'],
    [/<(iframe|frame|object|embed|base)[\s>/]/i, 'a frame, an object or a base address'],
    [/<meta\b[^>]*\bhttp-equiv\s*=/i, 'a <meta http-equiv>'], [/@import\b/i, 'an @import'],
    // (with no "https:", a host has to follow: `const data = // a note` is a comment)
    [/\b(src|action|poster|srcset|data)\s*=\s*["']?\s*(https?:\/\/|\/\/[a-z0-9-]+\.[a-z])/i, 'something it loads or sends to by address'],
    [/url\(\s*["']?\s*(https?:)?\/\//i, 'something it loads or sends to by address'],
  ];
  for (const [re, what] of refused) if (re.test(text)) faults.push(`${name} has ${what}. A view is one file with no network of its own.`);
  const ways = [
    [/RTCPeerConnection/i, 'RTCPeerConnection (WebRTC)'], [/\bprerender\b/i, '"prerender"'], [/\bpreconnect\b/i, '"preconnect"'],
    [/\bdns-prefetch\b/i, '"dns-prefetch"'], [/\bspeculationrules\b/i, '"speculationrules"'],
  ];
  for (const [re, what] of ways) if (re.test(text)) faults.push(`${name} has ${what} in it, a way to send something out of the window. Take the word out, in a comment too.`);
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
 *
 * Node 26 keeps the network behind its permissions too, and Node 24 refuses
 * the flag that opens it, so the flag is given only to a Node that knows it.
 * The warning Node prints for it is turned off, or an author would read it as
 * their connector's own words.
 */
const NET_FLAGS = process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net', '--disable-warning=ExperimentalWarning'] : [];

export function startOf(manifest, dir, values, ahead = null) {
  const file = join(dir, manifest.server.entry_point);
  // On Windows a program is given the person's value of these when they are left out, so they are given empty, as the app gives them.
  const own = process.platform === 'win32' ? { ...Object.fromEntries(['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'PATH', 'SYSTEMDRIVE', 'TEMP', 'USERDOMAIN', 'USERNAME', 'WINDIR'].map((k) => [k, ''])), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } : {};
  return {
    args: ['--permission', ...NET_FLAGS, `--allow-fs-read=${dir}`, '--disallow-code-generation-from-strings', ...(ahead ? [...ahead, file] : guarded(file))],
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
      child?.stdout?.destroy();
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
    linesOf(child.stdout, (line) => {
      if (done) return;
      let m = null;
      try { m = JSON.parse(line); } catch { finish(`${entry} wrote a line to stdout that is not JSON; stdout carries only its answers.`); return; }
      const w = waits.get(m?.id);
      if (!w) return;
      waits.delete(m.id);
      clearTimeout(w.timer);
      w.resolve(m);
    }, () => finish(`${entry} ${LONG}`));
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
      const me = init.result.serverInfo;
      if (me?.name !== manifest.id || me?.version !== manifest.version) faults.push(`${entry} answers initialize as ${JSON.stringify(`${me?.name ?? ''} ${me?.version ?? ''}`.slice(0, 80))}, and addon.json says "${manifest.id} ${manifest.version}".`);
      // In pages, as the app asks for them.
      const tools = [];
      let cursor;
      for (let page = 0; page < 20; page++) {
        const list = await request('tools/list', cursor ? { cursor } : undefined);
        if (!Array.isArray(list.result?.tools)) { finish(`${entry} answered tools/list with no list of tools.${quote()}`); return; }
        tools.push(...list.result.tools);
        cursor = list.result.nextCursor;
        if (!cursor) break;
      }
      if (!(await request('ping')).result) faults.push(`${entry} answered ping with an error.`);
      if (!(await request('orchestratinator/unknown')).error) faults.push(`${entry} answered a request it doesn't know, and not with an error.`);
      const names = tools.map((t) => t?.name);
      const declared = manifest.server.tools;
      for (const n of declared) if (!names.includes(n)) faults.push(`server.tools names "${n}", and ${entry} does not list it.`);
      for (const n of names) if (!declared.includes(n)) faults.push(`${entry} lists a tool, ${JSON.stringify(String(n).slice(0, 80))}, that server.tools does not name.`);
      for (const t of tools) {
        if (typeof t?.description !== 'string' || !t.description.trim()) faults.push(`The tool "${t?.name}" has no description.`);
        if (t?.inputSchema?.type !== 'object') faults.push(`The tool "${t?.name}" has no inputSchema of type "object".`);
        const c = hiddenIn(JSON.stringify(t ?? null));
        if (c) faults.push(`What tools/list says of "${t?.name}" has a character in it that can't be seen (${c}).`);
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
  if (raw?.author?.name === TEMPLATE.author) strict.push(`author.name is still the template's "${TEMPLATE.author}".`);
  for (const k of ['id', 'name']) if (raw?.[k] === TEMPLATE[k]) strict.push(`${k} is still the template's "${TEMPLATE[k]}".`);
  if (typeof raw?.description === 'string' && raw.description.startsWith(TEMPLATE.description)) strict.push('description is still the template\'s.');
  const says = (name) => (files.has(name) ? textOf(files.get(name)) ?? '' : '').replace(/\s+/g, ' ');
  if (TEMPLATE.readme.some((t) => says('README.md').includes(t))) strict.push('README.md is still the template\'s, or has its first comment in it.');
  const license = typeof raw?.license === 'string' ? raw.license.trim() : '';
  const wants = LICENSE_SAYS.find(([id]) => id.test(license))?.[1];
  if (wants && says('LICENSE').trim() && !wants.test(says('LICENSE'))) strict.push(`license is ${license}, and LICENSE does not hold that license's text.`);
  if (says('LICENSE').includes(TEMPLATE.author)) strict.push(`LICENSE still has the template's "${TEMPLATE.author}" in it.`);
  strict.push(...hiddenFaults(raw));
  if (raw && typeof raw === 'object' && !raw.compatibility) strict.push('compatibility.orchestratinator is missing: the list says which version of Orchestratinator an add-on needs, as ">=0.20.0".');
  const first = validateManifest(raw);
  // The app says a hidden character without saying which: this list's own sentence for it is enough.
  const told = / has a hidden character in it\.$/.test(first.fault ?? '') && strict.some((f) => f.includes("has a character in it that can't be seen"));
  if (!first.ok) return [...(told ? [] : [first.fault]), ...strict, ...words];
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
    if (text && name !== 'addon.json') faults.push(...hiddenLine(name, text));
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
