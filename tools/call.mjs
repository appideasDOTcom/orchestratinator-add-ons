#!/usr/bin/env node
/**
 * Call one tool of an add-on's connector and print what an agent would read.
 *
 *   node tools/call.mjs <folder> <tool> ['<json arguments>'] [--set key=value ...] [--set-env key=NAME ...]
 *
 * The connector is started the way Orchestratinator starts it: Node's
 * permission flags, a folder of its own holding only the add-on's files, and
 * only the environment the manifest names, filled from --set (and from each
 * setting's default). Unlike validate, this does call the tool, so whatever
 * the tool does to its service really happens.
 *
 *   --set key=value   A setting, by its key in addon.json's user_config.
 *   --set-env key=NAME  The same, its value read from your environment
 *                     variable NAME. For a real key: other programs on the
 *                     computer can read a running command's own words.
 *   --wait seconds    How long to wait for the answer. 30 when left out, and
 *                     10 for the check tool: the limits the app keeps.
 *   --stand-in port   Send the connector's requests to a stand-in for its
 *                     service on this computer. See tools/stand-in.cjs.
 *
 * Ends with 0 when the tool answered, 1 when it answered isError, did not
 * answer or could not be started, and 2 when this was not asked rightly.
 */

import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { needsOf, validateManifest } from './addon-manifest.mjs';
import { ANSWER_MS, LONG, PROTOCOL, inOwnFolder, linesOf, manifestOf, needNode, readFolder, startOf } from './addon.mjs';

const USAGE = 'Usage: node tools/call.mjs <folder> <tool> [\'<json arguments>\'] [--set key=value ...] [--set-env key=NAME ...] [--wait seconds] [--stand-in port]';

/** Say what was asked wrongly and end with 2. */
function misuse(words) {
  console.error(words);
  process.exit(2);
}

const given = { values: {}, wait: null, standIn: null };
const plain = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--set' || a === '--set-env' || a === '--wait' || a === '--stand-in') {
    const value = argv[++i];
    if (value === undefined) misuse(`${a} needs a value.\n${USAGE}`);
    if (a === '--set') {
      const at = value.indexOf('=');
      if (at < 1) misuse(`--set takes key=value, and "${value}" has no key.`);
      given.values[value.slice(0, at)] = value.slice(at + 1);
    } else if (a === '--set-env') {
      const at = value.indexOf('=');
      const name = value.slice(at + 1);
      // What was given is not repeated here: it may be the key itself, given the wrong way round.
      if (at < 1 || !name) misuse('--set-env takes key=NAME, the name of an environment variable.');
      if (process.env[name] === undefined) misuse(`--set-env ${value.slice(0, at)} names an environment variable that is not set.`);
      given.values[value.slice(0, at)] = process.env[name];
    } else if (a === '--wait') {
      given.wait = Number(value);
      if (!Number.isFinite(given.wait) || given.wait <= 0) misuse('--wait takes a number of seconds.');
    } else {
      given.standIn = Number(value);
      if (!Number.isInteger(given.standIn) || given.standIn < 1 || given.standIn > 65535) misuse('--stand-in takes a port.');
    }
  } else if (a.startsWith('--')) {
    misuse(`${a} is not an option.\n${USAGE}`);
  } else {
    plain.push(a);
  }
}
if (plain.length < 2 || plain.length > 3) misuse(USAGE);
const [folder, tool, json = '{}'] = plain;

needNode();
const read = readFolder(resolve(folder));
if (read.fault) misuse(read.fault);
const parsed = manifestOf(read.files.get('addon.json'));
if (parsed.fault) misuse(parsed.fault);
const checked = validateManifest(parsed.raw);
if (!checked.ok) misuse(`${checked.fault}\nnode tools/validate.mjs says everything that is wrong with a folder.`);
const m = checked.manifest;
if (!m.server) misuse(`${m.name} has no connector, so it has no tools.`);
if (m.server.type === 'remote') misuse(`${m.name}'s tools are at ${new URL(m.server.url).hostname}, and this tool cannot sign in to it. Add the folder in Orchestratinator to try one.`);
if (!read.files.has(m.server.entry_point)) misuse(`The connector, ${m.server.entry_point}, is not in the folder.`);
if (!m.server.tools.includes(tool)) misuse(`${m.name} has no tool "${tool}". Its tools: ${m.server.tools.join(', ')}.`);

let args = null;
try { args = JSON.parse(json); } catch { /* said below */ }
if (args === null || typeof args !== 'object' || Array.isArray(args)) misuse(`The arguments must be a JSON object, like '{"text":"hello"}'. This is not one: ${json.slice(0, 200)}`);

