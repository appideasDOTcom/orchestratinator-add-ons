---
name: change-the-tools
description: Change anything in tools/, template/ or .github/workflows, or run this repository's checks. Covers the Node version, the files that are copies of the app's own, what to run for which change, proving a new test row, and the traps with line endings and Windows. Use before editing a tool, a rule or the template, and when a check is red for no clear reason.
---

# Change the tools

## Node 24 first

The tools stop with "This needs Node 24 or later" on an older one. If `node -v` is
older, put a newer one first on `PATH` for that shell. With nvm:

```sh
export PATH="$(ls -d "${NVM_DIR:-$HOME/.nvm}"/versions/node/v24.* | tail -1)/bin:$PATH"; node -v
```

**Use 24, not 26, for the suite.** On Node 26 three rows are red with nothing broken:
`--permission` there also blocks the network, unless `--allow-net` is given. Node 24
refuses that flag, so it can't simply be added. The flags in `addon.mjs` follow the
app's: a fix starts there. Until then, an author on Node 26 can't reach a service
with `call.mjs`.

There is nothing to install: no `package.json`, and built-in modules only. Keep it
so.

## What is whose

| File | Whose it is |
|---|---|
| `addon-manifest.mjs` | The app's: every manifest rule and limit |
| `addon-guard.mjs` | The app's: what keeps a connector off the computer it runs on |
| `tar.mjs` | The same file as the app's archive reader |
| `addon.mjs` | This list's own rules, and starting a connector as the app does |
| `repo.mjs` | An add-on's folder here, `release.json` and `index.json` |
| `check.mjs` | The whole list, and with `--base` what a pull request may change |
| `validate.mjs`, `pack.mjs`, `call.mjs`, `stand-in.cjs` | What an author runs |
| `test.mjs` | The suite |

**The first three are held byte for byte to the app's copies.** A change starts in the
app and is copied here, so ask the app's maintainers for it. Compare them with `cmp`
before and after.

A rule goes in one place, where every tool reads it: `addon.mjs` for this list's,
`addon-manifest.mjs` for the format's. The same change says it in REFERENCE.md.

## What to run

| Changed | Run |
|---|---|
| Anything in `tools/` or `template/` | `node tools/test.mjs`, then `node tools/check.mjs` |
| `template/` | Also finish a copy of it and take that through `validate`, `pack` and `check` in a scratch clone. An unfinished copy is refused on purpose |
| `template/view.html` | Also open it in Orchestratinator, in light and dark. The suite reads its text and never draws it |
| `featured.json` | `node tools/build-index.mjs`, then `node tools/check.mjs` |
| `.github/workflows/judge.yml` or `check.mjs` | Its steps by hand on a scratch pull request. That `main`'s copy is the one that runs can only be seen on GitHub |

`pack.mjs`, `build-index.mjs` and `check.mjs` work on another clone with
`--root <folder>`. Try things there and not in this one.

The suite works in a temporary folder and only reads this repository, so it can run
beside the check. Read the exit code itself: after `| tail` it is `tail`'s.

## A new rule needs a row that can fail

Rows in `test.mjs` break one rule in a copy of the template and look for the
sentence that must come back. Take the rule out in a scratch copy and see its row go
red. Run the unbroken suite there first: on an old Node every row is red, and that
proves nothing.

## Traps

- **Line endings.** `.gitattributes` keeps every file as it was committed, since an
  archive holds the exact bytes. Try a change to it, or to how files are read, as
  Git for Windows would: `GIT_CONFIG_GLOBAL=<a file that sets core.autocrlf to true>`.
- **Windows is not in the checks.** Both workflows run on Linux. After a change to
  paths, processes or `tar`, run the suite on Windows by hand, as an administrator
  or in Developer Mode: it makes symbolic links.
- **Read a program's lines with `linesOf`, not `node:readline`,** which also ends a
  line at U+2028 and has no limit on its length. The app has a reader of its own that
  does the same job: when one changes what it does, so must the other.
- **Links are refused** everywhere in the list. GitHub gives the app a link's own
  text and not the file it leads to.
- **A tool stricter than the app** refuses work that is fine, and one looser than it
  lists an add-on that nobody can add. Both have happened.
- **`judge.yml` keeps two jobs apart on purpose.** The one with an author's files has
  no permission, and the one that can post never sees the files. No secret, artifact
  or cache is used. Keep all of that.
- **`.github/CODEOWNERS` is part of the lock.** A pull request that swaps the workflows
  can turn "check" and "judge" green by itself. Only the owner's approval stops it, so
  no path but `/add-ons/` and `/index.json` goes without an owner.
