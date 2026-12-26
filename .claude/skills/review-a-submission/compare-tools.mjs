// Compares a sign-in add-on's manifest with the service's own list of tools.
//   node compare-tools.mjs <addon.json> <tools-list.json> [--all]
// The list is the service's saved answer to `tools/list`. Ask the author for it.
// It only reads the two files. --all also prints every tool with its arguments.
import { readFileSync } from 'node:fs';

const [manifestFile, listFile, all] = process.argv.slice(2);
if (!manifestFile || !listFile) {
  console.error('Usage: node compare-tools.mjs <addon.json> <tools-list.json> [--all]');
  process.exit(2);
}
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

// The list can sit at any depth: a bare array, { tools }, or a whole reply.
function findTools(value) {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value) && value[0]?.name && value[0]?.inputSchema) return value;
  for (const inner of Object.values(value)) {
    const found = findTools(inner);
    if (found) return found;
  }
  return null;
}

const { server } = read(manifestFile);
const list = findTools(read(listFile));
if (!list) {
  console.error('No list of tools in ' + listFile);
  process.exit(2);
}
const service = new Map(list.map((tool) => [tool.name, tool]));
const args = (name) => Object.keys(service.get(name)?.inputSchema?.properties ?? {});
const everyday = new Map((server.everyday ?? []).map((entry) =>
  typeof entry === 'string' ? [entry, []] : [entry.tool, entry.unless ?? []]));
const named = server.tools ?? [...service.keys()];

const faults = {
  'In the manifest, not at the service': [...new Set([...named, ...everyday.keys()])].filter((name) => !service.has(name)),
  'In everyday, not in tools': [...everyday.keys()].filter((name) => !named.includes(name)),
  'In unless, not an argument': [...everyday].flatMap(([name, unless]) => service.has(name)
    ? unless.filter((arg) => !args(name).includes(arg)).map((arg) => name + '.' + arg) : []),
};
console.log(`Service ${service.size}, manifest ${named.length}, everyday ${everyday.size}`);
for (const [what, names] of Object.entries(faults)) console.log(what + ': ' + (names.length ? JSON.stringify(names) : 'none'));
console.log('At the service, not in the manifest: ' + JSON.stringify([...service.keys()].filter((name) => !named.includes(name))));

if (all === '--all') {
  for (const [name, tool] of service) {
    const how = everyday.has(name) ? 'runs unasked, unless ' + JSON.stringify(everyday.get(name)) : named.includes(name) ? 'asks' : 'not given';
    console.log('\n' + JSON.stringify(name) + ': ' + how + '\n  ' + JSON.stringify(tool.description ?? ''));
    for (const arg of args(name)) console.log('  - ' + JSON.stringify(arg) + ' ' + JSON.stringify(tool.inputSchema.properties[arg]));
  }
}
process.exit(Object.values(faults).some((names) => names.length) ? 1 : 0);