// Each --set as the kind of value its setting holds.
const settings = m.user_config ?? {};
const values = {};
for (const [key, text] of Object.entries(given.values)) {
  const s = settings[key];
  if (!s) misuse(`${m.name} has no setting "${key}". Its settings: ${Object.keys(settings).join(', ') || 'none'}.`);
  if (s.options && !s.options.includes(text)) misuse(`The setting "${key}" is one of: ${s.options.join(', ')}.`);
  if (s.type === 'number') {
    if (text.trim() === '' || !Number.isFinite(Number(text))) misuse(`The setting "${key}" is a number.`);
    values[key] = Number(text);
  } else if (s.type === 'boolean') {
    if (text !== 'true' && text !== 'false') misuse(`The setting "${key}" is true or false.`);
    values[key] = text === 'true';
  } else {
    if ([...text].length > 500) misuse(`The setting "${key}" is longer than 500 characters, the most Orchestratinator takes.`);
    values[key] = text;
  }
}
const missing = needsOf(m, Object.keys(values).filter((key) => values[key] !== ''));
if (missing) misuse(`The setting "${missing}" is required, and Orchestratinator does not start a connector until it is filled. Give it with --set ${missing}=...`);

const waitMs = (given.wait ?? (tool === m.server.check_tool ? 10 : 30)) * 1000;
const entry = m.server.entry_point;

/** Start the connector, call the tool once, and give { result } or { fault }, with what it wrote to stderr. */
function callOnce(dir) {
  // The stand-in is loaded in front of the connector, which is itself unchanged.
  const shim = join(dirname(fileURLToPath(import.meta.url)), 'stand-in.cjs');
  const start = startOf(m, dir, values, given.standIn === null ? null : [`--allow-fs-read=${shim}`, '--require', shim]);
  if (given.standIn !== null) start.env.STAND_IN_PORT = String(given.standIn);
  return new Promise((done) => {
    let said = '';
    let over = false;
    let child = null;
    const waits = new Map();
    let nextId = 0;
    const finish = (out) => {
      if (over) return;
      over = true;
      for (const w of waits.values()) clearTimeout(w.timer);
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      child?.stdout?.destroy();
      done({ ...out, said: said.trim() });
    };
    try {
      child = spawn(process.execPath, start.args, { cwd: dirname(dir), env: start.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      finish({ fault: `${entry} could not be started: ${e.message}` });
      return;
    }
    child.on('error', (e) => finish({ fault: `${entry} could not be started: ${e.message}` }));
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => { said = (said + d).slice(-4000); });
    child.on('exit', (code) => finish({ fault: `${entry} ended${code === null ? '' : ` with code ${code}`} before it had answered.` }));
    linesOf(child.stdout, (line) => {
      if (over) return;
      let message;
      try { message = JSON.parse(line); } catch { finish({ fault: `${entry} wrote a line to stdout that is not JSON; stdout carries only its answers.` }); return; }
      const w = waits.get(message?.id);
      if (!w) return;
      waits.delete(message.id);
      clearTimeout(w.timer);
      w.resolve(message);
    }, () => finish({ fault: `${entry} ${LONG}` }));
    const request = (method, params, ms) => new Promise((res) => {
      const id = ++nextId;
      const timer = setTimeout(() => finish({ fault: `${entry} did not answer ${method === 'tools/call' ? tool : method} within ${ms / 1000} seconds.` }), ms);
      waits.set(id, { resolve: res, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
    });
    (async () => {
      const init = await request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'orchestratinator', version: '1' } }, ANSWER_MS);
      if (!init.result) { finish({ fault: `${entry} answered initialize with an error.` }); return; }
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const answer = await request('tools/call', { name: tool, arguments: args }, waitMs);
      if (answer.error) finish({ fault: `${entry} refused the call: ${String(answer.error.message).slice(0, 400)}` });
      else finish({ result: answer.result });
    })();
  });
}

const out = await inOwnFolder(read.files, callOnce);
if (out.said) console.error(`${entry} wrote to stderr:\n${out.said}`);
if (out.fault) {
  console.error(out.fault);
  process.exit(1);
}
const content = Array.isArray(out.result?.content) ? out.result.content : [];
if (!content.length) console.error('The tool answered with no content. An agent reads text content, so every result needs some.');
for (const part of content) console.log(part?.type === 'text' ? String(part.text) : `[${part?.type}: not text, so an agent's page may not show it]`);
if (out.result?.structuredContent !== undefined) console.log(`structuredContent: ${JSON.stringify(out.result.structuredContent)}`);
if (out.result?.isError) {
  console.error('The tool answered isError: an agent reads the words above as a failure.');
}
// Not process.exit, which ends before a long result has gone down a pipe.
process.exitCode = content.length && !out.result.isError ? 0 : 1;
