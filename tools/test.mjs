#!/usr/bin/env node
/**
 * The tools' own check: each rule this list holds an add-on to, broken once
 * in a copy of template/, and the sentence that must come back.
 *
 *   node tools/test.mjs
 *
 * Everything happens in a temporary folder that is removed at the end; the
 * repository itself is only read.
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { faultsOf, readFolder } from './addon.mjs';
import { writeAddon } from './repo.mjs';
import { envOf, needsOf, saysOf, validateManifest } from './addon-manifest.mjs';
import { packTgz, unpackTgz } from './tar.mjs';

const tools = dirname(fileURLToPath(import.meta.url));
const template = resolve(tools, '..', 'template');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'addon-tools-test-')));
let failed = 0;
let rows = 0;
let notRun = 0;

function row(name, ok, seen) {
  rows += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     saw: ${String(seen).trim().slice(0, 600)}`}`);
}

const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));
const manifest = (dir, change) => edit(join(dir, 'addon.json'), (text) => { const m = JSON.parse(text); change(m); return `${JSON.stringify(m, null, 2)}\n`; });

// Windows' own. First on PATH in Git Bash is another, which reads "C:" as a computer's name.
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';

/**
 * The names in a connector's environment that its manifest is answerable for,
 * as code for a connector to run. macOS adds a name of its own (__CF_...) to
 * every program. Windows adds eleven, which the app empties but for two
 * (REFERENCE.md, "Limits on a connector"): one that is not empty still shows.
 */
const GIVEN = `Object.keys(process.env).filter((k) => !k.startsWith('__CF') && !(process.platform === 'win32' && (/^(SYSTEMROOT|USERPROFILE)$/i.test(k)
  || (process.env[k] === '' && /^(HOMEDRIVE|HOMEPATH|LOGONSERVER|PATH|SYSTEMDRIVE|TEMP|USERDOMAIN|USERNAME|WINDIR)$/i.test(k))))).sort().join(',')`;

/** Whether this computer lets a program make a link. Windows allows an administrator, or one in Developer Mode. */
const LINKS = (() => {
  try { symlinkSync('nothing', join(scratch, 'a-link')); rmSync(join(scratch, 'a-link')); return true; } catch (e) {
    if (e.code === 'EPERM') return false;
    throw e;
  }
})();

/** Say that a row was not run for want of a link, or false when it can be. */
function noLinks(name) {
  if (LINKS) return false;
  notRun += 1;
  console.log(`NOT RUN: ${name}. Windows lets only an administrator make a link, or anybody in Developer Mode.`);
  return true;
}

let n = 0;
/** A new place to work: a copy of the template to change, and an empty list. */
function fresh() {
  const at = join(scratch, String(++n));
  mkdirSync(join(at, 'root'), { recursive: true });
  cpSync(template, join(at, 'in'), { recursive: true });
  // What the template says of itself is refused by the list: every row but its own starts from a finished copy.
  manifest(join(at, 'in'), (m) => { m.id = 'notes'; m.name = 'Notes'; m.description = 'Adds four tools and a window.'; m.author = { name: 'Test Author' }; });
  writeFileSync(join(at, 'in', 'README.md'), '# Notes\n\nWhat it does.\n');
  edit(join(at, 'in', 'LICENSE'), (t) => t.replace('Your name', 'Test Author'));
  return { in: join(at, 'in'), root: join(at, 'root'), addon: join(at, 'root', 'add-ons', 'notes') };
}

function run(tool, ...args) {
  const r = spawnSync(process.execPath, [join(tools, tool), ...args], { encoding: 'utf8', windowsHide: true });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** The same, without stopping this process while the tool runs: for a row that must answer the tool itself. */
function runLive(tool, ...args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(tools, tool), ...args], { windowsHide: true });
    const got = { out: '', err: '' };
    child.stdout.on('data', (d) => { got.out += d; });
    child.stderr.on('data', (d) => { got.err += d; });
    child.on('close', (code) => done({ code, ...got }));
  });
}

/** validate must refuse, with these words. */
function refused(name, change, words) {
  const w = fresh();
  change(w.in);
  const r = run('validate.mjs', w.in);
  row(name, r.code === 1 && r.err.includes(words), `${r.code} ${r.err}${r.out}`);
}

/** check must refuse a packed list that was then changed, with these words. */
function caught(name, change, words) {
  const w = fresh();
  const packed = run('pack.mjs', w.in, '--root', w.root);
  change(w);
  const r = run('check.mjs', '--root', w.root);
  row(name, packed.code === 0 && r.code === 1 && r.err.includes(words), `${packed.code} ${packed.err} / ${r.code} ${r.err}${r.out}`);
}

