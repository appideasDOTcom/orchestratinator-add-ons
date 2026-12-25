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

import { packTgz, unpackTgz } from './tar.mjs';

const tools = dirname(fileURLToPath(import.meta.url));
const template = resolve(tools, '..', 'template');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'addon-tools-test-')));
let failed = 0;
let rows = 0;

function row(name, ok, seen) {
  rows += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     saw: ${String(seen).trim().slice(0, 600)}`}`);
}

const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));
const manifest = (dir, change) => edit(join(dir, 'addon.json'), (text) => { const m = JSON.parse(text); change(m); return `${JSON.stringify(m, null, 2)}\n`; });

let n = 0;
/** A new place to work: a copy of the template to change, and an empty list. */
function fresh() {
  const at = join(scratch, String(++n));
  mkdirSync(join(at, 'root'), { recursive: true });
  cpSync(template, join(at, 'in'), { recursive: true });
  // The template's author is a placeholder the list refuses: every row but its own starts from a finished copy.
  manifest(join(at, 'in'), (m) => { m.author = { name: 'Test Author' }; });
  return { in: join(at, 'in'), root: join(at, 'root'), addon: join(at, 'root', 'add-ons', 'sample') };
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
    row('the template, with an author, passes validate, and is told no tool was called', v.code === 0 && v.out.includes('4 tools, a view') && v.out.includes('No tool was called.'), `${v.code} ${v.err}${v.out}`);
    const untouched = run('validate.mjs', template);
    row('the template as it is copied is refused for its author alone', untouched.code === 1 && untouched.err.trim() === 'author.name is still the template\'s "Your name".', `${untouched.code} ${untouched.err}${untouched.out}`);
    const p = run('pack.mjs', w.in, '--root', w.root);
    row('pack writes the folder, the archive, release.json and the index', p.code === 0
      && ['addon.json', 'connector.js', 'view.html', 'icon.svg', 'LICENSE', 'README.md', 'release.json', 'sample-1.0.0.tgz'].every((f) => existsSync(join(w.addon, f)))
      && readdirSync(w.addon).length === 8 && existsSync(join(w.root, 'index.json')), `${p.code} ${p.err}${p.out}`);
    const c = run('check.mjs', '--root', w.root);
    row('check passes what pack wrote', c.code === 0 && c.out.includes('1 add-on.'), `${c.code} ${c.err}${c.out}`);
    const index = JSON.parse(readFileSync(join(w.root, 'index.json'), 'utf8'));
    const m = JSON.parse(readFileSync(join(w.in, 'addon.json'), 'utf8'));
    const e = index.addons[0];
    const release = JSON.parse(readFileSync(join(w.addon, 'release.json'), 'utf8'));
    row('the index line holds the add-on\'s own addon.json whole, its icon, and what fetches its archive', index.index === 1 && index.addons.length === 1
      && Object.keys(e).join() === 'manifest,icon,path,archive,size,sha256' && JSON.stringify(e.manifest) === JSON.stringify(m)
      && e.icon === readFileSync(join(w.in, 'icon.svg'), 'utf8') && e.path === 'add-ons/sample'
      && e.archive === release.archive && e.size === release.size && e.sha256 === release.sha256, JSON.stringify(e));
    const again = run('pack.mjs', w.in, '--root', w.root);
    row('packing the same files again changes nothing', again.code === 0 && again.out.includes('already holds 1.0.0'), `${again.code} ${again.err}${again.out}`);
    const { folder, files } = unpackTgz(readFileSync(join(w.addon, 'sample-1.0.0.tgz')));
    row('the archive holds the six files in a folder named the id, and nothing else', folder === 'sample' && files.map((f) => f.name).join() === 'LICENSE,README.md,addon.json,connector.js,icon.svg,view.html'
      && files.every((f) => f.data.equals(readFileSync(join(w.in, f.name)))), `${folder}: ${files.map((f) => f.name).join()}`);
    // What a person does with it: the system's own tar, into an empty folder.
    const out = join(scratch, 'unpacked');
    mkdirSync(out);
    let made = '';
    try { execFileSync('tar', ['-xzf', join(w.addon, 'sample-1.0.0.tgz'), '-C', out], { windowsHide: true }); made = readdirSync(out).join(); } catch (e2) { made = `tar: ${e2.message}`; }
    row('the system\'s own tar unpacks it to one folder that validates', made === 'sample' && readdirSync(join(out, 'sample')).length === 6 && run('validate.mjs', join(out, 'sample')).code === 0, made);

    // A version only goes up, and a listed version is never other bytes.
    edit(join(w.in, 'README.md'), (t) => `${t}\nMore.\n`);
    const same = run('pack.mjs', w.in, '--root', w.root);
    row('the same version with other files is refused', same.code === 1 && same.err.includes('is already in add-ons/ with other files.') && same.err.includes('--again'), `${same.code} ${same.err}${same.out}`);
    const over = run('pack.mjs', w.in, '--root', w.root, '--again');
    row('and --again packs over an author\'s own earlier pack', over.code === 0 && unpackTgz(readFileSync(join(w.addon, 'sample-1.0.0.tgz'))).files.find((f) => f.name === 'README.md').data.toString().endsWith('More.\n')
      && run('check.mjs', '--root', w.root).code === 0, `${over.code} ${over.err}${over.out}`);
    manifest(w.in, (x) => { x.version = '0.9.0'; });
    const older = run('pack.mjs', w.in, '--root', w.root);
    row('an older version is refused', older.code === 1 && older.err.includes('is older'), `${older.code} ${older.err}${older.out}`);
    manifest(w.in, (x) => { x.version = '1.1.0'; });
    const newer = run('pack.mjs', w.in, '--root', w.root);
    row('a later version replaces the folder, old archive and all', newer.code === 0 && existsSync(join(w.addon, 'sample-1.1.0.tgz')) && !existsSync(join(w.addon, 'sample-1.0.0.tgz'))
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
  refused('a manifest fault is said as the app says it', (d) => manifest(d, (m) => { m.id = 'Sample'; }), 'id is not lower case letters');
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
  refused('a connector that reads a file outside its folder', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nrequire('node:fs').readFileSync(require('node:os').homedir() + '/.gitconfig');")), 'connector.js ended with code 1 before it had answered. It said:');
  refused('a connector that starts another program', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nrequire('node:child_process').execFileSync('/bin/echo', ['x']);")), 'connector.js ended with code 1 before it had answered. It said:');
  refused('a connector that writes words to stdout', (d) => edit(join(d, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nconsole.log('starting');")), 'connector.js wrote a line to stdout that is not JSON');
  refused('a connector that stays after stdin closes', (d) => edit(join(d, 'connector.js'), (t) => t.replace("process.stdin.on('end', () => process.exit(0));", 'setInterval(() => {}, 1000);')), 'connector.js did not end within 3 seconds of stdin closing.');
  refused('a connector that does not answer', (d) => edit(join(d, 'connector.js'), (t) => t.replace("if (m.method === 'initialize') {", "if (m.method === 'initialize') { return;")), 'connector.js did not answer initialize within 5 seconds.');
  {
    // What a connector is started with: only what its manifest names.
    const w = fresh();
    edit(join(w.in, 'connector.js'), (t) => t.replace("'use strict';", "'use strict';\nprocess.stderr.write('ENV ' + Object.keys(process.env).sort().join(',') + '\\n'); process.exit(3);"));
    const r = spawnSync(process.execPath, [join(tools, 'validate.mjs'), w.in], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ADDON_TEST_SECRET: 'not-for-a-connector' } });
    const names = /ENV ([A-Za-z0-9_,]*)/.exec(r.stderr)?.[1].split(',').filter((k) => k !== 'SystemRoot' && k !== '__CF_USER_TEXT_ENCODING').join();
    row('a connector is given only the environment its manifest names', r.status === 1 && names === 'SAMPLE_GREETING,SAMPLE_KEY', `${r.status} ${r.stderr}`);
  }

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
    say({ featured: ['sample'] });
    const p = run('pack.mjs', w.in, '--root', w.root);
    row('an id in featured.json has featured: true on its line, and another has no such field', p.code === 0 && lines() === 'sample true featured,second absent sha256' && check().code === 0, `${p.code} ${p.err} ${lines()}`);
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
      ['an id in featured.json that is not in the list', { featured: ['sample', 'gone'] }, 'featured.json names "gone", which is not in add-ons/.', 'true featured'],
      ['an id in it twice', { featured: ['sample', 'sample'] }, 'featured.json names "sample" twice.', 'true featured'],
      ['a featured.json that is not a list of ids', { featured: [{ id: 'sample' }] }, 'featured.json is not { "featured": [ids] }.', 'absent sha256'],
      ['a featured.json that is not JSON', '{', 'featured.json is not { "featured": [ids] }.', 'absent sha256'],
    ]) {
      say(value);
      const b = build(); const c = check();
      row(`${name} is a fault in check, and the index is built past it`, c.code === 1 && c.err.trim() === words && b.code === 0 && lines() === `sample ${what},second absent sha256`, `${c.code} ${c.err}${c.out} / ${b.code} ${b.err}${b.out} ${lines()}`);
    }
  }

  // What check catches in a list that was changed after it was packed.
  caught('a file in the folder that is not the archive\'s', (w) => edit(join(w.addon, 'connector.js'), (t) => `${t}\n// later\n`), 'connector.js in the folder is not the connector.js in the archive.');
  caught('an archive that is not the one release.json pins', (w) => {
    const files = unpackTgz(readFileSync(join(w.addon, 'sample-1.0.0.tgz'))).files.map((f) => (f.name === 'connector.js' ? { name: f.name, data: Buffer.concat([f.data, Buffer.from('\n// later\n')]) } : f));
    writeFileSync(join(w.addon, 'sample-1.0.0.tgz'), packTgz(files, 'sample'));
  }, 'sample-1.0.0.tgz does not have the sha256 release.json gives.');
  caught('a file beside the release', (w) => writeFileSync(join(w.addon, 'extra.js'), '1\n'), 'extra.js is in the folder and is not part of the release.');
  caught('a file missing from the folder', (w) => rmSync(join(w.addon, 'view.html')), 'view.html is in the archive and not in the folder.');
  caught('release.json changed by hand', (w) => edit(join(w.addon, 'release.json'), (t) => t.replace('">=0.20.0"', '">=0.19.0"')), 'release.json is not what tools/pack.mjs writes for this archive.');
  caught('no archive', (w) => rmSync(join(w.addon, 'sample-1.0.0.tgz')), 'the archive release.json names, "sample-1.0.0.tgz", is not there.');
  caught('the index changed by hand', (w) => edit(join(w.root, 'index.json'), (t) => t.replace('"name": "Sample"', '"name": "Jira"')), 'index.json is not what the archives and featured.json say.');
  caught('an archive that unpacks to a folder under another name', (w) => {
    const archive = packTgz(unpackTgz(readFileSync(join(w.addon, 'sample-1.0.0.tgz'))).files, 'other');
    writeFileSync(join(w.addon, 'sample-1.0.0.tgz'), archive);
    edit(join(w.addon, 'release.json'), (t) => { const r = JSON.parse(t); r.size = archive.length; r.sha256 = createHash('sha256').update(archive).digest('hex'); return `${JSON.stringify(r, null, 2)}\n`; });
    run('build-index.mjs', '--root', w.root);
  }, 'the archive unpacks to a folder named other, and its addon.json says id "sample".');
  caught('a folder under another id', (w) => cpSync(w.addon, join(w.root, 'add-ons', 'other'), { recursive: true }), 'add-ons/other: the archive\'s addon.json says id "sample", and the folder is other.');

  // What a pull request may be (check --base), in a repository made here.
  {
    const w = fresh();
    const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: w.root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const commit = (words) => { git('add', '-A'); git('commit', '-q', '-m', words); };
    const based = () => run('check.mjs', '--root', w.root, '--base', 'main');
    git('init', '-q', '-b', 'main');
    mkdirSync(join(w.root, 'tools'));
    writeFileSync(join(w.root, 'tools', 'a.mjs'), '1\n');
    run('build-index.mjs', '--root', w.root);
    commit('empty list');
    git('checkout', '-q', '-b', 'first');
    run('pack.mjs', w.in, '--root', w.root);
    commit('sample 1.0.0');
    const first = based();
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
    commit('sample 1.0.0 again');
    const same = based();
    row('the same version with other bytes is refused', same.code === 1 && same.err.includes('add-ons/sample: 1.0.0 is already listed with other files.'), `${same.code} ${same.err}${same.out}`);
    manifest(w.in, (m) => { m.version = '0.9.0'; });
    rmSync(w.addon, { recursive: true });
    run('pack.mjs', w.in, '--root', w.root);
    commit('sample 0.9.0');
    const older = based();
    row('an older version is refused', older.code === 1 && older.err.includes('add-ons/sample: 1.0.0 is listed, and 0.9.0 is older.'), `${older.code} ${older.err}${older.out}`);
    manifest(w.in, (m) => { m.version = '1.0.1'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('sample 1.0.1');
    const later = based();
    row('a later version passes', later.code === 0, `${later.code} ${later.err}${later.out}`);
    manifest(w.in, (m) => { m.id = 'second'; m.name = 'Second'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('and a second add-on');
    const two = based();
    row('a pull request that leaves featured.json alone is told nothing of it', !two.err.includes('featured.json'), two.err);
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-b', 'third');
    writeFileSync(join(w.root, 'featured.json'), '{ "featured": ["sample"] }\n');
    run('build-index.mjs', '--root', w.root);
    commit('and featured');
    const own = based();
    row('one that changes featured.json and index.json alone passes: it is the owner\'s, and is seen for what it is', own.code === 0, `${own.code} ${own.err}${own.out}`);
    const plain = run('check.mjs', '--root', w.root);
    row('and the same change passes the check that runs on the main branch', plain.code === 0, `${plain.code} ${plain.err}${plain.out}`);
    writeFileSync(join(w.root, 'featured.json'), '{ "featured": ["second"] }\n');
    manifest(w.in, (m) => { m.id = 'second'; m.name = 'Second'; });
    run('pack.mjs', w.in, '--root', w.root);
    commit('an add-on that features itself');
    const itself = based();
    row('one that brings an add-on and features it is refused', itself.code === 1 && itself.err.trim() === "This changes an add-on and also featured.json. A submission changes one add-on's folder and index.json.", `${itself.code} ${itself.err}${itself.out}`);
    row('two add-ons in one pull request are refused', two.code === 1 && two.err.includes('This changes 2 add-ons (sample, second). One a pull request.'), `${two.code} ${two.err}${two.out}`);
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
    symlinkSync('/etc/hosts', join(made, 'in', 'link.js'));
    const tar = (out, ...names) => { execFileSync('tar', ['--format', 'ustar', '-czf', out, '-C', join(made, 'in'), ...names], { windowsHide: true, env: { ...process.env, COPYFILE_DISABLE: '1' } }); return readFileSync(out); };
    unpack('an archive with a folder in it', tar(join(made, 'd.tgz'), 'sub'), 'is not a plain file');
    unpack('an archive with a link in it', tar(join(made, 'l.tgz'), 'link.js'), 'is not a plain file');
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
    const twice = gunzip(good);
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
    row('call refuses a tool the manifest does not name, and lists the ones it does', r.code === 2 && r.err.trim() === 'Sample has no tool "nope". Its tools: echo, whoami, page_title, check.', saw(r));
    r = call('echo', '--set', 'key=k', '--set', 'colour=red');
    row('call refuses a setting the manifest does not have', r.code === 2 && r.err.trim() === 'Sample has no setting "colour". Its settings: greeting, key.', saw(r));
    r = call('echo', '{"text"', '--set', 'key=k');
    row('call refuses arguments that are not a JSON object', r.code === 2 && r.err.includes('The arguments must be a JSON object'), saw(r));
    const far = fresh();
    manifest(far.in, (m) => { m.sites = ['example.com']; m.server = { type: 'remote', url: 'https://mcp.example.com/mcp', tools: ['findIssue'] }; delete m.user_config; });
    r = run('call.mjs', far.in, 'findIssue');
    row('call says it cannot sign in, for an add-on whose service hosts its tools', r.code === 2 && r.err.trim() === "Sample's tools are at mcp.example.com, and this tool cannot sign in to it. Add the folder in Orchestratinator to try one.", saw(r));
    r = run('call.mjs', w.in);
    row('call with no tool says how it is used', r.code === 2 && r.err.startsWith('Usage: node tools/call.mjs <folder> <tool>'), saw(r));

    const say = (dir, body) => edit(join(dir, 'connector.js'), (t) => t.replace("if (name === 'whoami') return", `if (name === 'whoami') { ${body} }\n  if (name === 'never') return`));
    const env = fresh();
    // Windows needs SystemRoot to start anything, and macOS adds a name of its own (__CF_...) to every program.
    say(env.in, "return result(Object.keys(process.env).filter((k) => k !== 'SystemRoot' && !k.startsWith('__CF')).sort().join(','));");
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
    say(loud.in, "process.stderr.write('sample: something to read\\n'); return result('ok');");
    r = run('call.mjs', loud.in, 'whoami', '--set', 'key=k');
    row('what the connector writes to stderr is shown, apart from the result', r.code === 0 && r.out === 'ok\n' && r.err === 'connector.js wrote to stderr:\nsample: something to read\n', saw(r));

    const near = fresh();
    say(near.in, "return fetch('http://localhost:8123/').then(() => result('reached'), (err) => result(String(err.cause?.code)));");
    r = run('call.mjs', near.in, 'whoami', '--set', 'key=k');
    row('and it can\'t connect to the computer it runs on', r.code === 0 && r.out === 'ERR_IP_BLOCKED\n', saw(r));

    // A stand-in for the service, on this computer. It records what it was
    // asked for and answers a page with a title of its own.
    const asked = [];
    const standIn = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.end('<html><head><title>A stand-in</title></head></html>'); });
    await new Promise((listening) => { standIn.listen(0, '127.0.0.1', listening); });
    const live = await runLive('call.mjs', w.in, 'page_title', '--set', 'key=k', '--stand-in', String(standIn.address().port));
    await new Promise((closed) => { standIn.close(closed); });
    row('--stand-in sends the connector\'s request to this computer, under the host it was meant for', live.code === 0 && live.out === 'A stand-in\n' && asked.join() === 'GET /https/example.com/', `${saw(live)} asked: ${asked.join()}`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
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

console.log(failed ? `\nFAIL: ${failed} of ${rows} rows` : `\nall green: ${rows} rows`);
process.exit(failed ? 1 : 0);
