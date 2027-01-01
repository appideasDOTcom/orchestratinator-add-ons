# What changed for Orchestratinator 0.20.5, 2026-12-28

True of commit `e729412`, merged to `main` as `cc601b1` by pull request 10.

## What is refused now

An add-on that passed the check before can be refused for one of these. All six listed add-ons pass unchanged. An add-on that somebody already has keeps working under the rules it was added with.

| Where | What is refused |
|---|---|
| The texts in `addon.json` that people see | Five more characters nobody can see: U+034F, U+115F, U+1160, U+3164 and U+FFA0. Also a joiner (U+200C, U+200D) at either end, or beside a space, a digit, punctuation or a Latin, Greek or Cyrillic letter |
| `README.md`, `LICENSE`, the connector, the view and the icon | A character nobody can see. Before, only `addon.json` was looked at. The flags of England, Scotland and Wales are spelled with such characters, so they are refused too |
| The view | The words `RTCPeerConnection`, `prerender`, `preconnect`, `dns-prefetch` and `speculationrules`, anywhere in it. React DOM 19.3.0 has two of them in its own code, so a view built with it is refused. One with React DOM 18.3.1 or Preact 10.24.3 isn't refused for them |
| A file's name | A name Windows keeps for a device, such as `con.js` or `nul.html`. In an archive, also a name that ends in a dot |
| `id` | A name Windows keeps for a device, such as `con` or `com1` |

## What else changed

- **An add-on with `reads`, `storage`, `events` or `save` should ask for 0.20.5.** The check still takes 0.20.3, but REFERENCE.md describes what 0.20.5 does.
- **`check.mjs --base` says what kind of change it is:** a new add-on, an update and who sent the last version, or a change that no check has judged.
- **REFERENCE.md** says more about the work record, storage, saving a file and events.
- **The tools' suite** opens the template's window in a browser.

## What was checked

| Check | Result | Whose reading |
|---|---|---|
| `node tools/test.mjs`, Node 24.22.2, macOS | 367 of 367 | QA's and the maintainer's |
| `addon-manifest.mjs`, `addon-guard.mjs` and `tar.mjs` against the app's files | the same bytes | QA's |
| The six listed add-ons | pass, unchanged | QA's |
| 83 file names, and 58 characters in every text, by the list's rules and the app's | the list takes nothing that the app refuses | QA's, at `fbef09e` |
| 25 deliberate breakages of the tools | 20 noticed. One of the other five got a row after it | QA's, at `fbef09e` |
| REFERENCE.md's limits, refusals, messages and fields against the app's code | the same | QA's, at `fbef09e` |
| `check` and `judge` on pull request 10 | both green | GitHub's |
| Every file on `main` as GitHub serves it, after the merge | 71 of 71 the same | the maintainer's |

## Not checked

- The suite on Windows, and on Node 26.
- Adding the six listed add-ons to a real board with this release.
- The new sentences in REFERENCE.md were read against the app's code, not tried in the app.