try {
  // The template as it is.
  {
    const w = fresh();
    const v = run('validate.mjs', w.in);
    row('a finished copy of the template passes validate, and is told no tool was called', v.code === 0 && v.out.includes('4 tools, a view') && v.out.includes('No tool was called.'), `${v.code} ${v.err}${v.out}`);
    const untouched = run('validate.mjs', template);
    row('the template as it is copied is refused for what it says of itself, and for nothing else', untouched.code === 1 && untouched.err.trim().split('\n').join('|') === ['author.name is still the template\'s "Your name".', 'id is still the template\'s "sample".', 'name is still the template\'s "Sample".', 'description is still the template\'s.', 'README.md is still the template\'s, or has its first comment in it.', 'LICENSE still has the template\'s "Your name" in it.'].join('|'), `${untouched.code} ${untouched.err}${untouched.out}`);
    const p = run('pack.mjs', w.in, '--root', w.root);
    row('pack writes the folder, the archive, release.json and the index', p.code === 0
      && ['addon.json', 'connector.js', 'view.html', 'icon.svg', 'LICENSE', 'README.md', 'release.json', 'notes-1.0.0.tgz'].every((f) => existsSync(join(w.addon, f)))
      && readdirSync(w.addon).length === 8 && existsSync(join(w.root, 'index.json')), `${p.code} ${p.err}${p.out}`);
    const c = run('check.mjs', '--root', w.root);
    row('check passes what pack wrote', c.code === 0 && c.out.includes('1 add-on.'), `${c.code} ${c.err}${c.out}`);
    const index = JSON.parse(readFileSync(join(w.root, 'index.json'), 'utf8'));
    const m = JSON.parse(readFileSync(join(w.in, 'addon.json'), 'utf8'));
    const e = index.addons[0];
    const release = JSON.parse(readFileSync(join(w.addon, 'release.json'), 'utf8'));
    row('the index line holds the add-on\'s own addon.json whole, its icon, and what fetches its archive', index.index === 1 && index.addons.length === 1
      && Object.keys(e).join() === 'manifest,icon,path,archive,size,sha256' && JSON.stringify(e.manifest) === JSON.stringify(m)
      && e.icon === readFileSync(join(w.in, 'icon.svg'), 'utf8') && e.path === 'add-ons/notes'
      && e.archive === release.archive && e.size === release.size && e.sha256 === release.sha256, JSON.stringify(e));
    const again = run('pack.mjs', w.in, '--root', w.root);
    row('packing the same files again changes nothing', again.code === 0 && again.out.includes('already holds 1.0.0'), `${again.code} ${again.err}${again.out}`);
    const { folder, files } = unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz')));
    row('the archive holds the six files in a folder named the id, and nothing else', folder === 'notes' && files.map((f) => f.name).join() === 'LICENSE,README.md,addon.json,connector.js,icon.svg,view.html'
      && files.every((f) => f.data.equals(readFileSync(join(w.in, f.name)))), `${folder}: ${files.map((f) => f.name).join()}`);
    // What a person does with it: the system's own tar, into an empty folder.
    const out = join(scratch, 'unpacked');
    mkdirSync(out);
    let made = '';
    try { execFileSync(TAR, ['-xzf', join(w.addon, 'notes-1.0.0.tgz'), '-C', out], { windowsHide: true }); made = readdirSync(out).join(); } catch (e2) { made = `tar: ${e2.message}`; }
    row('the system\'s own tar unpacks it to one folder that validates', made === 'notes' && readdirSync(join(out, 'notes')).length === 6 && run('validate.mjs', join(out, 'notes')).code === 0, made);

    // A version only goes up, and a listed version is never other bytes.
    edit(join(w.in, 'README.md'), (t) => `${t}\nMore.\n`);
    const same = run('pack.mjs', w.in, '--root', w.root);
    row('the same version with other files is refused', same.code === 1 && same.err.includes('is already in add-ons/ with other files.') && same.err.includes('--again'), `${same.code} ${same.err}${same.out}`);
    const over = run('pack.mjs', w.in, '--root', w.root, '--again');
    row('and --again packs over an author\'s own earlier pack', over.code === 0 && unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files.find((f) => f.name === 'README.md').data.toString().endsWith('More.\n')
      && run('check.mjs', '--root', w.root).code === 0, `${over.code} ${over.err}${over.out}`);
    manifest(w.in, (x) => { x.version = '0.9.0'; });
    const older = run('pack.mjs', w.in, '--root', w.root);
    row('an older version is refused', older.code === 1 && older.err.includes('is older'), `${older.code} ${older.err}${older.out}`);
    manifest(w.in, (x) => { x.version = '1.1.0'; });
    const newer = run('pack.mjs', w.in, '--root', w.root);
    row('a later version replaces the folder, old archive and all', newer.code === 0 && existsSync(join(w.addon, 'notes-1.1.0.tgz')) && !existsSync(join(w.addon, 'notes-1.0.0.tgz'))
      && JSON.parse(readFileSync(join(w.root, 'index.json'), 'utf8')).addons[0].manifest.version === '1.1.0' && run('check.mjs', '--root', w.root).code === 0, `${newer.code} ${newer.err}${newer.out}`);
  }

  // Everything wrong is said at once, and a file that is not packed is named.
  {
    const w = fresh();
    manifest(w.in, (m) => { m.name = 'A name that is a good deal longer than forty characters'; m.homepage = 'https://example.com'; });
    rmSync(join(w.in, 'README.md'));
    const r = run('validate.mjs', w.in);
    row('three faults are three sentences', r.code === 1 && r.err.trim().split('\n').length === 3 && r.err.includes('name is longer than 40 characters.')
      && r.err.includes('homepage is not a field of manifest_version 1.') && r.err.includes('README.md is not in the folder.'), `${r.code} ${r.err}${r.out}`);
    const p = fresh();
    writeFileSync(join(p.in, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const v = run('validate.mjs', p.in);
    row('a picture in the folder is named as not packed, and is no fault', v.code === 0 && v.out.includes('shot.png is in the folder and is not packed'), `${v.code} ${v.err}${v.out}`);
    const packed = run('pack.mjs', p.in, '--root', p.root);
    row('and pack leaves it out', packed.code === 0 && packed.out.includes('shot.png is in the folder and is not packed.') && !existsSync(join(p.addon, 'shot.png')) && run('check.mjs', '--root', p.root).code === 0, `${packed.code} ${packed.err}${packed.out}`);
    const none = run('validate.mjs', join(w.in, 'nowhere'));
    row('a folder that is not there is said so', none.code === 1 && none.err.includes('is not a folder.'), `${none.code} ${none.err}${none.out}`);
  }

  // What validate refuses.
  refused('no LICENSE', (d) => rmSync(join(d, 'LICENSE')), 'LICENSE is not in the folder.');
  refused('no README.md', (d) => rmSync(join(d, 'README.md')), 'README.md is not in the folder.');
  refused('an empty README.md', (d) => writeFileSync(join(d, 'README.md'), ' \n'), 'README.md is empty.');
  refused('no compatibility', (d) => manifest(d, (m) => { delete m.compatibility; }), 'compatibility.orchestratinator is missing');
  refused('a licence the list does not take', (d) => manifest(d, (m) => { m.license = 'Proprietary'; }), 'is not one of the SPDX ids the list takes');
  refused('a field the manifest does not know', (d) => manifest(d, (m) => { m.homepage = 'https://example.com'; }), 'homepage is not a field of manifest_version 1.');
  refused('a manifest fault is said as the app says it', (d) => manifest(d, (m) => { m.id = 'Notes'; }), 'id is not lower case letters');
  refused('a connector that is not in the folder', (d) => rmSync(join(d, 'connector.js')), 'The connector, connector.js, is not in the folder.');
  refused('a file that is not text', (d) => writeFileSync(join(d, 'icon.svg'), Buffer.from([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe, 0x00])), 'icon.svg is not text.');
  refused('an icon with a script', (d) => edit(join(d, 'icon.svg'), (t) => t.replace('</svg>', '<script>1</script></svg>')), 'icon.svg has a script in it.');
  refused('an icon that loads by address', (d) => edit(join(d, 'icon.svg'), (t) => t.replace('</svg>', '<use href="https://example.com/x.svg#a"/></svg>')), 'icon.svg has an address in it.');
  refused('an icon with another view box', (d) => edit(join(d, 'icon.svg'), (t) => t.replace('0 0 24 24', '0 0 48 48')), 'icon.svg does not have viewBox="0 0 24 24".');
  refused('a view with a script by address', (d) => edit(join(d, 'view.html'), (t) => t.replace('<script>', '<script src="https://example.com/a.js"></script><script>')), 'view.html has a script loaded by address.');
  refused('a view with an image by address', (d) => edit(join(d, 'view.html'), (t) => t.replace('<script>', '<img src="https://example.com/a.png"><script>')), 'view.html has something it loads or sends to by address.');
  refused('a view with a frame', (d) => edit(join(d, 'view.html'), (t) => t.replace('<script>', '<iframe srcdoc="x"></iframe><script>')), 'view.html has a frame, an object or a base address.');
  refused('a connector that loads a package', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nconst pad = require('left-pad');")), 'connector.js loads "left-pad", which is not one of Node\'s built-in modules.');
  refused('a connector that loads a second file', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nconst more = require('./more.js');")), 'connector.js loads "./more.js"');
  refused('a tool the manifest does not name', (d) => manifest(d, (m) => { m.server.tools = ['echo', 'check']; }), 'connector.js lists a tool, "whoami", that server.tools does not name.');
  refused('a tool the connector does not list', (d) => manifest(d, (m) => { m.server.tools.push('extra'); }), 'server.tools names "extra", and connector.js does not list it.');
  refused('an everyday tool that asks with an argument it does not have', (d) => manifest(d, (m) => { m.server.everyday = [{ tool: 'echo', unless: ['txt'] }]; }), 'server.everyday has "echo" ask with "txt", and that tool has no such argument.');
  {
    const w = fresh();
    manifest(w.in, (m) => { m.server.everyday = ['whoami', { tool: 'echo', unless: ['text'] }]; });
    const r = run('validate.mjs', w.in);
    row('validate says which tools run without asking', r.code === 0 && r.out.includes('Runs without asking: whoami, echo (asks with text).\n'), `${r.code} ${r.err}${r.out}`);
  }
  refused('a tool with no description', (d) => edit(join(d, 'connector.js'), (t) => t.replace("description: 'Return the given text after the greeting.',", "description: '',")), 'The tool "echo" has no description.');
  // The next four start the connector for real, under the app's flags.
  // (a file that is there on every computer, or the row passes with no flags at all)
  writeFileSync(join(scratch, 'outside.txt'), 'x');
  refused('a connector that reads a file outside its folder', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", `'use strict';\nrequire('node:fs').readFileSync(${JSON.stringify(join(scratch, 'outside.txt'))});`)), 'connector.js ended with code 1 before it had answered. It said:');
  refused('a connector that starts another program', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nrequire('node:child_process').execFileSync('/bin/echo', ['x']);")), 'connector.js ended with code 1 before it had answered. It said:');
  refused('a connector that writes words to stdout', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nconsole.log('starting');")), 'connector.js wrote a line to stdout that is not JSON');
  refused('a connector that stays after stdin closes', (d) => edit(join(d, 'connector.js'), (t) => t.replace("process.stdin.on('end', () => process.exit(0));", 'setInterval(() => {}, 1000);')), 'connector.js did not end within 3 seconds of stdin closing.');
  refused('a connector that does not answer', (d) => edit(join(d, 'connector.js'), (t) => t.replace("if (m.method === 'initialize') {", "if (m.method === 'initialize') { return;")), 'connector.js did not answer initialize within 5 seconds.');
  {
    // What a connector is started with: only what its manifest names.
    const w = fresh();
    edit(join(w.in, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nprocess.stderr.write('ENV ' + GIVEN + '\\n'); process.exit(3);".replace('GIVEN', () => GIVEN)));
    const r = spawnSync(process.execPath, [join(tools, 'validate.mjs'), w.in], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ADDON_TEST_SECRET: 'not-for-a-connector' } });
    const names = /ENV ([A-Za-z0-9_,]*)/.exec(r.stderr)?.[1];
    row('a connector is given only the environment its manifest names', r.status === 1 && names === 'SAMPLE_GREETING,SAMPLE_KEY', `${r.status} ${r.stderr}`);
  }

  await manifestRows();
  await signInRows();
  await fileRows();
  sameRows();
  await windowRow();

  // The sizes: a connector and a view of 4 MB each, packed with the rest and read back.
  {
    const most = 4 * 1024 * 1024;
    const w = fresh();
    const upTo = (name, open, close) => edit(join(w.in, name), (t) => `${t}${open}${' '.repeat(most - Buffer.byteLength(t) - open.length - close.length)}${close}`);
    upTo('connector.js', '/*', '*/');
    upTo('view.html', '<!--', '-->');
    const p = run('pack.mjs', w.in, '--root', w.root);
    const c = run('check.mjs', '--root', w.root);
    row('a connector and a view of 4 MB each are packed, and the list passes with them', p.code === 0 && c.code === 0, `${p.code} ${p.err} / ${c.code} ${c.err}${c.out}`);
    refused('a view a byte over 4 MB', (d) => edit(join(d, 'view.html'), (t) => `${t}${' '.repeat(most + 1 - Buffer.byteLength(t))}`), 'The view, view.html, is larger than 4 MB.');
  }

  // Featured: the owner's word, in a file of its own.
  {
    const w = fresh();
    const say = (value) => writeFileSync(join(w.root, 'featured.json'), typeof value === 'string' ? value : JSON.stringify(value));
    const lines = () => JSON.parse(readFileSync(join(w.root, 'index.json'), 'utf8')).addons.map((e) => [e.manifest.id, e.featured ?? 'absent', Object.keys(e).at(-1)].join(' ')).join();
    const build = () => run('build-index.mjs', '--root', w.root);
    const check = () => run('check.mjs', '--root', w.root);
    run('pack.mjs', w.in, '--root', w.root);
    manifest(w.in, (m) => { m.id = 'second'; m.name = 'Second'; });
    say({ featured: ['notes'] });
    const p = run('pack.mjs', w.in, '--root', w.root);
    row('an id in featured.json has featured: true on its line, and another has no such field', p.code === 0 && lines() === 'notes true featured,second absent sha256' && check().code === 0, `${p.code} ${p.err} ${lines()}`);
    say({ featured: [] });
    const behind = check();
    row('an index that is not what featured.json says is caught', behind.code === 1 && behind.err.includes('index.json is not what the archives and featured.json say.'), `${behind.code} ${behind.err}${behind.out}`);
    build();
    edit(join(w.root, 'index.json'), (t) => { const i = JSON.parse(t); i.addons[1].featured = true; return `${JSON.stringify(i, null, 2)}\n`; });
    const own = check();
    row('and so is one that a contributor wrote featured into', own.code === 1 && own.err.includes('index.json is not what the archives and featured.json say.'), `${own.code} ${own.err}${own.out}`);
    build();
    manifest(w.in, (m) => { m.featured = true; m.version = '1.0.1'; });
    const self = run('pack.mjs', w.in, '--root', w.root);
    row('an add-on that says it of itself is refused', self.code === 1 && self.err.includes('featured is not a field of manifest_version 1.'), `${self.code} ${self.err}${self.out}`);
    for (const [name, value, words, what] of [
      ['an id in featured.json that is not in the list', { featured: ['notes', 'gone'] }, 'featured.json names "gone", which is not in add-ons/.', 'true featured'],
      ['an id in it twice', { featured: ['notes', 'notes'] }, 'featured.json names "notes" twice.', 'true featured'],
      ['a featured.json that is not a list of ids', { featured: [{ id: 'notes' }] }, 'featured.json is not { "featured": [ids] }.', 'absent sha256'],
      ['a featured.json that is not JSON', '{', 'featured.json is not { "featured": [ids] }.', 'absent sha256'],
    ]) {
      say(value);
      const b = build(); const c = check();
      row(`${name} is a fault in check, and the index is built past it`, c.code === 1 && c.err.trim() === words && b.code === 0 && lines() === `notes ${what},second absent sha256`, `${c.code} ${c.err}${c.out} / ${b.code} ${b.err}${b.out} ${lines()}`);
    }
  }

  // What check catches in a list that was changed after it was packed.
  caught('a file in the folder that is not the archive\'s', (w) => edit(join(w.addon, 'connector.js'), (t) => `${t}\n// later\n`), 'connector.js in the folder is not the connector.js in the archive.');
  caught('an archive that is not the one release.json pins', (w) => {
    const files = unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files.map((f) => (f.name === 'connector.js' ? { name: f.name, data: Buffer.concat([f.data, Buffer.from('\n// later\n')]) } : f));
    writeFileSync(join(w.addon, 'notes-1.0.0.tgz'), packTgz(files, 'notes'));
  }, 'notes-1.0.0.tgz does not have the sha256 release.json gives.');
  caught('a file beside the release', (w) => writeFileSync(join(w.addon, 'extra.js'), '1\n'), 'extra.js is in the folder and is not part of the release.');
  caught('a file missing from the folder', (w) => rmSync(join(w.addon, 'view.html')), 'view.html is in the archive and not in the folder.');
  caught('release.json changed by hand', (w) => edit(join(w.addon, 'release.json'), (t) => t.replace('">=0.20.0"', '">=0.19.0"')), 'release.json is not what tools/pack.mjs writes for this archive.');
  caught('no archive', (w) => rmSync(join(w.addon, 'notes-1.0.0.tgz')), 'the archive release.json names, "notes-1.0.0.tgz", is not there.');
  caught('a size in release.json that is not the archive\'s', (w) => edit(join(w.addon, 'release.json'), (t) => t.replace(/"size": \d+/, '"size": 12')), 'bytes and release.json says 12.');
  caught('a file beside the add-ons\' folders', (w) => writeFileSync(join(w.root, 'add-ons', 'run.sh'), 'x\n'), "add-ons/run.sh is not an add-on's folder.");
  caught('a hidden folder beside them', (w) => { mkdirSync(join(w.root, 'add-ons', '.x')); writeFileSync(join(w.root, 'add-ons', '.x', 'a.js'), 'x\n'); }, "add-ons/.x is not an add-on's folder.");
  // Links. Everything here reads through one, and an app is given its text.
  for (const [name, path] of [['index.json', 'index.json'], ['featured.json', 'featured.json'], ...['README.md', 'connector.js', 'addon.json', 'release.json', 'notes-1.0.0.tgz'].map((f) => [`a listed ${f}`, `add-ons/notes/${f}`]), ['the whole add-ons folder', 'add-ons']]) {
    if (noLinks(`${name} as a link to the same bytes is refused`)) continue;
    const w = fresh();
    writeFileSync(join(w.root, 'featured.json'), '{ "featured": [] }\n');
    run('pack.mjs', w.in, '--root', w.root);
    const before = run('check.mjs', '--root', w.root, '--no-start').code;
    const away = join(w.root, '..', 'away');
    cpSync(join(w.root, path), away, { recursive: true });
    rmSync(join(w.root, path), { recursive: true });
    symlinkSync(away, join(w.root, path));
    const r = run('check.mjs', '--root', w.root, '--no-start');
    row(`${name} as a link to the same bytes is refused`, before === 0 && r.code === 1 && r.err.trim() === `${path} is a link. Every file in the list is the file itself.`, `${before} / ${r.code} ${r.err}${r.out}`);
  }
  {
    const w = fresh();
    const read = readFolder(w.in);
    const big = Buffer.from(read.files.get('icon.svg').toString().replace('</svg>', `<!--${'x'.repeat(19 * 1024)}--></svg>`));
    for (let i = 0; i < 54; i++) {
      const m = { ...JSON.parse(read.files.get('addon.json')), id: `n${i}`, name: `N${i}` };
      writeAddon(w.root, new Map([...read.files, ['icon.svg', big], ['addon.json', Buffer.from(JSON.stringify(m))]]));
    }
    run('build-index.mjs', '--root', w.root);
    const r = run('check.mjs', '--root', w.root, '--no-start');
    row('an index.json over 1 MB is refused, since the app takes none', r.code === 1 && r.err.trim() === 'index.json is larger than 1 MB, and the app takes no list larger than that.', `${r.code} ${r.err}${r.out}`);
  }
  caught('an archive with a file its manifest does not name', (w) => {
    const files = unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files.map((f) => (f.name === 'view.html' ? { name: 'more.js', data: Buffer.from('1\n') } : f.name === 'addon.json' ? { name: f.name, data: Buffer.from(f.data.toString().replace(/,\s*"view": \{[^}]*\}/, '')) } : f));
    writeFileSync(join(w.addon, 'notes-1.0.0.tgz'), packTgz(files, 'notes'));
  }, 'more.js is with the add-on and its manifest does not name it.');
  {
    const w = fresh();
    run('pack.mjs', w.in, '--root', w.root);
    manifest(w.in, (m) => { m.id = 'other'; m.name = 'NOTES'; });
    const p = run('pack.mjs', w.in, '--root', w.root);
    row('pack refuses a name another add-on has, before it writes anything', p.code === 1 && p.err.trim() === 'add-ons/notes is already named "Notes", and one board can\'t hold two add-ons with one name.' && !existsSync(join(w.root, 'add-ons', 'other')), `${p.code} ${p.err}${p.out}`);
    // Packed in a list of its own, then brought here, as two pull requests that never met would.
    const apart = join(w.root, '..', 'apart');
    run('pack.mjs', w.in, '--root', apart);
    cpSync(join(apart, 'add-ons', 'other'), join(w.root, 'add-ons', 'other'), { recursive: true });
    run('build-index.mjs', '--root', w.root);
    const c = run('check.mjs', '--root', w.root);
    row('and check refuses two that have one', c.code === 1 && c.err.trim() === 'add-ons/notes and add-ons/other are both named "NOTES".', `${c.code} ${c.err}${c.out}`);
    const b = run('check.mjs', '--root', w.root, '--base');
    row('check says how it is used when --base has no value', b.code === 2 && b.err.startsWith('Usage: node tools/check.mjs'), `${b.code} ${b.err}`);
  }
  {
    // Its connector would fail to start: --no-start does not find out, and says all the rest.
    const w = fresh();
    run('pack.mjs', w.in, '--root', w.root);
    const broken = Buffer.from('process.exit(3);\n');
    const archive = packTgz(unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files.map((f) => (f.name === 'connector.js' ? { name: f.name, data: broken } : f)), 'notes');
    const sum = (data) => createHash('sha256').update(data).digest('hex');
    writeFileSync(join(w.addon, 'notes-1.0.0.tgz'), archive);
    writeFileSync(join(w.addon, 'connector.js'), broken);
    edit(join(w.addon, 'release.json'), (t) => { const r = JSON.parse(t); r.size = archive.length; r.sha256 = sum(archive); r.files['connector.js'] = sum(broken); return `${JSON.stringify(r, null, 2)}\n`; });
    run('build-index.mjs', '--root', w.root);
    const still = run('check.mjs', '--root', w.root, '--no-start');
    const started = run('check.mjs', '--root', w.root);
    row('check --no-start starts no connector, and check does', still.code === 0 && started.code === 1 && started.err.includes('connector.js ended with code 3'), `${still.code} ${still.err} / ${started.code} ${started.err}`);
    writeFileSync(join(w.root, 'add-ons', 'run.sh'), 'x\n');
    const stray = run('check.mjs', '--root', w.root, '--no-start');
    row('and --no-start still judges the files', stray.code === 1 && stray.err.includes("add-ons/run.sh is not an add-on's folder."), `${stray.code} ${stray.err}`);
  }
  caught('the index changed by hand', (w) => edit(join(w.root, 'index.json'), (t) => t.replace('"name": "Notes"', '"name": "Jira"')), 'index.json is not what the archives and featured.json say.');
  caught('an archive that unpacks to a folder under another name', (w) => {
    const archive = packTgz(unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files, 'other');
    writeFileSync(join(w.addon, 'notes-1.0.0.tgz'), archive);
    edit(join(w.addon, 'release.json'), (t) => { const r = JSON.parse(t); r.size = archive.length; r.sha256 = createHash('sha256').update(archive).digest('hex'); return `${JSON.stringify(r, null, 2)}\n`; });
    run('build-index.mjs', '--root', w.root);
  }, 'the archive unpacks to a folder named other, and its addon.json says id "notes".');
  caught('a folder under another id', (w) => cpSync(w.addon, join(w.root, 'add-ons', 'other'), { recursive: true }), 'add-ons/other: the archive\'s addon.json says id "notes", and the folder is other.');

  // What a pull request may be (check --base), in a repository made here.
  {
    const w = fresh();
    const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: w.root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const commit = (words) => { git('add', '-A'); git('commit', '-q', '-m', words); };
    const based = () => run('check.mjs', '--root', w.root, '--base', 'main');
    cpSync(resolve(tools, '..', '.gitattributes'), join(w.root, '.gitattributes'));
    git('init', '-q', '-b', 'main');
    mkdirSync(join(w.root, 'tools'));
    writeFileSync(join(w.root, 'tools', 'a.mjs'), '1\n');
    run('build-index.mjs', '--root', w.root);
    commit('empty list');
    git('checkout', '-q', '-b', 'first');
    run('pack.mjs', w.in, '--root', w.root);
    commit('notes 1.0.0');
    const first = based();
    row('a new add-on is said to be new', first.out.includes('This adds a new add-on, add-ons/notes.\n'), `${first.code} ${first.err}${first.out}`);
    row('a pull request that adds one add-on passes, with nothing said against it', first.code === 0 && first.err === '', `${first.code} ${first.err}${first.out}`);
    writeFileSync(join(w.root, 'tools', 'a.mjs'), '2\n');
    commit('and a tool');
    const judge = based();
    row('one that also changes a tool is refused', judge.code === 1 && judge.err.includes('This changes an add-on and also tools/a.mjs.'), `${judge.code} ${judge.err}${judge.out}`);
    git('checkout', '-q', 'main');
    git('merge', '-q', '--ff-only', 'first~1');
    git('checkout', '-q', '-b', 'second');
    // The same version with other bytes, made by hand around pack's refusal.
    edit(join(w.in, 'README.md'), (t) => `${t}\nMore.\n`);
    rmSync(w.addon, { recursive: true });
    run('pack.mjs', w.in, '--root', w.root);
    commit('notes 1.0.0 again');
    const same = based();
    row('the same version with other bytes is refused', same.code === 1 && same.err.includes('add-ons/notes: 1.0.0 is already listed with other files.'), `${same.code} ${same.err}${same.out}`);
    manifest(w.in, (m) => { m.version = '0.9.0'; });
    rmSync(w.addon, { recursive: true });
    run('pack.mjs', w.in, '--root', w.root);
    commit('notes 0.9.0');
    const older = based();
    row('an older version is refused', older.code === 1 && older.err.includes('add-ons/notes: 1.0.0 is listed, and 0.9.0 is older.'), `${older.code} ${older.err}${older.out}`);
    manifest(w.in, (m) => { m.version = '1.0.1'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('notes 1.0.1');
    const later = based();
    row('a later version passes', later.code === 0, `${later.code} ${later.err}${later.out}`);
    row('and is told who sent the last one, and in which commit', later.out.includes(`This changes add-ons/notes. Its last version, 1.0.0, was sent by "test" in commit ${git('log', '-1', '--format=%h', 'main', '--', 'add-ons/notes/release.json').trim()}. This has to come from the same account.\n`), later.out);
    const kept = readFileSync(join(w.addon, 'release.json'));
    const bad = ['{', 'null'].map((text) => {
      writeFileSync(join(w.addon, 'release.json'), text);
      writeFileSync(join(w.root, 'add-ons', 'run.sh'), 'x\n');
      const r = based();
      rmSync(join(w.root, 'add-ons', 'run.sh'));
      return r;
    });
    writeFileSync(join(w.addon, 'release.json'), kept);
    row('a release.json that cannot be read is said in words, with what else is wrong', bad.every((r) => r.code === 1 && r.err.trim().split('\n').length === 2 && r.err.includes("add-ons/run.sh is not an add-on's folder.") && r.err.includes('add-ons/notes: release.json is missing or is not JSON.')), bad.map((r) => r.err).join(' / '));
    manifest(w.in, (m) => { m.id = 'second'; m.name = 'Second'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('and a second add-on');
    const two = based();
    row('a pull request that leaves featured.json alone is told nothing of it', !two.err.includes('featured.json'), two.err);
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-b', 'third');
    writeFileSync(join(w.root, 'featured.json'), '{ "featured": ["notes"] }\n');
    run('build-index.mjs', '--root', w.root);
    commit('and featured');
    const own = based();
    row('one that changes featured.json and index.json alone passes: it is the owner\'s, and is seen for what it is', own.code === 0, `${own.code} ${own.err}${own.out}`);
    row('and is told that nothing here has judged it', own.out.includes('This changes no add-on, and nothing here has judged what it does change: featured.json. A person has to read it.\n'), own.out);
    const plain = run('check.mjs', '--root', w.root);
    row('and the same change passes the check that runs on the main branch', plain.code === 0, `${plain.code} ${plain.err}${plain.out}`);
    writeFileSync(join(w.root, 'featured.json'), '{ "featured": ["second"] }\n');
    manifest(w.in, (m) => { m.id = 'second'; m.name = 'Second'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('an add-on that features itself');
    const itself = based();
    row('one that brings an add-on and features it is refused', itself.code === 1 && itself.err.trim() === "This changes an add-on and also featured.json. A submission changes one add-on's folder and index.json.", `${itself.code} ${itself.err}${itself.out}`);
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-b', 'fourth');
    rmSync(w.addon, { recursive: true });
    run('build-index.mjs', '--root', w.root);
    commit('without notes');
    const gone = based();
    row('one that only takes an add-on off the list is refused', gone.code === 1 && gone.err.trim() === "This takes add-ons/notes off the list. Only the list's owner does that, on the main branch, so a pull request that does is always refused.", `${gone.code} ${gone.err}${gone.out}`);
    // A moved file is named by its new place alone, unless git is told otherwise.
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-b', 'fifth');
    cpSync(template, join(w.root, 'template'), { recursive: true });
    commit('a template');
    git('branch', '-q', 'with-template');
    const moved = join(w.root, '..', 'moved');
    cpSync(join(w.root, 'template'), moved, { recursive: true });
    rmSync(join(w.root, 'template'), { recursive: true });
    manifest(moved, (m) => { m.id = 'moved'; m.name = 'Moved'; m.description = 'Moved.'; m.author = { name: 'Test Author' }; });
    writeFileSync(join(moved, 'README.md'), '# Moved\n');
    edit(join(moved, 'LICENSE'), (t) => t.replace('Your name', 'Test Author'));
    run('pack.mjs', moved, '--root', w.root);
    commit('the template moved into the list');
    const taken = run('check.mjs', '--root', w.root, '--base', 'with-template');
    const linked = 'a link anywhere else is refused in a pull request that brings it';
    if (!noLinks(linked)) {
      git('checkout', '-q', 'with-template');
      git('checkout', '-q', '-b', 'sixth');
      rmSync(join(w.root, 'template', 'README.md'));
      symlinkSync('../index.json', join(w.root, 'template', 'README.md'));
      commit('a page as a link');
      const page = run('check.mjs', '--root', w.root, '--base', 'with-template');
      row(linked, page.code === 1 && page.err.trim() === 'template/README.md is a link. Every file in the list is the file itself.', `${page.code} ${page.err}${page.out}`);
    }
    row('one that moved the template and did not copy it is refused', taken.code === 1 && taken.err.includes('This changes an add-on and also template/LICENSE, '), `${taken.code} ${taken.err}${taken.out}`);
    row('two add-ons in one pull request are refused', two.code === 1 && two.err.includes('This changes 2 add-ons (notes, second). One a pull request.'), `${two.code} ${two.err}${two.out}`);
  }

  // Archives the reader refuses whole.
  const unpack = (name, archive, words) => {
    let said = 'unpacked';
    try { unpackTgz(archive); } catch (e) { said = e.message; }
    row(name, said.includes(words), said);
  };
  {
    const w = fresh();
    const made = join(scratch, 'made');
    mkdirSync(join(made, 'in', 'sub', 'deep'), { recursive: true });
    mkdirSync(join(made, 'in', 'two'));
    writeFileSync(join(made, 'in', 'sub', 'a.js'), '1\n');
    writeFileSync(join(made, 'in', 'sub', 'deep', 'a.js'), '1\n');
    writeFileSync(join(made, 'in', 'two', 'a.js'), '1\n');
    writeFileSync(join(made, 'in', 'b.js'), '1\n');
    const tar = (out, ...names) => { execFileSync(TAR, ['--format', 'ustar', '-czf', out, '-C', join(made, 'in'), ...names], { windowsHide: true, env: { ...process.env, COPYFILE_DISABLE: '1' } }); return readFileSync(out); };
    unpack('an archive with a folder in it', tar(join(made, 'd.tgz'), 'sub'), 'is not a plain file');
    if (!noLinks('an archive with a link in it')) {
      symlinkSync('/etc/hosts', join(made, 'in', 'link.js'));
      unpack('an archive with a link in it', tar(join(made, 'l.tgz'), 'link.js'), 'is not a plain file');
    }
    unpack('an archive with a file two folders down', tar(join(made, 'p.tgz'), 'sub/deep/a.js'), 'is not a name a file in an add-on can have');
    unpack('an archive with a file at the top', tar(join(made, 't.tgz'), 'b.js'), 'is not inside a folder named for the add-on');
    unpack('an archive with two folders', tar(join(made, 'w.tgz'), 'sub/a.js', 'two/a.js'), 'The archive holds two folders, sub and two.');
    unpack('an archive with nothing in it', gzipSync(Buffer.alloc(1024)), 'The archive is empty.');
    unpack('something that is not gzip', Buffer.from('not an archive'), 'The archive is not a gzip file.');
    const good = packTgz([{ name: 'a.js', data: Buffer.from('1\n') }], 'a');
    unpack('an archive cut short', gzipSync(Buffer.from(gunzip(good).subarray(0, 600))), 'ends in the middle of a file');
    const climbing = Buffer.from(gunzip(good));
    climbing.write('a/../a.js\0', 0, 'latin1');
    resum(climbing);
    unpack('a name that climbs out of the folder', gzipSync(climbing), 'is not a name a file in an add-on can have');
    const device = Buffer.from(gunzip(packTgz([{ name: 'abc.js', data: Buffer.from('1\n') }], 'a')));
    device.write('a/con.js\0', 0, 'latin1');
    resum(device);
    unpack('a file named for a device of Windows', gzipSync(device), 'is not a name a file in an add-on can have');
    const dot = Buffer.from(gunzip(good));
    dot.write('a/a.js.\0', 0, 'latin1');
    resum(dot);
    unpack('a file whose name ends in a dot, which Windows drops', gzipSync(dot), 'is not a name a file in an add-on can have');
    const twice = gunzip(good);
    const bad = Buffer.from(gunzip(good));
    bad.write('b', 0, 'latin1');
    unpack('a header that was changed after it was written', gzipSync(bad), 'The archive has a damaged entry.');
    unpack('something after the last file', gzipSync(Buffer.concat([gunzip(good), Buffer.from('more')])), 'The archive has something after its last file.');
    unpack('one name twice', gzipSync(Buffer.concat([twice.subarray(0, 1024), twice])), 'holds a.js twice');
    unpack('more than 9 MB unpacked', packTgzLoose(10), 'unpacks to more than 9 MB');
    unpack('more than six files', packTgz(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => ({ name: `${x}.js`, data: Buffer.from('1\n') })), 'a'), 'holds more than 6 files');
    void w;
  }
  // tools/call.mjs: one tool called as an agent would call it. Every tool
  // called here answers from memory, or from a stand-in on this computer:
  // nothing leaves it.
  {
    const w = fresh();
    const call = (...args) => run('call.mjs', w.in, ...args);
    const saw = (r) => `${r.code} ${r.err}${r.out}`;
    let r = call('echo', '{"text":"world"}', '--set', 'key=k');
    row('call prints a result as an agent reads it, with what a view would read under it', r.code === 0 && r.out === 'Hello, world\nstructuredContent: {"said":"Hello, world"}\n' && r.err === '', saw(r));
    r = call('echo', '{"text":"world"}', '--set', 'key=k', '--set', 'greeting=Hi');
    row('call gives a setting to the connector, over its default', r.code === 0 && r.out.startsWith('Hi, world\n'), saw(r));
    r = call('check', '--set', 'key=bad');
    row('call shows a check\'s status, and a refused check is not a failed call', r.code === 0 && r.out === 'The key was refused.\nstructuredContent: {"status":"refused","field":"key"}\n', saw(r));
    r = call('echo', '{}', '--set', 'key=k');
    row('call ends with 1 when the tool answers isError, and still prints its words', r.code === 1 && r.out === 'echo needs text.\n' && r.err.includes('The tool answered isError'), saw(r));
    process.env.CALL_TEST_KEY = 'down';
    r = call('check', '--set-env', 'key=CALL_TEST_KEY');
    row('call reads a setting from the environment variable --set-env names', r.code === 0 && r.out.includes('"status":"unreachable"'), saw(r));
    delete process.env.CALL_TEST_KEY;
    r = call('check', '--set-env', 'key=CALL_TEST_KEY');
    row('call says a variable is not set, and does not repeat what was given for its name', r.code === 2 && r.err.trim() === '--set-env key names an environment variable that is not set.', saw(r));
    r = call('check', '--set-env', 'key=');
    row('call refuses a --set-env with no name', r.code === 2 && r.err.startsWith('--set-env takes key=NAME'), saw(r));
    r = call('whoami');
    row('call does not start a connector whose required setting is empty', r.code === 2 && r.err.includes('The setting "key" is required') && r.out === '', saw(r));
    r = call('nope', '--set', 'key=k');
    row('call refuses a tool the manifest does not name, and lists the ones it does', r.code === 2 && r.err.trim() === 'Notes has no tool "nope". Its tools: echo, whoami, page_title, check.', saw(r));
    r = call('echo', '--set', 'key=k', '--set', 'colour=red');
    row('call refuses a setting the manifest does not have', r.code === 2 && r.err.trim() === 'Notes has no setting "colour". Its settings: greeting, key.', saw(r));
    r = call('echo', '{"text"', '--set', 'key=k');
    row('call refuses arguments that are not a JSON object', r.code === 2 && r.err.includes('The arguments must be a JSON object'), saw(r));
    const far = fresh();
    manifest(far.in, (m) => { m.sites = ['example.com']; m.server = { type: 'remote', url: 'https://mcp.example.com/mcp', tools: ['findIssue'] }; delete m.user_config; });
    r = run('call.mjs', far.in, 'findIssue');
    row('call says it cannot sign in, for an add-on whose service hosts its tools', r.code === 2 && r.err.trim() === "Notes's tools are at mcp.example.com, and this tool cannot sign in to it. Add the folder in Orchestratinator to try one.", saw(r));
    r = run('call.mjs', w.in);
    row('call with no tool says how it is used', r.code === 2 && r.err.startsWith('Usage: node tools/call.mjs <folder> <tool>'), saw(r));

    const say = (dir, body) => edit(join(dir, 'connector.js'), (t) => t.replace("if (name === 'whoami') return", `if (name === 'whoami') { ${body} }\n  if (name === 'never') return`));
    const env = fresh();
    say(env.in, `return result(${GIVEN});`);
    r = run('call.mjs', env.in, 'whoami', '--set', 'key=k');
    row('a connector called this way has only the environment its manifest names', r.code === 0 && r.out === 'SAMPLE_GREETING,SAMPLE_KEY\n', saw(r));
    const writes = fresh();
    say(writes.in, "require('node:fs').writeFileSync(require('node:path').join(__dirname, 'made.txt'), 'x'); return result('wrote');");
    r = run('call.mjs', writes.in, 'whoami', '--set', 'key=k');
    row('and runs under the app\'s flags: a tool that writes a file fails', r.code === 1 && r.out === 'The add-on hit a fault of its own.\n', saw(r));
    const slow = fresh();
    say(slow.in, 'return new Promise(() => {});');
    r = run('call.mjs', slow.in, 'whoami', '--set', 'key=k', '--wait', '1');
    row('a tool that does not answer in time ends the call with 1 and says so', r.code === 1 && r.err.trim() === 'connector.js did not answer whoami within 1 seconds.' && r.out === '', saw(r));
    const loud = fresh();
    say(loud.in, "process.stderr.write('notes: something to read\\n'); return result('ok');");
    r = run('call.mjs', loud.in, 'whoami', '--set', 'key=k');
    row('what the connector writes to stderr is shown, apart from the result', r.code === 0 && r.out === 'ok\n' && r.err === 'connector.js wrote to stderr:\nnotes: something to read\n', saw(r));

    const long = fresh();
    say(long.in, "return result('x'.repeat(300000));");
    r = run('call.mjs', long.in, 'whoami', '--set', 'key=k');
    row('a long result comes whole through a pipe', r.code === 0 && r.out.length === 300001, `${r.code} ${r.out.length} ${r.err}`);
    const apart = fresh();
    say(apart.in, "return result('one\\u2028two');");
    r = run('call.mjs', apart.in, 'whoami', '--set', 'key=k');
    row('a line separator inside a result does not end the line it is in', r.code === 0 && r.out === 'one\u2028two\n', saw(r));
    const endless = fresh();
    say(endless.in, "const b = Buffer.alloc(1 << 20, 97); const more = () => { while (process.stdout.write(b)); process.stdout.once('drain', more); }; more(); return new Promise(() => {});");
    r = run('call.mjs', endless.in, 'whoami', '--set', 'key=k');
    row('a tool that never ends its line ends the call with 1 and says so', r.code === 1 && r.err.trim() === 'connector.js wrote a line longer than 16 MB, or never ended one.', saw(r));
    const none = fresh();
    say(none.in, 'return { content: [] };');
    r = run('call.mjs', none.in, 'whoami', '--set', 'key=k');
    row('a result with no content is a fault', r.code === 1 && r.err.includes('The tool answered with no content.'), saw(r));
    r = call('echo', '{"text":"x"}', '--set', `key=${'k'.repeat(501)}`);
    row('call refuses a setting longer than the app takes', r.code === 2 && r.err.includes('is longer than 500 characters'), saw(r));
    const kinds = fresh();
    manifest(kinds.in, (m) => {
      Object.assign(m.user_config, { most: { type: 'number', title: 'Most' }, all: { type: 'boolean', title: 'All' }, where: { type: 'string', title: 'Where', options: ['here', 'there'] } });
      Object.assign(m.server.mcp_config.env, { MOST: '${user_config.most}', ALL: '${user_config.all}' });
    });
    say(kinds.in, 'return result(`${process.env.MOST} ${process.env.ALL}`);');
    const kind = (...more) => run('call.mjs', kinds.in, 'whoami', '--set', 'key=k', ...more);
    r = kind('--set', 'most=1e3', '--set', 'all=true');
    row('a number and a yes or no reach the connector as the app writes them', r.code === 0 && r.out === '1000 true\n', saw(r));
    const wrong = [kind('--set', 'most=ten'), kind('--set', 'all=yes'), kind('--set', 'where=nowhere')];
    row('and one of the wrong kind is refused', wrong.map((x) => x.err.trim()).join('|') === 'The setting "most" is a number.|The setting "all" is true or false.|The setting "where" is one of: here, there.', wrong.map(saw).join());

    // The template's own two checks: every add-on starts as a copy of them.
    r = call('echo', '{"text":"x","txt":"y"}', '--set', 'key=k');
    row('the template refuses an argument its tool does not have', r.code === 1 && r.out === 'echo has no argument "txt". It takes text.\n', saw(r));
    const climbs = ['..', '.', '', 7].map((page) => call('page_title', JSON.stringify({ page }), '--set', 'key=k'));
    row('and a page that would climb to another address', climbs.every((x) => x.code === 1 && x.out === 'page is the name of one page, such as about.\n'), climbs.map(saw).join());

    const near = fresh();
    say(near.in, "return fetch('http://localhost:8123/').then(() => result('reached'), (err) => result(String(err.cause?.code)));");
    r = run('call.mjs', near.in, 'whoami', '--set', 'key=k');
    row('and it can\'t connect to the computer it runs on', r.code === 0 && r.out === 'ERR_IP_BLOCKED\n', saw(r));
    // Signal 0 ends nothing: it only asks whether the program is there.
    const reach = fresh();
    say(reach.in, "const to = (pid) => { try { return String(process.kill(pid, 0)); } catch (err) { return err.code; } }; return result([process.pid, process.ppid, 0].map(to).join());");
    r = run('call.mjs', reach.in, 'whoami', '--set', 'key=k');
    row('and it can signal itself and no other program', r.code === 0 && r.out === 'true,ERR_ACCESS_DENIED,ERR_ACCESS_DENIED\n', saw(r));

    // A stand-in for the service, on this computer. It records what it was
    // asked for and answers a page with a title of its own.
    const asked = [];
    const standIn = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.end('<html><head><title>A stand-in</title></head></html>'); });
    await new Promise((listening) => { standIn.listen(0, '127.0.0.1', listening); });
    const live = await runLive('call.mjs', w.in, 'page_title', '--set', 'key=k', '--stand-in', String(standIn.address().port));
    const paged = await runLive('call.mjs', w.in, 'page_title', '{"page":"../a b?c"}', '--set', 'key=k', '--stand-in', String(standIn.address().port));
    await new Promise((closed) => { standIn.close(closed); });
    row('the template sends a page\'s name as one part of the address', paged.code === 0 && asked.pop() === 'GET /https/example.com/..%2Fa%20b%3Fc', `${saw(paged)} asked: ${asked.join()}`);
    row('--stand-in sends the connector\'s request to this computer, under the host it was meant for', live.code === 0 && live.out === 'A stand-in\n' && asked.join() === 'GET /https/example.com/', `${saw(live)} asked: ${asked.join()}`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

/** One row for each rule: a finished copy with `change` made to it has this fault. The connector is not started. */
async function faulty(kind, table) {
  for (const [name, change, words] of table) {
    const w = fresh();
    change(w.in);
    let faults = [];
    try { faults = await faultsOf(readFolder(w.in).files, { start: false }); } catch (e) { faults = [`it threw: ${e.message}`]; }
    row(`${kind}: ${name}`, faults.some((f) => f.includes(words)), faults.join(' | ') || 'no fault');
  }
}

/** What a manifest may not say, each rule broken once. These are the app's rules too: it reads this same file. */
async function manifestRows() {
  const m = (name, change, words) => [name, (d) => manifest(d, change), words];
  const key = (name, change, words) => m(name, (x) => change(x.user_config.key), words);
  const long = (n) => 'x'.repeat(n);
  // For an app that has what 0.20.3 added.
  const now = (name, change, words) => m(name, (x) => { x.compatibility.orchestratinator = '>=0.20.3'; change(x); }, words);
  await faulty('manifest', [
    ['not an object', (d) => writeFileSync(join(d, 'addon.json'), '[]'), 'addon.json is not a JSON object.'],
    ['not JSON', (d) => writeFileSync(join(d, 'addon.json'), '{'), 'addon.json is not JSON.'],
    ['a byte order mark', (d) => edit(join(d, 'addon.json'), (t) => `\ufeff${t}`), 'addon.json starts with a byte order mark'],
    m('another manifest_version', (x) => { x.manifest_version = 2; }, 'manifest_version is not 1.'),
    m('no id', (x) => { delete x.id; }, 'id is missing.'),
    m('the app\'s own id', (x) => { x.id = 'orchestratinator'; }, 'id cannot be "orchestratinator".'),
    ...['con', 'nul', 'com1', 'lpt9'].map((id) => m(`an id that is a device of Windows, ${id}`, (x) => { x.id = id; }, 'id is a name Windows keeps for a device.')),
    m('no name', (x) => { delete x.name; }, 'name is missing.'),
    m('a name that is not text', (x) => { x.name = 7; }, 'name is not text.'),
    m('an empty name', (x) => { x.name = ' '; }, 'name is empty.'),
    m('a name with a line break', (x) => { x.name = 'No\ntes'; }, 'name has a line break or a control character in it.'),
    m('a name with a character nobody can see', (x) => { x.name = 'Ji\u200bra'; }, "name has a character in it that can't be seen (U+200B)."),
    m('a joiner in a name with nothing to join', (x) => { x.name = 'Ji\u200cra'; }, "name has a character in it that can't be seen (U+200C)."),
    m('a name that turns the text round', (x) => { x.name = 'Notes\u202e'; }, "name has a character in it that can't be seen (U+202E)."),
    m('a filler nobody can see, which the app alone looks for', (x) => { x.name = 'Notes\u3164'; }, 'name has a hidden character in it.'),
    m('a hidden character in a setting', (x) => { x.user_config.key.title = 'K\u{e0041}ey'; }, "user_config.key.title has a character in it that can't be seen (U+E0041)."),
    m('a version of two numbers', (x) => { x.version = '1.0'; }, 'version is not three numbers'),
    m('a long description', (x) => { x.description = long(161); }, 'description is longer than 160 characters.'),
    m('the template\'s description', (x) => { x.description = 'A small add-on to copy: one connector.'; }, "description is still the template's."),
    m('no author', (x) => { delete x.author; }, 'author is missing.'),
    m('an author with no name', (x) => { x.author = {}; }, 'author.name is missing.'),
    m('an author at an http address', (x) => { x.author.url = 'http://example.com'; }, 'author.url is not an https address.'),
    m('an address that is not text', (x) => { x.author.url = 7; }, 'author.url is not an address.'),
    m('a long address', (x) => { x.author.url = `https://example.com/${long(300)}`; }, 'author.url is longer than 300 characters.'),
    m('no license', (x) => { delete x.license; }, 'license is missing.'),
    m('an empty license', (x) => { x.license = ''; }, 'license is empty.'),
    m('a license whose text is not in LICENSE', (x) => { x.license = 'GPL-3.0-only'; }, "license is GPL-3.0-only, and LICENSE does not hold that license's text."),
    m('MIT over the text of MIT-0', (x) => { x.license = 'MIT'; }, "license is MIT, and LICENSE does not hold that license's text."),
    m('an icon under another name', (x) => { x.icon = 'mark.svg'; }, 'icon is not "icon.svg".'),
    m('a version of the app written another way', (x) => { x.compatibility.orchestratinator = '0.20'; }, 'compatibility.orchestratinator is not written as ">=0.20.0".'),
    m('sites that are not a list', (x) => { x.sites = 'example.com'; }, 'sites is not a list.'),
    m('shared floors as text', (x) => { x.shared_floors = 'false'; }, 'shared_floors is not true or false.'),
    m('shared floors with nothing', (x) => { x.shared_floors = null; }, 'shared_floors is not true or false.'),
    m('five sites', (x) => { x.sites = ['a.com', 'b.com', 'c.com', 'd.com', 'e.com']; }, 'sites has more than 4 entries.'),
    ...['com', '127.0.0.1', 'https://example.com', 'example.com:443', 'example.com/a', '*.example.com', '', 7].map((site) => m(`the site ${JSON.stringify(site)}`, (x) => { x.sites = [site]; }, 'is not a full host name such as "atlassian.net".')),
    m('settings that are not an object', (x) => { x.user_config = []; }, 'user_config is not an object.'),
    m('nine settings', (x) => { for (let i = 0; i < 9; i++) x.user_config[`k${i}`] = { type: 'string', title: 'K' }; }, 'user_config has more than 8 settings.'),
    m('a setting\'s key with a space', (x) => { x.user_config['a b'] = { type: 'string', title: 'K' }; }, 'is not letters, digits, underscores and hyphens, 64 at most.'),
    m('a setting\'s key in digits', (x) => { x.user_config['2'] = { type: 'string', title: 'K' }; }, 'is digits alone'),
    m('a setting\'s key that starts with an underscore', (x) => { x.user_config._k = { type: 'string', title: 'K' }; }, 'starts with an underscore.'),
    ['a setting named __proto__', (d) => edit(join(d, 'addon.json'), (t) => t.replace('"user_config": {', '"user_config": { "__proto__": { "type": "string", "title": "K" },')), 'A user_config key cannot be "__proto__".'],
    m('a setting that is not an object', (x) => { x.user_config.key = 'text'; }, 'user_config.key is not an object.'),
    key('a setting of another type', (k) => { k.type = 'list'; }, 'user_config.key.type is not "string", "number" or "boolean".'),
    key('a setting with no title', (k) => { delete k.title; }, 'user_config.key.title is missing.'),
    key('a long description of one', (k) => { k.description = long(121); }, 'user_config.key.description is longer than 120 characters.'),
    key('required that is not true or false', (k) => { k.required = 'yes'; }, 'user_config.key.required is not true or false.'),
    key('a key with a default', (k) => { k.default = 'abc'; }, 'user_config.key is sensitive, so it cannot have a default.'),
    key('help at an http address', (k) => { k.help_url = 'http://example.com'; }, 'user_config.key.help_url is not an https address.'),
    key('a long label for it', (k) => { k.help_label = long(31); }, 'user_config.key.help_label is longer than 30 characters.'),
    m('choices for a number', (x) => { x.user_config.greeting = { type: 'number', title: 'G', options: ['1'] }; }, 'options is on a setting that is not a "string".'),
    m('no choices', (x) => { x.user_config.greeting.options = []; }, 'options is not a list of choices.'),
    m('thirteen choices', (x) => { x.user_config.greeting.options = Array.from({ length: 13 }, (_, i) => `c${i}`); }, 'options has more than 12 choices.'),
    m('an empty choice', (x) => { x.user_config.greeting.options = ['Hello', '']; }, 'A choice in user_config.greeting.options is empty.'),
    m('a choice twice', (x) => { x.user_config.greeting.options = ['Hello', 'Hello']; }, 'user_config.greeting.options has "Hello" twice.'),
    m('a default that is not a choice', (x) => { x.user_config.greeting.options = ['Hi']; }, 'user_config.greeting.default is not one of its choices.'),
    m('a default that is not text', (x) => { x.user_config.greeting.default = 7; }, 'user_config.greeting.default is not text.'),
    m('a long default', (x) => { x.user_config.greeting.default = long(501); }, 'user_config.greeting.default is longer than 500 characters.'),
    m('a default that is not a number', (x) => { x.user_config.greeting = { type: 'number', title: 'G', default: '7' }; }, 'user_config.greeting.default is not a number.'),
    m('a default that is not true or false', (x) => { x.user_config.greeting = { type: 'boolean', title: 'G', default: 1 }; }, 'user_config.greeting.default is not true or false.'),
    m('a server that is not an object', (x) => { x.server = 'connector.js'; }, 'server is not an object.'),
    m('a server of another type', (x) => { x.server.type = 'python'; }, 'server.type is not "node" or "remote".'),
    m('no connector named', (x) => { delete x.server.entry_point; }, 'server.entry_point is missing.'),
    ...['../connector.js', 'a/connector.js', 'a..js', '.connector.js', `${long(62)}.js`].map((name) => m(`a connector named ${name.slice(0, 20)}`, (x) => { x.server.entry_point = name; }, "server.entry_point is not the name of a file in the add-on's own folder.")),
    ...['con.js', 'NUL.js', 'com1.min.js'].map((name) => m(`a connector named for a device of Windows, ${name}`, (x) => { x.server.entry_point = name; }, 'server.entry_point is not the name of a file')),
    m('a view named for one', (x) => { x.view.entry_point = 'aux.html'; }, 'view.entry_point is not the name of a file'),
    m('a connector that is not JavaScript', (x) => { x.server.entry_point = 'connector.sh'; }, 'server.entry_point does not end in .js, .cjs or .mjs.'),
    m('mcp_config that is not an object', (x) => { x.server.mcp_config = []; }, 'server.mcp_config is not an object.'),
    m('an environment that is not an object', (x) => { x.server.mcp_config.env = []; }, 'server.mcp_config.env is not an object.'),
    m('seventeen variables', (x) => { for (let i = 0; i < 17; i++) x.server.mcp_config.env[`V${i}`] = 'x'; }, 'server.mcp_config.env has more than 16 variables.'),
    m('a variable with a hyphen', (x) => { x.server.mcp_config.env['A-B'] = 'x'; }, 'is not a name an environment variable can have.'),
    ...['NODE_OPTIONS', 'node_options', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'ELECTRON_RUN_AS_NODE', 'OPENSSL_CONF', 'SSL_CERT_FILE'].map((n) => m(`the variable ${n}`, (x) => { x.server.mcp_config.env[n] = 'x'; }, `server.mcp_config.env cannot set ${n}, which changes how the connector itself is run.`)),
    m('a variable that is not text', (x) => { x.server.mcp_config.env.A = 7; }, 'server.mcp_config.env.A is not text.'),
    m('a long variable', (x) => { x.server.mcp_config.env.A = long(501); }, 'server.mcp_config.env.A is longer than 500 characters.'),
    m('a variable from a setting that is not there', (x) => { x.server.mcp_config.env.A = '${user_config.nope}'; }, 'names a setting, "nope", that user_config does not have.'),
    m('no tools', (x) => { x.server.tools = []; }, "server.tools is not a list of the connector's tool names."),
    m('41 tools', (x) => { x.server.tools = Array.from({ length: 41 }, (_, i) => `t${i}`); }, 'server.tools has more than 40 tools.'),
    m('a tool in upper case', (x) => { x.server.tools = ['Echo']; }, 'is not lower case letters, digits and underscores, 40 at most.'),
    m('a tool twice', (x) => { x.server.tools.push('echo'); }, 'server.tools has "echo" twice.'),
    m('everyday that is not a list', (x) => { x.server.everyday = 'echo'; }, 'server.everyday is not a list of tool names.'),
    m('an everyday tool that is not one of its tools', (x) => { x.server.everyday = ['nope']; }, '"nope", is not one of server.tools.'),
    m('an everyday tool twice', (x) => { x.server.everyday = ['echo', { tool: 'echo', unless: ['text'] }]; }, 'server.everyday has "echo" twice.'),
    m('an everyday tool with another field', (x) => { x.server.everyday = [{ tool: 'echo', when: ['text'] }]; }, 'has a field other than tool and unless.'),
    m('an empty unless', (x) => { x.server.everyday = [{ tool: 'echo', unless: [] }]; }, 'unless is not a list of 1 to 8 argument names.'),
    m('a check tool that is not one of its tools', (x) => { x.server.check_tool = 'nope'; }, 'server.check_tool is not one of server.tools.'),
    m('a view that is not an object', (x) => { x.view = 'view.html'; }, 'view is not an object.'),
    m('a view that is not HTML', (x) => { x.view.entry_point = 'view.js'; }, 'view.entry_point does not end in .html.'),
    m('a view with no scope', (x) => { delete x.view.scope; }, 'view.scope is not "board" or "floor".'),
    m('neither a server nor a view', (x) => { delete x.server; delete x.view; }, 'The add-on has neither a server nor a view.'),
    now('reads that is not a list', (x) => { x.reads = 'work'; }, 'reads is not a list of records.'),
    now('an empty reads', (x) => { x.reads = []; }, 'reads is not a list of records.'),
    now('reads of something else', (x) => { x.reads = ['work', 'messages']; }, 'A record in reads, "messages", is not "work".'),
    now('reads with one twice', (x) => { x.reads = ['work', 'work']; }, 'reads has "work" twice.'),
    now('reads with no view', (x) => { x.reads = ['work']; delete x.view; }, 'reads goes only with a view.'),
    now('storage as text', (x) => { x.storage = 'true'; }, 'storage is not true or false.'),
    now('storage with no view', (x) => { x.storage = true; delete x.view; }, 'storage goes only with a view.'),
    now('events that are not a list', (x) => { x.events = {}; }, 'events is not a list of events.'),
    now('an event that is not one', (x) => { x.events = ['work.paused']; }, 'An event in events, "work.paused", is not "work.started", "work.ended", "ask.opened" or "ask.closed".'),
    now('an event twice', (x) => { x.events = ['ask.opened', 'ask.opened']; }, 'events has "ask.opened" twice.'),
    now('events with no connector', (x) => { x.events = ['work.ended']; delete x.server; }, 'events goes only with a "node" server.'),
    ...[['reads', ['work']], ['storage', true], ['events', ['work.ended']]].flatMap(([k, v]) => [
      m(`${k} for an app before 0.20.3`, (x) => { x[k] = v; x.compatibility.orchestratinator = '>=0.20.2'; }, `${k} needs compatibility.orchestratinator to be ">=0.20.3" or later.`),
      m(`${k} with no version of the app`, (x) => { x[k] = v; delete x.compatibility; }, `${k} needs compatibility.orchestratinator to be ">=0.20.3" or later.`),
    ]),
    m('a field of a setting that is not one', (x) => { x.user_config.key.pattern = '.*'; }, 'user_config.key.pattern is not a field of manifest_version 1.'),
  ]);
  // The app's rule and the list's both find this one, and the author reads it once.
  const hidden = fresh();
  manifest(hidden.in, (x) => { x.name = 'Ji\u200bra'; });
  const once = await faultsOf(readFolder(hidden.in).files, { start: false });
  row('manifest: a hidden character is one sentence, not two', once.length === 1, once.join(' | '));
  // What a manifest comes to: the environment, the setting it still needs, and what people are told.
  const raw = JSON.parse(readFileSync(join(template, 'addon.json'), 'utf8'));
  const good = validateManifest(raw).manifest;
  const near = ['console', 'com10', 'aux-in', 'null'].map((id) => validateManifest({ ...raw, id }));
  row('manifest: an id that only starts like a device of Windows is kept', near.every((x) => x.ok), JSON.stringify(near.map((x) => x.fault)));
  row('manifest: a variable is a setting\'s value, else its default, and an empty one is not set', JSON.stringify([envOf(good, { key: 'k' }), envOf(good, {})]) === '[{"SAMPLE_GREETING":"Hello","SAMPLE_KEY":"k"},{"SAMPLE_GREETING":"Hello"}]', JSON.stringify(envOf(good, {})));
  row('manifest: the required setting with no value is the one it needs', needsOf(good, []) === 'key' && needsOf(good, ['key']) === null, needsOf(good, []));
  const shared = [false, true, undefined].map((v) => validateManifest({ ...raw, shared_floors: v }).manifest);
  row('manifest: shared_floors is kept when it is false, and true is the same as leaving it out', shared[0]?.shared_floors === false && shared.slice(1).every((x) => x && !('shared_floors' in x)), JSON.stringify(shared.map((x) => x?.shared_floors)));
  const says = (change, listed) => { const x = structuredClone(raw); change(x); return JSON.stringify(saysOf(validateManifest(x).manifest, { listed })); };
  const some = says((x) => { x.server.everyday = ['whoami']; }, true);
  row('manifest: people are told of the program, the tools that do not ask, the site and the window', some === '[{"kind":"program"},{"kind":"tools","everyday":["whoami"],"all":false},{"kind":"site","host":"example.com"},{"kind":"window"}]', some);
  const off = says((x) => { x.server.everyday = ['whoami']; delete x.sites; }, false);
  row('manifest: and from a zip or a folder, that every tool asks, and that no site is named', off === '[{"kind":"program"},{"kind":"tools"},{"kind":"site","host":null},{"kind":"window"}]', off);
  const grants = { reads: ['work'], storage: true, events: ['work.started', 'work.ended', 'ask.opened', 'ask.closed'] };
  const kept = ['>=0.20.3', '>=0.21.0', '>=1.0.0'].map((orchestratinator) => validateManifest({ ...raw, ...grants, compatibility: { orchestratinator } }));
  row('manifest: reads, storage and events are kept, for 0.20.3 and anything later', kept.every((x) => x.ok && Object.entries(grants).every(([k, v]) => JSON.stringify(x.manifest[k]) === JSON.stringify(v))), JSON.stringify(kept.map((x) => x.fault)));
  row('manifest: storage that is false is the same as leaving it out, and needs no later app', validateManifest({ ...raw, storage: false }).manifest?.storage === undefined && validateManifest({ ...raw, storage: false }).ok, validateManifest({ ...raw, storage: false }).fault);
  const all = fresh();
  manifest(all.in, (x) => { Object.assign(x, grants); x.compatibility.orchestratinator = '>=0.20.3'; });
  const none = await faultsOf(readFolder(all.in).files, { start: false });
  row('manifest: and the list takes an add-on that has all three', none.length === 0, none.join(' | '));
  const told = says((x) => { Object.assign(x, grants); x.compatibility.orchestratinator = '>=0.20.3'; }, false);
  row('manifest: people are told that it reads and hears, each in a line of its own, and nothing of storage', told === '[{"kind":"program"},{"kind":"tools"},{"kind":"site","host":"example.com"},{"kind":"window"},{"kind":"reads"},{"kind":"events"}]', told);
}

/** An add-on people sign in to: no connector, and a service's own tools. */
function signIn(dir) {
  manifest(dir, (m) => {
    m.server = { type: 'remote', url: 'https://mcp.example.com/v1/mcp?tools=all', scopes: ['read:notes', 'write:notes'], tools: ['findNotes', 'add-note'], everyday: ['findNotes', { tool: 'add-note', unless: ['noteId'] }] };
    delete m.user_config;
    delete m.view;
  });
  rmSync(join(dir, 'connector.js'));
  rmSync(join(dir, 'view.html'));
}

/** The copies and the icon rules held to the app's, with the app played by this list's own files. */
function sameRows() {
  const app = join(scratch, 'app');
  const put = (path, from, change = (t) => t) => { mkdirSync(dirname(join(app, path)), { recursive: true }); writeFileSync(join(app, path), change(readFileSync(join(tools, from), 'utf8'))); };
  const places = [['src/addon-manifest.js', 'addon-manifest.mjs'], ['host/addon-guard.js', 'addon-guard.mjs'], ['host/addon-tar.js', 'tar.mjs']];
  const icons = (change) => put('src/addon-list.js', 'addon.mjs', (t) => change(t.replace('function iconFaults(', 'function iconInOrder(').replace(/^.*xmlns\\s\*=.*\n/m, '')));
  const whole = () => { for (const [path, from] of places) put(path, from); icons((t) => t); };
  const said = (name, words) => { const r = run('same-as-app.mjs', app); row(name, r.code === (words ? 1 : 0) && r.err.trim() === (words ?? ''), `${r.code} ${r.err}${r.out}`); };

  whole();
  said('tools and icon rules that are the app\'s pass');
  for (const [path, from] of places) {
    whole();
    put(path, from, (t) => `${t} `);
    said(`${from} with one byte other than the app's is refused`, `tools/${from} is not the app's ${path}. A change starts in the app and is copied here.`);
  }
  whole();
  rmSync(join(app, 'host', 'addon-tar.js'));
  said('a file the app no longer has is said', 'The app has no host/addon-tar.js. If it was moved, change its place in tools/same-as-app.mjs.');
  whole();
  icons((t) => t.replace("[/<script[", "[/<video[\\s>/]/i, 'a video'], [/<script["));
  said('an icon rule that only the app has is refused', "The app has an icon rule that tools/addon.mjs doesn't: /<video[\\s>/]/i");
  icons((t) => t.replace("[/<script[\\s>/]/i, 'a script'], ", ''));
  said('an icon rule that the app doesn\'t have is refused', "tools/addon.mjs has an icon rule that the app doesn't: /<script[\\s>/]/i");
  icons((t) => t.replace('function iconInOrder(', 'function iconOk('));
  said('icon rules that can\'t be found are not taken for the same', "The icon rules can't be read: iconFaults in tools/addon.mjs, or iconInOrder in the app's src/addon-list.js.");
  const none = run('same-as-app.mjs');
  row('same-as-app says how it is used when no folder is named', none.code === 2 && none.err.startsWith('Usage: node tools/same-as-app.mjs'), `${none.code} ${none.err}`);
}

async function signInRows() {
  const w = fresh();
  signIn(w.in);
  const v = run('validate.mjs', w.in);
  row('sign-in: an add-on with no connector passes validate, and nothing is said to have started', v.code === 0 && v.out === 'Notes 1.0.0 (notes): 2 tools. Nothing wrong.\nRuns without asking: findNotes, add-note (asks with noteId).\n', `${v.code} ${v.err}${v.out}`);
  const p = run('pack.mjs', w.in, '--root', w.root);
  const c = run('check.mjs', '--root', w.root);
  row('sign-in: pack writes it, with four files in its archive, and check passes it', p.code === 0 && c.code === 0 && unpackTgz(readFileSync(join(w.addon, 'notes-1.0.0.tgz'))).files.map((f) => f.name).join() === 'LICENSE,README.md,addon.json,icon.svg', `${p.code} ${p.err} / ${c.code} ${c.err}${c.out}`);
  const said = saysOf(validateManifest(JSON.parse(readFileSync(join(w.in, 'addon.json'), 'utf8'))).manifest, { listed: true });
  row('sign-in: people are told of no program, and that its site is sure', JSON.stringify(said) === '[{"kind":"tools","everyday":["findNotes","add-note unless noteId"],"all":false},{"kind":"site","host":"example.com","sure":true}]', JSON.stringify(said));

  const m = (name, change, words) => [name, (d) => { signIn(d); manifest(d, change); }, words];
  await faulty('sign-in', [
    m('no address', (x) => { delete x.server.url; }, 'server.url is missing.'),
    m('an http address', (x) => { x.server.url = 'http://mcp.example.com/mcp'; }, 'server.url is not an https address.'),
    m('this computer', (x) => { x.server.url = 'http://127.0.0.1:8123/mcp'; }, 'server.url is not an https address.'),
    m('an address with a user in it', (x) => { x.server.url = 'https://a:b@mcp.example.com/mcp'; }, 'server.url is not an https address.'),
    m('an address with a fragment', (x) => { x.server.url = 'https://mcp.example.com/mcp#'; }, 'server.url has a fragment in it.'),
    m('events beside it', (x) => { x.events = ['work.ended']; x.compatibility.orchestratinator = '>=0.20.3'; }, 'events goes only with a "node" server.'),
    m('an address outside its sites', (x) => { x.server.url = 'https://mcp.example.org/mcp'; }, 'server.url is at mcp.example.org, which sites does not name.'),
    m('an address that only ends like one of them', (x) => { x.server.url = 'https://notexample.com/mcp'; }, 'server.url is at notexample.com, which sites does not name.'),
    m('no sites', (x) => { delete x.sites; }, 'sites is missing, and an add-on with a "remote" server has to name every site it goes to.'),
    ...['entry_point', 'mcp_config', 'check_tool'].map((k) => m(`${k} beside it`, (x) => { x.server[k] = 'findNotes'; }, `server.${k} does not go with a "remote" server.`)),
    m('settings and no view', (x) => { x.user_config = { k: { type: 'string', title: 'K' } }; }, 'user_config goes with a "remote" server only when the add-on has a view.'),
    m('no scopes in the list', (x) => { x.server.scopes = []; }, 'server.scopes is not a list of scopes.'),
    m('25 scopes', (x) => { x.server.scopes = Array.from({ length: 25 }, (_, i) => `s${i}`); }, 'server.scopes has more than 24 scopes.'),
    m('a scope with a space', (x) => { x.server.scopes = ['read write']; }, 'is not printable characters with no space, quote or backslash, 100 at most.'),
    m('a scope twice', (x) => { x.server.scopes = ['a', 'a']; }, 'server.scopes has "a" twice.'),
    m('no tools', (x) => { x.server.tools = []; }, "server.tools is not a list of the service's tool names."),
    m('a tool with a space', (x) => { x.server.tools = ['find notes']; }, 'is not letters, digits, underscores and hyphens, 40 at most.'),
    m('a field that is not one of its fields', (x) => { x.server.headers = {}; }, 'server.headers is not a field of manifest_version 1.'),
  ]);
}

/** What the files themselves may not be. */
async function fileRows() {
  const icon = (name, change, words) => [name, (d) => edit(join(d, 'icon.svg'), change), words];
  const inIcon = (more) => (t) => t.replace('</svg>', `${more}</svg>`);
  const view = (name, more, words) => [name, (d) => edit(join(d, 'view.html'), (t) => t.replace('<script>', `${more}<script>`)), words];
  await faulty('file', [
    ['a README.md over 100 KB', (d) => writeFileSync(join(d, 'README.md'), 'x'.repeat(100 * 1024 + 1)), 'README.md is larger than 100 KB.'],
    ['the template\'s README.md with its comment gone', (d) => writeFileSync(join(d, 'README.md'), readFileSync(join(template, 'README.md'), 'utf8').replace(/<!--[^]*?-->/g, '')), "README.md is still the template's"],
    ['the template\'s first comment over another page', (d) => edit(join(d, 'README.md'), (t) => readFileSync(join(template, 'README.md'), 'utf8').split('-->')[0] + `-->\n${t}`), "README.md is still the template's"],
    ['a connector a byte over 4 MB', (d) => edit(join(d, 'connector.js'), (t) => t + ' '.repeat(4 * 1024 * 1024 + 1 - Buffer.byteLength(t))), 'The connector, connector.js, is larger than 4 MB.'],
    icon('an icon over 20 KB', inIcon(`<!--${'x'.repeat(20 * 1024)}-->`), 'The icon, icon.svg, is larger than 20 KB.'),
    icon('an icon with no xmlns', (t) => t.replace(' xmlns="http://www.w3.org/2000/svg"', ''), 'icon.svg does not have xmlns="http://www.w3.org/2000/svg"'),
    icon('an icon that is not closed', (t) => t.replace('</svg>', ''), 'icon.svg is not whole: <svg> is not closed.'),
    icon('an icon with a tag closed out of order', inIcon('<g><path d="M0 0"></g></path>'), 'icon.svg is not whole: </g> closes a tag that is not open.'),
    icon('an icon with an attribute not in quotes', inIcon('<path d=M0/>'), 'is not a tag.'),
    icon('an icon with an attribute twice', inIcon('<path d="M0 0" d="M1 1"/>'), 'icon.svg is not whole: <path> has an attribute twice.'),
    icon('an icon with a bare "&"', inIcon('<title>A & B</title>'), 'icon.svg is not whole: it has an "&"'),
    icon('an icon with a prefix nobody declared', inIcon('<use xlink:href="#a"/>'), 'icon.svg is not whole: "xlink:href" has a prefix the file does not declare.'),
    icon('an icon with a second element after it', (t) => `${t}<svg/>`, 'icon.svg is not whole: it has more than one element at the top.'),
    icon('an icon with words after it', (t) => `${t}words`, 'icon.svg is not whole: there is text outside its <svg>.'),
    icon('an icon that is something else', () => '<html></html>', 'icon.svg does not begin with <svg.'),
    ...[['a foreignObject', '<foreignObject/>'], ['text', '<text>a</text>'], ['an image', '<image/>'], ['a link', '<a/>'], ['a style sheet', '<style></style>'], ['a document type', '<!DOCTYPE svg>'], ['an event attribute', '<g onload="1"/>'], ['an address', '<g fill="url(https://example.com/a)"/>']].map(([what, more]) => icon(`an icon with ${what}`, inIcon(more), `icon.svg has ${what} in it.`)),
    view('a view with a <link>', '<link rel="stylesheet" href="a.css">', 'view.html has a <link> to another file.'),
    view('a view with a <meta http-equiv>', '<meta http-equiv="refresh" content="1">', 'view.html has a <meta http-equiv>.'),
    view('a view with an @import', '<style>@import "a.css";</style>', 'view.html has an @import.'),
    view('a view with a style that loads by address', '<style>p { background: url(https://example.com/a.png) }</style>', 'view.html has something it loads or sends to by address.'),
    view('a view that loads from a host with no "https:"', '<img src=//example.com/a.png>', 'view.html has something it loads or sends to by address.'),
    // The ways out that the frame does not close, each as a script would make it: no other rule sees these.
    view('a view with WebRTC', '<script>new RTCPeerConnection();</script>', 'view.html has RTCPeerConnection (WebRTC) in it'),
    view('a view with WebRTC under its older name', '<script>new webkitRTCPeerConnection({});</script>', 'view.html has RTCPeerConnection (WebRTC) in it'),
    ...['prerender', 'preconnect', 'dns-prefetch'].map((rel) => view(`a view with a ${rel} link`, `<script>Object.assign(document.createElement('link'), { rel: '${rel}' });</script>`, `view.html has "${rel}" in it`)),
    view('a view with speculation rules', '<script type="speculationrules">{}</script>', 'view.html has "speculationrules" in it'),
    // What nobody can see, in each file a person or an agent reads.
    ['a hidden character in README.md', (d) => edit(join(d, 'README.md'), (t) => `${t}\nNo\u200btes.\n`), "README.md has a character in it that can't be seen (U+200B), on line 5."],
    ['one that turns the text round, in a connector', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\n// \u202e")), "connector.js has a character in it that can't be seen (U+202E), on line"],
    view('a hidden character in a view', '<p>No\u2060tes</p>', "view.html has a character in it that can't be seen (U+2060), on line"),
    ['a hidden character in LICENSE', (d) => edit(join(d, 'LICENSE'), (t) => `${t}\u{e0041}\n`), "LICENSE has a character in it that can't be seen (U+E0041), on line"],
  ]);
  const passes = async (name, change) => {
    const w = fresh();
    change(w.in);
    const faults = await faultsOf(readFolder(w.in).files, { start: false });
    row(`file: ${name} passes`, !faults.length, faults.join(' | '));
  };
  await passes('a comment in a connector that names a package', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\n// It needs no require('left-pad').\n/* nor\n * import('left-pad') */")));
  await passes('a comment after "data =" in a view', (d) => edit(join(d, 'view.html'), (t) => t.replace('let calls = 0;', 'let calls = 0;\nconst data = // the rows on screen\n  [];')));
  await passes('an emoji made of several, in a name', (d) => manifest(d, (m) => { m.name = 'Team \u{1f469}\u{1f3fd}\u200d\u{1f4bb} notes'; }));
  await passes('a joiner in a Persian name', (d) => manifest(d, (m) => { m.name = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'; }));
  await passes('a joiner in a Hindi name', (d) => manifest(d, (m) => { m.name = '\u0915\u094d\u200d\u0937'; }));
  await passes('a hidden character written as an escape, in a connector and a view', (d) => { for (const f of ['connector.js', 'view.html']) edit(join(d, f), (t) => t.replace("'use strict';", "'use strict';\nconst HIDDEN = /[\\u200b\\u202e]/;")); });
  await passes('an emoji made of several, and Persian, in README.md', (d) => edit(join(d, 'README.md'), (t) => `${t}\n\u{1f469}\u{1f3fd}\u200d\u{1f4bb} \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645\n`));
  await passes('an icon with a comment, a prefix it declares, and "&amp;"', (d) => edit(join(d, 'icon.svg'), (t) => `<?xml version="1.0"?>\n${t.replace('<svg ', '<svg xmlns:x="http://www.w3.org/1999/xlink" ').replace('</svg>', "<!-- <b> & --><title>A &amp; B</title><g id='a'/><use x:href=\"#a\"/></svg>\n")}`));
  {
    const w = fresh();
    edit(join(w.in, 'LICENSE'), (t) => t.replace('\nTHE SOFTWARE', '\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE'));
    const over = async () => (await faultsOf(readFolder(w.in).files, { start: false })).join(' | ');
    const asked = await over();
    manifest(w.in, (m) => { m.license = 'MIT'; });
    row('file: the text of MIT is not MIT-0, and is MIT', asked === "license is MIT-0, and LICENSE does not hold that license's text." && await over() === '', asked);
  }
  await passes('a license as a short notice', (d) => { manifest(d, (m) => { m.license = 'Apache-2.0'; }); writeFileSync(join(d, 'LICENSE'), 'Licensed under the Apache License,\nVersion 2.0.\n'); });

  // What the connector says of itself, once it is started.
  const connector = (from, to) => (d) => edit(join(d, 'connector.js'), (t) => { if (!t.includes(from)) throw new Error(`not in the connector: ${from}`); return t.replace(from, to); });
  refused('a connector that uses eval', connector("'use strict';", "'use strict';\neval('1');"), 'connector.js ended with code 1 before it had answered. It said:');
  refused('a connector that answers under another version', connector('{ name: id, version }', "{ name: id, version: '0.0.1' }"), 'connector.js answers initialize as "notes 0.0.1", and addon.json says "notes 1.0.0".');
  refused('a connector that answers ping with an error', connector('    answer({});', "    refuse(-32601, 'no');"), 'connector.js answered ping with an error.');
  refused('a connector that answers a request it doesn\'t know', connector('refuse(-32601, `Method not found: ${m.method}`);', 'answer({});'), "connector.js answered a request it doesn't know, and not with an error.");
  refused('a connector that does not answer one', connector('refuse(-32601, `Method not found: ${m.method}`);', ''), 'connector.js did not answer orchestratinator/unknown within 5 seconds.');
  refused('a connector that never ends its line', (d) => writeFileSync(join(d, 'connector.js'), "const b = Buffer.alloc(1 << 20, 97); const more = () => { while (process.stdout.write(b)); process.stdout.once('drain', more); }; more();\n"), 'connector.js wrote a line longer than 16 MB, or never ended one.');
  refused('a tool with no inputSchema', connector("inputSchema: { type: 'object', properties: { text:", "schema: { type: 'object', properties: { text:"), 'The tool "echo" has no inputSchema of type "object".');
  refused('a hidden character in a tool\'s description', connector('Return the given text after', 'Return the given\\u{e0041} text after'), 'What tools/list says of "echo" has a character in it that can\'t be seen (U+E0041).');
  const accepted = (name, change) => { const w = fresh(); change(w.in); const r = run('validate.mjs', w.in); row(name, r.code === 0, `${r.code} ${r.err}${r.out}`); };
  accepted('a line separator inside a tool\'s description does not end the line it is in', connector('Return the given text after', 'Return the given\\u2028text after'));
  accepted('tools/list in two pages is read whole', connector('answer({ tools: TOOLS });', "answer(m.params && m.params.cursor ? { tools: TOOLS.slice(2) } : { tools: TOOLS.slice(0, 2), nextCursor: 'b' });"));

  // A clone on Windows, where git turns line endings into CRLF unless it is told not to.
  {
    const w = fresh();
    run('pack.mjs', w.in, '--root', w.root);
    const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.autocrlf=true', '-c', 'core.safecrlf=false', ...args], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    cpSync(resolve(tools, '..', '.gitattributes'), join(w.root, '.gitattributes'));
    git(w.root, 'init', '-q');
    git(w.root, 'add', '-A');
    const clone = join(w.root, '..', 'clone');
    git(w.root, 'checkout-index', '-a', `--prefix=${clone}/`);
    const c = run('check.mjs', '--root', clone);
    row('file: a clone made with core.autocrlf=true passes check untouched', c.code === 0 && !readFileSync(join(clone, 'index.json'), 'utf8').includes('\r'), `${c.code} ${c.err}${c.out}`);
    // And what somebody there commits is what they packed, CRLF of their own included.
    edit(join(w.in, 'README.md'), (t) => t.replaceAll('\n', '\r\n'));
    manifest(w.in, (m) => { m.version = '1.0.1'; });
    run('pack.mjs', w.in, '--root', clone);
    git(clone, 'init', '-q');
    git(clone, 'add', '-A');
    const back = join(w.root, '..', 'back');
    git(clone, 'checkout-index', '-a', `--prefix=${back}/`);
    const b = run('check.mjs', '--root', back);
    row('file: and what is committed from it passes too', b.code === 0 && existsSync(join(back, 'add-ons', 'notes', 'notes-1.0.1.tgz')), `${b.code} ${b.err}${b.out}`);
  }
}

/**
 * The template's window, opened in a browser as the app opens it: the app's
 * own policy and sandbox around it (contract board.addons, "the view"), and a
 * page that plays the board. A press on its button has to bring the answer.
 *
 * With no browser here the row isn't run, and says so. On GitHub, whose
 * computers have Chrome, that is a fault. CHROME names another one.
 */
async function windowRow() {
  const name = 'the template\'s window opens in a browser, and a press on its button brings the answer';
  const under = (...at) => [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, ...at));
  const places = process.env.CHROME ? [process.env.CHROME]
    : process.platform === 'darwin' ? ['Google Chrome', 'Chromium', 'Microsoft Edge'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
      : process.platform === 'win32' ? [...under('Google', 'Chrome', 'Application', 'chrome.exe'), ...under('Microsoft', 'Edge', 'Application', 'msedge.exe')]
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap((n) => (process.env.PATH ?? '').split(':').map((d) => join(d, n)));
  const browser = places.find((p) => existsSync(p));
  if (!browser) {
    if (process.env.CI) row(name, false, `no browser at ${places.slice(0, 4).join(', ')}`);
    else { notRun += 1; console.log(`NOT RUN: ${name}. There is no Chrome here. CHROME=<its path> names one.`); }
    return;
  }
  const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:">';
  // The page can't press inside the frame, so this does. It stands after the view's own script and hears each
  // message after it, so it needs no timer.
  const press = `<script>addEventListener('message', (e) => {
    if (e.data.type === 'init') { document.getElementById('text').value = 'world'; document.getElementById('send').click(); }
    if (e.data.type === 'result') parent.postMessage({ probe: document.getElementById('said').textContent }, '*'); });</script>`;
  const view = policy + readFileSync(join(template, 'view.html'), 'utf8') + press;
  const init = { orch: 1, type: 'init', api: 1, addon: { id: 'sample', name: 'Sample', version: '1.0.0' }, theme: 'dark', colors: { bg: '#010203' }, fonts: {}, floor: null, floors: [], agent: null, can: ['save'] };
  const page = `<!doctype html><meta charset="utf-8"><iframe sandbox="allow-scripts"></iframe><script>
    const frame = document.querySelector('iframe'), seen = [];
    addEventListener('message', ({ data: m }) => {
      seen.push(m.type === 'call' ? ['call', m.tool, m.arguments] : m.type === 'ready' ? ['ready', m.orch, m.api] : m);
      fetch('/seen', { method: 'POST', body: JSON.stringify(seen) });
      if (m.type === 'ready') frame.contentWindow.postMessage(${JSON.stringify(init)}, '*');
      if (m.type === 'call') frame.contentWindow.postMessage({ orch: 1, type: 'result', id: m.id, ok: true, content: [], structured: { said: 'Hello, ' + m.arguments.text } }, '*');
    });
    frame.srcdoc = ${JSON.stringify(view).replace(/</g, '\\u003c')};
  </script>`;
  const wanted = JSON.stringify([['ready', 1, 1], ['call', 'echo', { text: 'world' }], { probe: 'Hello, world' }]);
  // The page tells this process each thing it hears, so the row waits for the answer and not for a time.
  let seen = '';
  let done;
  const over = new Promise((resolve) => { done = resolve; });
  const server = createServer((q, a) => {
    if (q.method !== 'POST') { a.setHeader('content-type', 'text/html'); a.end(q.url === '/' ? page : ''); return; }
    let body = '';
    q.on('data', (d) => { body += d; }).on('end', () => { a.end(); if (body.length > seen.length) seen = body; if (seen.length >= wanted.length) done(); });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const home = join(scratch, 'browser');
  const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--use-mock-keychain', '--password-store=basic', `--user-data-dir=${home}`,
    // GitHub's Linux may refuse a browser its own sandbox. The page is this repository's.
    ...(process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : []), `http://127.0.0.1:${server.address().port}/`], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => { err = (err + d).slice(-400); });
  const left = new Promise((resolve) => { child.once('error', (e) => { err = e.message; resolve(); }); child.once('exit', resolve); });
  const limit = setTimeout(done, 30_000);
  await Promise.race([over, left]);
  clearTimeout(limit);
  child.kill('SIGKILL');
  await left;
  server.closeAllConnections();
  server.close();
  // Its helpers end a moment after it, and may still be writing.
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  row(name, seen === wanted, `${seen || 'nothing'} / ${err}`);
}

function gunzip(buffer) {
  return execFileSync(process.execPath, ['-e', 'const c=[];process.stdin.on("data",(d)=>c.push(d)).on("end",()=>process.stdout.write(require("node:zlib").gunzipSync(Buffer.concat(c))))'], { input: buffer, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
}

/** Write a tar header's checksum again after a field was changed. */
function resum(block) {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : block[i];
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
}

/** A well-formed archive of one file of `mb` megabytes. */
function packTgzLoose(mb) {
  return packTgz([{ name: 'a.js', data: Buffer.alloc(mb * 1024 * 1024, 0x61) }], 'a');
}

console.log(`\n${failed ? `FAIL: ${failed} of ${rows} rows` : `all green: ${rows} rows`}${notRun ? `, and ${notRun} NOT RUN` : ''}`);
process.exit(failed ? 1 : 0);
