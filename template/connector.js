// The Sample add-on's connector: a small program that gives agents four tools.
//
// It speaks MCP over stdin and stdout, one JSON-RPC message a line, and uses
// nothing but Node itself: no packages, no second file. Orchestratinator
// starts it as
//
//   node --permission --allow-fs-read=<this folder> --disallow-code-generation-from-strings connector.js
//
// so it can read its own folder and reach the network, and nothing else: no
// other file, no writing, no other program. Its environment holds only what
// addon.json's server.mcp_config.env names. Two copies may run at once (a
// desk's, and one for the check and the view), and either may be ended and
// started again between two calls, so it keeps nothing in memory from one
// call to the next.
//
// The limits to keep to:
//   - answer initialize within 5 seconds;
//   - a tool answers within 30 seconds, and the check within 10;
//   - a result is text an agent reads: keep it under about 20 KB;
//   - write times in UTC: the connector is not told the person's time zone;
//   - there is no proxy setting, and none can be added.
'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Its own id and version, for initialize below. Read from the manifest, so
// that raising the version there is enough.
const { id, version } = JSON.parse(readFileSync(join(__dirname, 'addon.json'), 'utf8'));

const GREETING = process.env.SAMPLE_GREETING || 'Hello';
// A setting marked sensitive. Never write it to stderr or return it from a tool.
const KEY = process.env.SAMPLE_KEY || '';

// The one host this connector talks to. It is also in addon.json's `sites`,
// which is what people are shown before they add it.
//
// If your service's host is a setting (a person types their own address),
// hold what they typed to the hosts under `sites` before you use it, and
// refuse anything else without sending a request. Otherwise a mistyped or
// pasted address gets the person's key.
const HOST = 'example.com';

// The names here are the ones addon.json lists in server.tools. The two
// lists must be equal, or Orchestratinator gives the connector to no desk.
// A person sees a tool's name and its arguments when an agent asks to use
// it, so name both in plain words.
const TOOLS = [
  {
    name: 'echo',
    description: 'Return the given text after the greeting.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'The text to return.' } }, required: ['text'] },
  },
  {
    name: 'whoami',
    description: 'Say whether a key is set. Never returns the key.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'page_title',
    description: 'Fetch a page at example.com and return its title.',
    inputSchema: { type: 'object', properties: { page: { type: 'string', description: 'The page\'s name, such as about. Leave it out for the front page.' } } },
  },
  {
    name: 'check',
    description: 'Say whether the add-on can reach its service with its settings.',
    inputSchema: { type: 'object', properties: {} },
  },
];

// A result is always text, since that is what an agent reads. `structured`
// goes beside it when the view reads the same tool.
const result = (text, structured) => ({ content: [{ type: 'text', text }], ...(structured ? { structuredContent: structured } : {}) });
// A failure is plain words: the agent reads exactly these.
const failure = (text) => ({ content: [{ type: 'text', text }], isError: true });

// One request to the service, cut off after `ms`. It gives the answer's
// status and text, or null when nothing answered in time.
async function ask(path, ms) {
  try {
    const response = await fetch(`https://${HOST}${path}`, {
      // A real service wants a key here. Send it in a header, never in the address.
      headers: { Accept: 'text/html' },
      // Never follow a redirect with a key: it would carry the key to
      // wherever the redirect points.
      redirect: 'manual',
      signal: AbortSignal.timeout(ms),
    });
    return { status: response.status, text: await response.text() };
  } catch {
    return null;
  }
}

// A name or an id from outside, made safe to put into an address, or null.
// encodeURIComponent takes care of "/", "?" and "#", but leaves "." and ".."
// as they are, and those climb to another address of the service.
function segment(text) {
  return typeof text === 'string' && text !== '' && text !== '.' && text !== '..' ? encodeURIComponent(text) : null;
}

// A tool may answer at once or return a promise. Either way its answer is
// sent under the id of the call that asked.
async function call(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  // An argument the tool does not have is refused, not dropped: with it
  // dropped, a misspelt one changes what the call does and nobody is told.
  const takes = Object.keys(tool.inputSchema.properties);
  const unknown = Object.keys(args).find((a) => !takes.includes(a));
  if (unknown !== undefined) return failure(`${name} has no argument "${unknown.slice(0, 80)}". It takes ${takes.join(', ') || 'none'}.`);

  if (name === 'echo') {
    if (typeof args.text !== 'string') return failure('echo needs text.');
    const said = `${GREETING}, ${args.text}`;
    return result(said, { said });
  }
  if (name === 'whoami') return result(KEY ? 'A key is set.' : 'No key is set.', { key_set: KEY !== '' });
  if (name === 'page_title') {
    // A tool that waits on the service. Say a failure in words an agent can
    // act on, and never put a setting in them.
    const path = args.page === undefined ? '' : segment(args.page);
    if (path === null) return failure('page is the name of one page, such as about.');
    const page = await ask(`/${path}`, 20000);
    if (!page) return failure(`Could not reach ${HOST}.`);
    if (page.status !== 200) return failure(`${HOST} answered ${page.status}.`);
    const title = /<title>([^<]{1,200})<\/title>/i.exec(page.text);
    return title ? result(title[1].trim()) : failure(`That page at ${HOST} has no title.`);
  }
  if (name === 'check') {
    // The check tool: no arguments, one line of text, and a status the board
    // draws. Make one small request, then answer:
    //   refused, naming the setting to fix, when the service said no (a
    //     wrong or expired key), or when you can see a value cannot be right;
    //   unreachable, naming the host, when nothing answered, the name did
    //     not resolve, or the service is limiting requests or failing;
    //   ok otherwise.
    // This sample has no service that knows its key, so two values stand in
    // for one that does: "bad" is refused and "down" is unreachable.
    if (KEY === 'bad') return result('The key was refused.', { status: 'refused', field: 'key' });
    if (KEY === 'down') return result(`${HOST} did not answer.`, { status: 'unreachable', host: HOST });
    const page = await ask('/', 8000);
    if (!page || page.status >= 500 || page.status === 429) return result(`${HOST} did not answer.`, { status: 'unreachable', host: HOST });
    return result('Connected.', { status: 'ok' });
  }
  return null;
}

// The versions of the protocol this connector knows, newest first.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

function receive(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  // No id: a notification (notifications/initialized). Nothing is answered.
  if (!m || m.id === undefined) return;
  const answer = (value) => send({ jsonrpc: '2.0', id: m.id, result: value });
  const refuse = (code, message) => send({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') {
    // Answer with the version asked for when it is one you know, else your newest.
    const asked = m.params && m.params.protocolVersion;
    answer({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: id, version } });
  } else if (m.method === 'ping') {
    answer({});
  } else if (m.method === 'tools/list') {
    answer({ tools: TOOLS });
  } else if (m.method === 'tools/call') {
    const params = m.params || {};
    // Several calls can be open at once. Each is answered when it is done,
    // by its own id, so a slow one does not hold up the rest.
    call(params.name, params.arguments || {}).then(
      (out) => (out ? answer(out) : refuse(-32602, `Unknown tool: ${params.name}`)),
      // A fault of the connector's own. Say so, and nothing that could hold a setting.
      () => answer(failure('The add-on hit a fault of its own.')),
    );
  } else {
    // A request it does not know gets an error, not silence.
    refuse(-32601, `Method not found: ${m.method}`);
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (line) receive(line);
  }
});
// It ends when its input closes, and when it is asked to.
process.stdin.on('end', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
