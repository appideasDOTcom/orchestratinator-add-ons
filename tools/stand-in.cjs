// Sends a connector's requests to a stand-in for its service on this
// computer, so its tools can be tried with no account and no network.
//
//   node tools/call.mjs <folder> <tool> '<json arguments>' --stand-in <port>
//
// loads this file in front of the connector. A request the connector makes
// to https://api.example.com/v1/things?x=1 arrives at the stand-in as
//
//   http://127.0.0.1:<port>/https/api.example.com/v1/things?x=1
//
// with its method, headers and body as they were. The host it was meant for
// is the second part of the path, so a stand-in can also hold a connector to
// the hosts it names under `sites`.
//
// The connector itself is not changed and needs no switch for testing: what
// is tried is the file that ships. Only the global fetch is sent elsewhere,
// so a connector that uses node:https directly is not covered.
'use strict';

const port = Number(process.env.STAND_IN_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('STAND_IN_PORT is not a port.');
const real = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const asked = new URL(input instanceof Request ? input.url : String(input));
  const to = `http://127.0.0.1:${port}/${asked.protocol.slice(0, -1)}/${asked.host}${asked.pathname}${asked.search}`;
  return real(input instanceof Request ? new Request(to, input) : to, init);
};
