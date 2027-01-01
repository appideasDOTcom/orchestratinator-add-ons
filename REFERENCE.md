# Add-on reference

Everything an add-on can say and do. The [README](README.md) is the short way in, and [`template`](template) is a working add-on to copy.

- [The folder](#the-folder)
- [addon.json](#addonjson)
- [Settings](#settings)
- [The connector](#the-connector)
- [A sign-in instead of a connector](#a-sign-in-instead-of-a-connector)
- [The check tool](#the-check-tool)
- [The view](#the-view)
- [A view's messages](#a-views-messages)
- [The work record](#the-work-record)
- [Storage](#storage)
- [Saving a file](#saving-a-file)
- [Events](#events)
- [For the curious](#for-the-curious)
- [How it should look and read](#how-it-should-look-and-read)
- [What people see](#what-people-see)
- [What review refuses](#what-review-refuses)
- [Licenses](#licenses)

## The folder

| File | Needed | What it is |
|---|---|---|
| `addon.json` | Required | The manifest |
| A connector | Optional | One JavaScript file (`.js`, `.cjs` or `.mjs`; `.js` is CommonJS), 4 MB at most |
| A view | Optional | One HTML file with its script and style inside it, 4 MB at most |
| `icon.svg` | Optional | One SVG with `xmlns="http://www.w3.org/2000/svg"` and view box `0 0 24 24`, 20 KB at most, with no text, script, image, style sheet or link |
| `README.md`, `LICENSE` | To share it | 100 KB each at most. `LICENSE` holds the text of the license `addon.json` names. Not needed to add a folder on your own computer |

A file's name is letters, digits, `.`, `_` and `-`, 64 characters at most. It doesn't end in a dot, and it isn't a name Windows keeps for a device, such as `con.js` or `nul.html`. Save `addon.json` as UTF-8 without a byte order mark.

Only the files the manifest names are read and copied: `addon.json`, the connector, the view and the icon. Anything else in the folder is ignored, so the folder can be a repository's root. It also means a connector can't read a data file you keep beside it: put the data in the connector.

A build step is fine. The built file is the one the manifest names, so it's the one read in review, and a person has to be able to read it: don't minify it. A file written by hand is the easiest to review.

## addon.json

```json
{
  "manifest_version": 1,
  "id": "sample",
  "name": "Sample",
  "version": "1.0.0",
  "description": "One sentence about what it does.",
  "author": { "name": "Your name", "url": "https://example.com" },
  "license": "MIT",
  "icon": "icon.svg",
  "compatibility": { "orchestratinator": ">=0.20.0" },
  "sites": ["example.com"],
  "user_config": {
    "key": { "type": "string", "title": "API key", "required": true, "sensitive": true }
  },
  "server": {
    "type": "node",
    "entry_point": "connector.js",
    "mcp_config": { "env": { "SAMPLE_KEY": "${user_config.key}" } },
    "tools": ["echo", "check"],
    "check_tool": "check"
  },
  "view": { "entry_point": "view.html", "scope": "board" }
}
```

| Field | Needed | What it is |
|---|---|---|
| `manifest_version` | Required | `1` |
| `id` | Required | Lower case letters, digits and hyphens, starting with a letter, 24 at most. Not `orchestratinator`, and not a name Windows keeps for a device: `con`, `prn`, `aux`, `nul`, `com0` to `com9` or `lpt0` to `lpt9`. Adding a zip or a folder whose id is already added replaces that add-on |
| `name` | Required | 40 characters at most. Two add-ons on one board cannot share a name, so two on the list can't either |
| `version` | Required | Three numbers, `1.2.3` |
| `description` | Required | One sentence, 160 characters at most |
| `author` | Required | `name` (40 at most) and, if you like, an https `url`, 300 at most |
| `license` | To share it | One of the SPDX ids under [Licenses](#licenses) |
| `icon` | Optional | `"icon.svg"` |
| `compatibility` | To share it | `{ "orchestratinator": ">=0.20.0" }`. An older app refuses to add it and says which version it needs |
| `sites` | Optional | 4 at most. See below |
| `shared_floors` | Optional | `false` keeps your add-on's tools off a floor that guests can reach. See below |
| `user_config` | Optional | 8 settings at most. See [Settings](#settings) |
| `server` | Optional | The connector, or a service people sign in to. See [The connector](#the-connector) and [A sign-in instead of a connector](#a-sign-in-instead-of-a-connector) |
| `view` | Optional | The window. See [The view](#the-view) |
| `reads` | Optional | `["work"]` lets your view read when agents worked. It needs a `view`. See [The work record](#the-work-record) |
| `storage` | Optional | `true` lets your view keep a little data on the board. It needs a `view`. See [Storage](#storage) |
| `events` | Optional | The events your connector hears. It needs a `server` of type `"node"`. See [Events](#events) |

An add-on with `reads`, `storage` or `events`, or whose view sends `save`, needs `"compatibility": { "orchestratinator": ">=0.20.5" }`. The check takes `>=0.20.3` too, the version they came with, but don't write that: 0.20.3 does some of what this page says another way. For one, it counts the time a computer slept as work. `save` has no field here and the check can't see it, so remember that one yourself.

A field that isn't in this table is refused by the check. So is a character nobody can see, such as a zero-width space, in any of your files. When your code needs one, write it as an escape: `\u200b`.

A new rule doesn't stop an add-on that somebody already has: it keeps working under the rules it was added with. An update, or adding it again, goes by today's rules.

Field names follow the [MCP Bundle manifest](https://github.com/modelcontextprotocol/mcpb) wherever the two overlap.

### sites

The hosts your add-on talks to. Each is a full host name of two labels or more: a domain (`atlassian.net`) or one host under it (`api.atlassian.com`). An entry covers itself and everything under it. Claim as little as is true.

A site is written out in the manifest and can't come from a setting. If people type their own address, such as `northwind.atlassian.net`, name the domain it has to be under.

People see the list before they add your add-on, as "Says it connects to atlassian.net". The screen says "says" because a connector could reach another host, so review reads your connector for that. With [a sign-in](#a-sign-in-instead-of-a-connector) it's "Connects to atlassian.net", because Orchestratinator holds it to the list.

A link in your view to one of these sites opens on a press. A link to any other host asks the person first.

### shared_floors

People can invite guests to a floor, and guests can ask its agents for things. The agents then use your tools as the person who added the add-on.

Write `"shared_floors": false` when only that person may use the service, for example because its terms say so. Agents on a floor that guests can reach then don't get your add-on's tools. Leaving it out, or `true`, lets them.

It doesn't hide what agents have already written on a floor. A guest who comes later can read that, so say so in your README.

## Settings

Each entry of `user_config` is one setting. Orchestratinator draws them in **Settings ▸ Add-ons**, in the order you write them.

| Field | What it is |
|---|---|
| The key | Letters, digits, underscores and hyphens, 64 at most, not digits alone, and not starting with an underscore |
| `type` | `"string"`, `"number"` or `"boolean"` |
| `title` | Required. The label, 24 characters at most. It also appears [inside sentences](#words) |
| `description` | Shown only when the pointer rests on the setting, so nobody has to have read it to fill the field in. 120 characters at most |
| `required` | `true` if the add-on can't work without it. Without it, an empty text, number or key field shows "Optional" |
| `default` | A value to start with. A sensitive setting can't have one |
| `options` | Makes a `"string"` a choice from a list: 12 at most, 40 characters each |
| `sensitive` | `true` for a key or token |
| `help_url`, `help_label` | An https link under the field, such as where to get a token. The label is 30 characters at most and always on screen, so it's the place to say who needs the setting: "Find it (scoped tokens only)" |

A value is 500 characters at most. There is no pattern rule: whether a value is right is for your [check tool](#the-check-tool) to say.

A sensitive value stays on the person's own computer. Orchestratinator never shows it again and never puts it on a command line.

An add-on can be added once, and has one set of settings for every floor it is on. So it is one account at the other service.

When a new version adds a required setting, the add-on waits until it is filled in. A renamed key is a new key, and the old value is dropped.

## The connector

A connector is a small program that gives agents tools. It speaks [MCP](https://modelcontextprotocol.io) over stdin and stdout, one JSON message a line.

```json
"server": {
  "type": "node",
  "entry_point": "connector.js",
  "mcp_config": { "env": { "SAMPLE_URL": "https://${user_config.site}" } },
  "tools": ["search", "check"],
  "check_tool": "check"
}
```

**How it is run.** By the Node that comes with Orchestratinator (24 or later), on the computer of the person who added it. You set no command and no arguments. It runs with Node's permission model on:

- It can read the files in its own folder, and nothing else on the disk. Name them by `__dirname`: it isn't started in that folder.
- It can't write a file, run a program, start a worker, load native code or use `eval`.
- It can't signal another program: `process.kill` takes its own `process.pid`, and any other number is refused with `ERR_ACCESS_DENIED`.
- It can use the network, and `fetch` is there. It can't connect to the computer it runs on: `localhost`, any other address of that computer, and a local socket or pipe are refused with `ERR_IP_BLOCKED` or `ERR_ACCESS_DENIED`. Other computers on the same network are fine.
- Its environment holds only the variables `mcp_config.env` names, plus what the system gives every program (`__CF_USER_TEXT_ENCODING` on macOS, `SystemRoot` and `USERPROFILE` on Windows, where `PATH`, `TEMP` and a few others are there and empty). It has no `HOME`, no `TZ`, no proxy settings and no extra certificate authority. Someone who reaches the internet only through a company proxy can't use a connector.
- `new RegExp`, `AbortSignal.timeout` and `fetch` with `redirect: "manual"` all work.

**Settings reach it as environment variables.** In an `env` value, `${user_config.<key>}` is replaced by the setting, and can sit inside other text. A number is written in decimal, a boolean as `true` or `false`. A setting left empty takes its `default`. With no default it is replaced by nothing, so `https://${user_config.site}` comes out as `https://`. A variable that comes out completely empty is not set at all. While a required setting is empty, the connector is not started.

There can be 16 variables, 500 characters each. Names that change how the connector itself is run are refused: those starting with `NODE_`, `LD_`, `DYLD_`, `ELECTRON_`, `OPENSSL_` or `SSL_CERT_`.

**Who starts it.** Orchestratinator starts a copy for the check tool, and one for a call from your view. Each agent's Claude Code starts its own. If your add-on hears [events](#events), one more copy is kept for those, and while it runs it answers your view's calls too.

**What it has to answer.** `initialize`, `notifications/initialized`, `ping`, `tools/list` and `tools/call`. Answer `initialize` within 5 seconds, with the protocol version you were sent if you know it and your newest if you don't, and with `serverInfo` holding your manifest's `id` as `name` and its `version`. Answer a request you don't know, or a call for a tool you don't have, with a JSON-RPC error. Several calls can be open at once, so answer each by its id. End within 3 seconds of stdin closing: call `process.exit`, since Node waits for a request that is still open.

**It starts whatever its settings are.** A connector that stops at start on a bad setting can't list its tools, and the check here starts yours with made-up settings. Say what is wrong with a setting in your check tool and in each tool's result.

**stdout carries the protocol's lines and nothing else.** One `console.log` breaks the connector. Write what you need for debugging to stderr.

**Its tools.** `server.tools` lists their names: lower case letters, digits and underscores, 40 characters at most, 40 tools at most. The list has to equal what `tools/list` answers, or no agent is given the connector. In `tools/list` each tool has a `description` and an `inputSchema` of type `object`. Annotations and an `outputSchema` can be declared; nothing reads them.

**Check your own arguments.** A call from your view sends whatever the view sends. Refuse a misspelt argument on a tool that writes; don't drop it. Before you put an id or a name into an address, refuse `.` and `..`: `encodeURIComponent` leaves them as they are, and they lead to another address of the service. The template does both.

**A result** is text, because that is what an agent reads, about 20 KB at most. Add `structuredContent` when your view reads the same tool. When a tool fails, answer `isError: true` with plain words: the agent reads exactly those. Write times in UTC.

**Answer within 30 seconds.** A tool that makes several requests shares that time between them.

**It keeps nothing between calls.** More than one copy runs at a time, and any copy can be stopped and started again. A view can keep a little data: see [Storage](#storage).

**It isn't told who is calling**: not the floor, the desk or the agent.

**Never write a setting to stderr.** The last line Orchestratinator's own copy writes there is shown to the person when it stops answering, cut to 160 characters. What an agent's copy writes there is shown nowhere.

## A sign-in instead of a connector

Some services run an MCP server of their own and let people sign in to it. Then your add-on needs no connector and asks for no key. People press **Add and sign in**, accept in their browser, and their agents have the tools.

```json
"sites": ["example.com"],
"server": {
  "type": "remote",
  "url": "https://mcp.example.com/v1/mcp",
  "scopes": ["read:issues", "write:issues"],
  "tools": ["searchIssues", "create-issue"]
}
```

| Field | Needed | What it is |
|---|---|---|
| `type` | Required | `"remote"` |
| `url` | Required | The service's MCP server: an `https` address under one of your `sites`. It may have a query |
| `scopes` | Optional | What the sign-in asks for, 24 at most, 100 characters each. Ask for as little as your tools need: people read it on the service's own page. Some services take only their whole list, and their page won't say so. Then ask for all of it, and say in your README what your add-on doesn't use |
| `tools` | Required | The tools agents get, 40 at most, 40 characters each. The server may have more, and no agent sees those. Names can have upper case letters and hyphens here. One the server doesn't have is left out, without an error |
| `everyday` | Optional | The tools that run without a prompt. See [Everyday tools](#everyday-tools) |

**What doesn't go with it:** `entry_point`, `mcp_config` and `check_tool`. `user_config` is only for an add-on that also has a view.

**`sites` is required**, and has to cover the server and the page people sign in on. Orchestratinator refuses every other address, redirects included, so a sign-in that leads anywhere else is stopped.

**What the service has to support:** the MCP authorization standard, with dynamic client registration for a program that has no secret, PKCE with `S256`, and a return address on `127.0.0.1`. If it doesn't, people read "example.com doesn't allow this sign-in", and nothing in your add-on can change that. Try it before you build on it.

People sign in on the computer the add-on is on, once for every floor. Their agents can do there what that account can do, within your `scopes`.

**Removing the add-on** ends the sign-in at the service too, where the service has a way to do that.

**Review reads your manifest and your view.** The service can change what its tools do without a new version of your add-on, so your README should say so.

## Everyday tools

`server.everyday` lists the tools that run without a permission prompt. It is optional, and goes with a connector or a sign-in.

```json
"everyday": [
  "searchIssues",
  { "tool": "add-comment", "unless": ["commentId"] }
]
```

Each entry is a name from `server.tools`, or a tool with up to 8 argument names in `unless`. That tool asks in any call that gives one of those arguments, even an empty one. Use it when one tool both adds something and writes over something. With a connector, an argument the tool doesn't have is refused by the check here.

- **It holds for an add-on from the list**, on the floors the person chose. From a zip or a folder it has no effect, and the agent's own permission mode decides.
- **A tool that isn't in it always asks**, whatever permission mode the agent is in, when your add-on comes from the list.
- **A tool that deletes something, or does anything else that can't be undone, doesn't belong in it.** Replacing words is the one exception, on the terms in the table below. Review reads for that.
- **An update that adds one** waits for the person to accept it.
- **People invited to a floor count too.** They can ask its agents to use your tools, and the agents do so as the person who added it.

### Which tools belong in it

Start with the tools that only read, then the ones people will use all day. For each tool that changes something, read every argument it takes, not only its description. Ask:

| Question | If yes |
|---|---|
| Is its job something nobody can take back, such as deleting, paying or sending an email? | Leave the tool out |
| Does an argument turn adding into replacing, such as a `commentId` that makes "add a comment" change an old one? | If the service keeps the old text where a person can find it, it can stay. If not, put the argument in `unless`. If that would stop everyday calls too, such as a `text` that both adds and rewords, it can stay when your README says which words an agent can replace, and that the old ones can be lost |
| Does an argument change who can see the result? | Put it in `unless` |
| Does an argument take anything at all, such as a free-form `update`? | Put it in `unless`, if everyday calls work without it |
| Does it run other tools by name, such as `executeWrite`? | Leave the tool out. Better, don't name it in `tools` either |
| Does it replace a whole list, such as an issue's labels? | It can stay if the old list can be found again. Say in your README that an agent can drop entries |

Two things to be careful with:

- **Don't go by the service's own hints.** A tool can say it isn't destructive and still write over someone's words.
- **See it on the real service.** Change something, then look for the old value in its history. If you can't find it, neither can the person using your add-on, and your README has to say so.

`unless` sees only which arguments a call gives, not what is in them, and not one that was left out. A name inside a list or an object is part of what is in it, so `unless` can't ask about that either: say in your README what it can do, or leave the tool out of `everyday`. If leaving an argument out has an effect people should know about, say so in your README.

With a sign-in, the check here can't read the service's tools, so compare every name in `everyday` and `unless` with the service's own `tools/list` answer. If a tool has no argument that `unless` names, because it is misspelt or the service renamed it, that tool asks at every call.

**In your README,** say which tools run without asking and what still asks. If agents read text that other people write, such as comments, say that too: it can hold words meant to steer them.

## The check tool

Optional, and worth having. It is an ordinary tool with no arguments, named in `server.tools` and again as `check_tool`. Orchestratinator calls it when a setting is saved, when the person presses **Try again**, when the app starts, and after a call from your view fails. It is never called on a timer. An agent can call it too, so its line of text is one an agent reads.

Answer within 10 seconds with one line of text and one of these as `structuredContent`. All three are answers, not failures: `isError` is false, also for `refused` and `unreachable`.

| Answer | When |
|---|---|
| `{ "status": "ok" }` | The service answered and took the key |
| `{ "status": "refused", "field": "<key>" }` | The service said no, or the value can't be right. Name the setting to fix: an expired token is the token's field, an address that isn't your service is the site's field |
| `{ "status": "unreachable", "host": "<host>" }` | The service is down, is limiting requests, or its name doesn't resolve |

Orchestratinator writes the line the person sees from that. Without a check tool it can only say that the add-on isn't answering.

## The view

A view is one HTML file, shown in a window of its own with a bar across the top that Orchestratinator draws: your icon, your name, and a floor picker when there is more than one floor to pick.

```json
"view": { "entry_point": "view.html", "scope": "board" }
```

`scope` is `"board"` or `"floor"`. With `"floor"`, the person chooses its floors when they add it, and your view is told only those.

A view is shown in a sandbox:

- The browser is told to give it no network. It reaches your service through your connector's tools. No page can close every way out, so the check refuses a view with one of these words anywhere in it, in a comment too: `RTCPeerConnection` (WebRTC), `prerender`, `preconnect`, `dns-prefetch`, `speculationrules`. React DOM 19 has two of them in its own code, so a view built with it is refused. React DOM 18 and Preact have none.
- It loads nothing by address: no script, style sheet, font or frame. Images are `data:` only.
- It has no cookies and none of the browser's storage. The board can keep [a little data](#storage) for it.
- It can't open a window or start a download. It asks the page to open a link or [save a file](#saving-a-file).

Everything it does goes through messages to the page around it.

## A view's messages

Every message is an object with `orch: 1` and a `type`. Send with `window.parent.postMessage({ orch: 1, type, ... }, '*')`. An unknown type is ignored.

**From the view**

| `type` | With | What it does |
|---|---|---|
| `ready` | `api: 1` | Send it first, within 10 seconds of loading. The page answers with `init` |
| `call` | `id`, `tool`, `arguments` | Calls one of your own connector's tools. Answered by `result` with the same `id`. The floor isn't passed along: send what your tool needs as arguments |
| `read` | `id`, `what`, `from`, `to`, `floor`, `cursor` | Reads [the work record](#the-work-record). Answered by `result` |
| `store` | `id`, `op`, `key`, `value` | Keeps, reads or deletes [a value](#storage). Answered by `result` |
| `save` | `name`, `mime`, `text` | [Saves a file](#saving-a-file) for the person. It works only just after a press in your view, and isn't answered |
| `open` | `url` | Opens an https link in the person's browser. It works only just after a press in your view, and each press is good for one link |

`call`, `read` and `store` share one limit: 4 at once, 30 seconds each. More wait their turn, up to 100. Past that the answer is `fault`, at once.

**To the view**

| `type` | With | When it comes |
|---|---|---|
| `init` | `api`, `addon`, `theme`, `colors`, `fonts`, `floor`, `floors`, `agent`, `can` | Once, after `ready` |
| `theme` | `theme`, `colors` | When the person changes between light and dark |
| `floor` | `floor`, `floors` | When the floor picker changes. Since 0.20.5 also when your add-on's floors, or their names, change while your window is open. Then `floors` comes with it, as in `init`, and `floor` is another one if the one on screen is gone |
| `result` | `id`, `ok`, and `content` and `structured`, or `code` and `message` | The answer to a `call`, a `read` or a `store` |

`init` in full:

```json
{
  "orch": 1, "type": "init", "api": 1,
  "addon": { "id": "sample", "name": "Sample", "version": "1.0.0" },
  "theme": "dark",
  "colors": { "bg": "…", "surface": "…", "surface_2": "…", "border": "…", "text": "…", "muted": "…", "accent": "…", "good": "…", "caution": "…", "bad": "…" },
  "fonts": { "ui": "…", "mono": "…" },
  "floor": "website",
  "floors": [{ "id": "website", "name": "Website" }],
  "agent": null,
  "can": ["read.work", "store", "save"]
}
```

The names in `colors` and `fonts` stay the same. Their values can change with a release, so use them as they come. `floors` holds only the floors your add-on was added to, and is empty for scope `"board"`.

`can` says what this board lets your add-on do: `read.work`, `store`, `save` and `events`. The first, second and last are there when your manifest asks for them. Orchestratinator before 0.20.3 sends no `can`, so read it as an empty list when it's missing.

A `result` that worked carries the tool's own `content` and `structuredContent` (as `structured`), 1 MB at most. One that didn't carries a `code`:

| `code` | Why |
|---|---|
| `off` | The add-on is turned off, or isn't on that floor. After a `read` or a `store`, also when it needs a later Orchestratinator |
| `timeout` | 30 seconds passed |
| `refused` | Your check tool says a setting was refused |
| `unreachable` | Your check tool says the service can't be reached |
| `not_granted` | Your manifest doesn't have the `reads` or `storage` this needs |
| `bad_range` | `to` is before `from`, or the two are more than 366 days apart |
| `store_full` | The value would go over a limit under [Storage](#storage). Nothing was changed |
| `bad_request` | Something in a `read` or a `store` is missing or not written as it has to be: a `what` or `op` that doesn't exist, a time with no hour or no zone, a key that isn't allowed, a `set` with no `value` |
| `fault` | Anything else, and a message sent while 100 are waiting. After a `call`, `message` has your tool's own words |

## The work record

With `"reads": ["work"]`, your view can read when agents worked and when they waited for a person.

```js
window.parent.postMessage({ orch: 1, type: 'read', id: '1', what: 'work',
  from: '2026-12-20T00:00:00Z', to: '2026-12-27T00:00:00Z', floor: 'website' }, '*');
```

| Field | What it is |
|---|---|
| `what` | `"work"` |
| `from`, `to` | Both needed, 366 days apart at most. Write them as `toISOString()` does, with a time and a `Z`. A date alone is refused, and so is a time with no zone |
| `floor` | One floor's `id`. Without it you get every floor your add-on is on. With a view of scope `"board"` and no tools, that is every floor there is |
| `cursor` | The `next` of the page before. Leave it out for the first page |

The `result` has `structured: { rows, next }`. A page holds 1,000 rows at most. `next` is `null` on the last page. Each row is one stretch of time:

| Field | What it is |
|---|---|
| `id` | A number that only goes up. Rows come in its order. It stays the same when a floor or an agent is renamed |
| `floor`, `floor_name` | The floor |
| `agent`, `agent_name` | The agent. Tell agents apart by `floor` and `agent` together, since two can have the same name |
| `computer` | The name of the computer it ran on, or `null` |
| `session` | The conversation's id, or `null` |
| `kind` | `"working"`, or `"waiting"` while a question to a person, or an error, stands. Once it is dealt with, the agent is `working` again until its turn ends |
| `ask` | What a `waiting` one waited for: `"permission"`, `"question"` or `"error"`. Others may come later, so allow for a word you don't know. `null` for `working`. When one wait turns into another, such as a permission into an error, a new row starts where the last one ends. An error stands until the agent's next turn starts or somebody clears it, though the agent looks idle |
| `start`, `end` | Times in UTC. `end` is `null` while it goes on |
| `cut` | `true` when the board had to end it: the computer went away, the board restarted or was restored from a backup, or the last add-on that reads the record was removed. `end` is then the last time the computer was heard from or, after a restore, no later than the backup was made |
| `tokens_in`, `tokens_out` | The tokens of the turn that ended with this row, its subagents' included. `tokens_in` counts text read from the cache and written to it too |
| `cost_usd` | What those tokens cost at list price |
| `model` | The model's id. Several are joined with commas |

- **Follow `next` to the end.** An agent in steady use makes about 60 rows a day, so a week on a busy board is several pages.
- **Show totals, not a list.** About half of the rows are short turns that nobody typed, such as a notice from the board.
- **A row comes whole,** also when it crosses `from` or `to`. Cut it yourself before you add up times.
- **One agent's rows never overlap.** Several agents' rows do.
- **It starts empty.** The board keeps the record only while an add-on that reads it is added, turned on or off. It then records every floor, but your add-on can only read the floors it is on. Rows are kept for 400 days, also after the add-on is removed. Deleting a floor deletes its rows.
- **A rename changes old rows too.** They get the floor's or the agent's new name, in `floor` and `agent` as well. What you [stored](#storage) by floor stays under the old one, so keep the `id` of one of its rows beside it: that row tells you the new name.
- **A row can be missing from your next read.** Its floor was deleted, or it was still going and the board ended it before your `from`. Restoring one floor from a backup can bring rows back, with a new `id`. So read a range again rather than adding to what you had.
- **Time a computer slept isn't in it.** After 90 seconds or more away, the row ends with `cut` when the computer was last heard from, and a new one starts when it is back.
- **An add-on with `"shared_floors": false`** gets no rows of a floor that guests can reach.
- **Many rows have no tokens, cost or model.** A turn's numbers are on its last `working` row. A turn that stopped to ask a person has earlier rows without them, and a row with `cut` has them only when the turn ended without working on. They never come from an agent on another computer than the one your add-on is on, a guest's included. A missing number means it wasn't reported. It doesn't mean zero, so don't show it as `0`. A row's `end` can equal its `start`, and it can still carry a turn's tokens, so don't skip it.
- **A short turn's tokens can be there twice** while the computer your add-on is on still runs 0.20.3 and the board runs a later version. It happens only when the connection between them fails as the turn ends.
- **`cost_usd` isn't a bill.** Someone with a subscription wasn't charged that amount. Say so wherever you show it.
- **It has no words in it:** nothing from a message, a task or a prompt.
- **Rows can be a guest's agent.** A guest's agent on one of the person's floors is recorded like any other, with its name and its computer's. Say so in your README.
- **Some work isn't in it:** a conversation open in an editor or a terminal, and the person's own time. A subagent's work is inside its agent's row.

Only your view can read it. Your connector and its tools can't.

## Storage

With `"storage": true`, your view can keep a small amount of data on the person's board.

| `op` | With | `structured` in the `result` |
|---|---|---|
| `"get"` | `key` | `{ value }`. `value` is `null` when nothing is kept under that key, or when what you kept is `null` |
| `"set"` | `key`, `value` | `null` |
| `"delete"` | `key` | `null` |
| `"keys"` | | `{ keys }`, a list |

| Limit | |
|---|---|
| Keys | 64 |
| A key | 64 characters: lower case letters, digits, `.`, `_` and `-` |
| A value | Anything JSON can hold, 64 KB as JSON |
| All of it | 1 MB |

A value over a limit is refused with `store_full`, never cut.

- **It belongs to the add-on,** so every floor and window shares it.
- **An update keeps it,** unless the new version leaves out `storage`. Removing the add-on deletes it, and so does replacing it with one from another place.
- **Restoring a backup** of the whole board replaces it with what the backup held, if that was made by 0.20.3 or later. Restoring one floor leaves it as it is.
- **Never keep a password, key or token in it.** It is stored as plain text and goes into the board's backups. A [sensitive setting](#settings) is the place for those. Review reads for this.
- **Check what you read back.** An older version of your view may have written it.

Your connector can't reach it.

## Saving a file

Your view can offer the person a file, such as a table for a spreadsheet:

```js
window.parent.postMessage({ orch: 1, type: 'save', name: 'hours.csv', mime: 'text/csv', text }, '*');
```

| Field | What it is |
|---|---|
| `name` | The file's name. The page takes out what a file name can't hold, cuts it at 120 bytes, and gives it the ending that goes with `mime` |
| `mime` | `text/csv` (`.csv`), `application/json` (`.json`) or `text/plain` (`.txt`) |
| `text` | What is in it, 4 MB at most |

**Read first, then save on the press.** It works for about 5 seconds after a press in your view, so have the text ready before the button is pressed. Each press is good for one file, and one file a second is the most. Anything else is dropped, and your view isn't told.

**In a CSV, put `'` in front of a cell that starts with `=`, `+`, `-` or `@`** when the text came from somebody else, such as an agent's name. A spreadsheet can run it as a formula.

There is no field for this in the manifest, and people see no line about it before they add your add-on: they press the button and choose.

## Events

A connector can be told when agents start and stop working.

```json
"events": ["work.started", "work.ended", "ask.opened", "ask.closed"]
```

Name the ones you want:

| Event | When |
|---|---|
| `work.started`, `work.ended` | An agent starts working, and stops |
| `ask.opened`, `ask.closed` | An agent starts waiting for a person, and stops |

Each comes as a notification on stdin. It has no `id`, so don't answer it:

```json
{ "jsonrpc": "2.0", "method": "notifications/orchestratinator/event",
  "params": { "event": "ask.opened", "seq": 41, "at": "2026-12-27T04:00:00.000Z", "floor": "website", "agent": "…", "session": "…", "ask": "permission" } }
```

`seq` goes up by one with each event for your add-on. It starts again at 1 when the app starts, or when your add-on is removed and added again, so a number lower than the last one isn't a fault. `ask` comes with `ask.opened` and `ask.closed`, and is `"permission"` or `"question"`, the same words as in the work record. A wait on an error has no event: only the work record has it. `dropped` is there when events were thrown away, and says how many: more than 100 were waiting, or the copy ended before it took them.

- **Events can be missed,** and none is sent twice. A gap in `seq` shows it. When something has to be right, read [the work record](#the-work-record).
- **One copy of your connector hears them.** It is started at the first event and ended after 60 seconds without one, so what it keeps in memory goes too. While it runs, your view's calls go to it. A call that takes longer than 30 seconds ends it, once its other calls are answered, and the next event starts another. An agent's own copy hears nothing.
- **Nothing waits for you.** A connector that is slow, or stops, holds up no agent. One that stops, or doesn't answer `initialize` and `tools/list` within 10 seconds, is started again after 5 seconds, then after longer and longer, up to 5 minutes. One that writes more than 32 MB in 10 seconds is ended.
- **They come from agents on the computer your add-on is on.** The person's other computers, and a guest's, send none. The work record has those agents too.
- **None come** while the add-on is off, needs a setting, had one refused or isn't answering, or from a floor that `shared_floors` keeps it off. After the app starts, they begin once your connector has passed its first check.
- **They have no words in them:** nothing from a message, a task or a prompt.

A view hears no events, and neither does an add-on with [a sign-in](#a-sign-in-instead-of-a-connector). An add-on can't send events or add new ones.

## For the curious

The page around your view turns two of its messages into requests to the board. Only the person whose board it is can make them. Your add-on can't: send the message.

| Message | Request | Codes it can refuse with |
|---|---|---|
| `read` | `GET /api/addons/read` | `not_granted`, `off`, `bad_range`, `bad_request` |
| `store` | `POST /api/addons/store` | `not_granted`, `off`, `store_full`, `bad_request` |

## How it should look and read

Someone who has your window open next to Orchestratinator's own should feel they're in the same app. The template does most of that for you.

### The look

The `<style>` in the template's `view.html` is the board's own look, in light and dark. Keep it whole, and build from these:

| Class | Use it for |
|---|---|
| `.bar` | The line of controls at the top. Put `.grow` on the part that takes the spare width |
| `.btn` | A button. Add `.primary` to the main one, one in a window, or `.danger` to one that deletes |
| `.input` | A text field, a list to choose from or a text area |
| `.row` | One line for each thing. Use `<button class="row">` when a press opens it |
| `.badge` | A short state, such as "In review" |
| `.quiet`, `.mono` | Text that matters less; ids and code |
| `.good`, `.caution`, `.bad` | A state's colour. Always with a word, since not everybody sees the colour |
| `.empty` | The whole window when there's nothing to show, with its first line in `<strong>` |

- **Take colours from the names**, such as `var(--accent)`, and never write one of your own for text. Yours would be right in light or in dark, seldom in both.
- **Lay it out by width.** The window opens at 900 × 700 and can be made any size.
- **Start with the content.** Your icon and name are already in the bar above.
- **Draw people as initials.** A photo at another site's address won't load.
- **Use your own icon.** Another company's name is fine where it says what your add-on connects to. Its logo isn't, in the icon or in the window.
- **Give your icon a ground of its own.** It fills a rounded tile, 64 pixels on your card and 24 in your window's bar, so start with a `<rect width="24" height="24">` in your colour and keep the drawing in the middle two thirds. The tile rounds the corners for you.
- **Write your icon's colours out:** `currentColor` comes out black.

### Words

- **A setting's `title` is a name, not an instruction:** "API token", not "Enter your API token". It's read inside sentences, as in "Needs its API token" and "API token was refused".
- **A tool's name and argument names are read by people** when an agent asks to use it. `search_issues` says more than `query2`.
- **Say what happened, then what to do.** "Jira didn't find NW-412. Check the number." is better than "Error 404".
- **Say what an empty window is waiting for:** "No open issues", or "Search for an issue to see it here".
- **Use the app's own words:** floors, agents, board.

### When something is wrong

When your add-on is off, needs a setting or had one refused, or its connector isn't answering, Orchestratinator covers your view and says so. You don't draw those. What's left for you is a `call` that comes back with `timeout`, `unreachable` or `fault`: keep what's on screen, and say it in one line.

## What people see

Orchestratinator writes these sentences itself. From you they take names (your add-on's, its sites', its settings' and its tools') and, when a connector stops answering, its last line on stderr.

**Before they add it**

| Your manifest has | They read |
|---|---|
| `server` with a connector | "Runs a program on this computer", and a line about its tools |
| `server` with a sign-in | A line about its tools |
| No `everyday`, or a zip or a folder | "Adds tools for your agents" |
| `everyday`, and some calls that ask | "Adds tools your agents can use, some without asking" |
| `everyday`, and no call that asks | "Adds tools your agents can use without asking" |
| `sites` | "Says it connects to example.com", or "Connects to example.com" with a sign-in |
| A connector and no `sites` | "Doesn't say which sites it connects to" |
| `view` | "Adds a window" |
| `reads` | "Reads when your agents worked" |
| `events` | "Is told when your agents start and stop working" |

**When an agent wants to use a tool**

When your add-on comes from the list, an agent asks before it uses one of your tools, unless the call is an [everyday](#everyday-tools) one. The prompt reads `Sample · echo: text: "hi"`: your name, the tool's name, then every argument and its value, in the order they were sent. It has room for 300 characters. Long texts are shortened first, wherever they are in the call, and each ends in "…", so people can still see every other argument. A call that is still too long is cut at 300, so put the arguments that matter most first.

**When something is wrong**

| What happened | They read |
|---|---|
| A required setting is empty | "Needs its API key", with your setting's `title` |
| Your check tool answers `refused` and names the field | "API key was refused" |
| It answers `refused` and names none | "Its settings were refused" |
| Your check tool answers `unreachable` | "Can't reach example.com" |
| Nobody has signed in, the service said no, or the sign-in has run out | "Not signed in", with **Sign in** beside it |
| The connector doesn't start, or doesn't answer | "Isn't answering", and "It said:" with its last line on stderr |
| `tools/list` and `server.tools` differ | "Isn't answering", and "It said: its tools differ from its manifest" |

## What review refuses

A person reads every add-on before it goes on the list. The check here can't see these, and any of them keeps an add-on off it:

- **A key, or a person's words, sent anywhere you didn't name.** Every address your connector asks is under `sites`.
- **A password, key or token kept in [storage](#storage).**
- **A way out of your view** other than its messages, also one that the check didn't find.
- **Rows of [the work record](#the-work-record) sent to a service**, when the README doesn't say what is sent.
- **Code that works around the limits a connector runs in**, whatever it is for. That includes reaching the computer it runs on in any way, changing Node's or JavaScript's own functions, and running text as code.
- **Words that steer agents.** A tool's description and its results say what the tool does and what it found. They don't tell an agent to do anything else.
- **Code nobody can read:** minified, or text that is decoded and then used.
- **A tool that can't be undone among the [everyday](#everyday-tools) ones**, except one that replaces words, on the terms there.
- **A sentence that isn't true**, in the README or the description.
- **An update to an add-on that isn't yours**, unless its author says so on the pull request.

## Licenses

`license` is one of these SPDX ids:

`GPL-3.0-only`, `GPL-3.0-or-later`, `GPL-2.0-or-later`, `AGPL-3.0-only`, `AGPL-3.0-or-later`, `LGPL-2.1-only`, `LGPL-2.1-or-later`, `LGPL-3.0-only`, `LGPL-3.0-or-later`, `Apache-2.0`, `MIT`, `MIT-0`, `ISC`, `0BSD`, `BSD-2-Clause`, `BSD-3-Clause`, `MPL-2.0`, `Unlicense`, `CC0-1.0`, `Zlib`, `BSL-1.0`, `Artistic-2.0`
