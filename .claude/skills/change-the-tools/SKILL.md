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

**After a change to how a connector is started, run the suite on 24 and on 26.** Node 26
keeps the network behind `--permission` unless `--allow-net` is given, and Node 24
refuses that flag. So `addon.mjs` gives it only to a Node that knows it. The flags
follow the app's: a change starts there.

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
| `same-as-app.mjs` | Whether the first three, and the icon rules, are still the app's |
| `test.mjs` | The suite |

**The first three are held byte for byte to the app's copies.** A change starts in the
app and is copied here, so ask the app's maintainers for it. Before and after:

```sh
node tools/same-as-app.mjs <a clone of github.com/appideasDOTcom/appideas-mcp-orchestratinator>
```

It also compares the icon rules, which are written once in each. On GitHub it runs in
`tools.yml` against the app's `main`, so merge the app's side of a change first. It runs
when something is pushed here: a change made only in the app shows at the next push.

A rule goes in one place, where every tool reads it: `addon.mjs` for this list's,
`addon-manifest.mjs` for the format's. The same change says it in REFERENCE.md.

## What to run

| Changed | Run |
|---|---|
| Anything in `tools/` or `template/` | `node tools/test.mjs`, then `node tools/check.mjs` |
| `template/` | Also finish a copy of it and take that through `validate`, `pack` and `check` in a scratch clone, as below. An unfinished copy is refused on purpose |
| REFERENCE.md alone | `node tools/test.mjs`, and read "A change to REFERENCE.md alone" below |
| `template/view.html` | Also open it in Orchestratinator, in light and dark. The suite opens it in Chrome and presses its button, and never looks at it |
| `featured.json` | `node tools/build-index.mjs`, then `node tools/check.mjs` |
| `.github/workflows/judge.yml` or `check.mjs` | Its steps by hand on a scratch pull request. That `main`'s copy is the one that runs can only be seen on GitHub |

`pack.mjs`, `build-index.mjs` and `check.mjs` work on another clone with
`--root <folder>`. Try things there and not in this one.

The suite's browser row needs Chrome, Chromium or Edge, or `CHROME=<path>` to one. Without
one it says NOT RUN, and on GitHub it fails.

The suite works in a temporary folder and only reads this repository, so it can run
beside the check. Read the exit code itself: after `| tail` it is `tail`'s.

## Finish a copy of the template

From this folder, with your changes in it. The copy needs its own id, name,
description, author, README and the name in `LICENSE`, or it is refused:

```sh
S=$(mktemp -d)
git clone -q . "$S/r" && cp -R template tools REFERENCE.md "$S/r/" && cp -R template "$S/my-thing"
node -e '
const fs = require("fs"), d = process.argv[1] + "/", put = (f, s) => fs.writeFileSync(d + f, s);
const m = JSON.parse(fs.readFileSync(d + "addon.json"));
Object.assign(m, { id: "my-thing", name: "My Thing", description: "Says back what you type.", author: { name: "A Name" } });
put("addon.json", JSON.stringify(m, null, 2) + "\n");
put("LICENSE", fs.readFileSync(d + "LICENSE", "utf8").replace("Your name", "A Name"));
put("README.md", "# My Thing\n\nSays back what you type.\n");' "$S/my-thing"
node "$S/r/tools/validate.mjs" "$S/my-thing" &&
  node "$S/r/tools/pack.mjs" "$S/my-thing" --root "$S/r" &&
  node "$S/r/tools/check.mjs" --root "$S/r"
```

## A change to REFERENCE.md alone

No check reads whether a sentence is true. Read each one against the app's own code,
and say which you ran and which you only read. A rule that an add-on can be refused for
goes under "What review refuses" too, and into the `review-a-submission` skill.

When it describes something that only a newer app does, raise the version it tells
authors to ask for as well.

## A new rule needs a row that can fail

Rows in `test.mjs` break one rule in a copy of the template and look for the
sentence that must come back. Take the rule out in a scratch copy and see its row go
red. Run the unbroken suite there first: on an old Node every row is red, and that
proves nothing. Copy `.gitattributes` and the files at the root too: without them the
suite stops early, exits 1 and prints no `FAIL`, which isn't a red row either.

**Many rules at once:** in the scratch copy, cut the `try` block of `test.mjs` down to
the group of rows you need, such as `manifestRows()`. A run then takes a second or
less, where the whole suite for every rule keeps the computer busy for minutes. Run the
whole suite once at the end.

**A rule that refuses more than before:** ask `main`'s `faultsOf` and yours about the
same made-up add-ons, and list in `docs/release-<version>.md` what only yours refuses.

**A field that the app answers is also tried in the app,** with an add-on that uses it.
A stand-in shows only what its author expected of the app.

## Traps

- **Line endings.** `.gitattributes` keeps every file as it was committed, since an
  archive holds the exact bytes. Try a change to it, or to how files are read, as
  Git for Windows would: `GIT_CONFIG_GLOBAL=<a file that sets core.autocrlf to true>`.
- **A browser row waits for an answer, never for a time.** With Chrome's
  `--virtual-time-budget` it failed in 6 runs of 8. Its page now reports to a small
  server in the test. After a change to it, run it alone 8 times or more.
- **`check` and `judge` run on Linux.** The suite on Windows is a job of its own in
  `tools.yml`, and no merge waits for it: look at it after a change to paths,
  processes or `tar`. Run by hand, it makes links only as an administrator or in
  Developer Mode, and says NOT RUN of those rows otherwise. A new row that makes a
  link asks `noLinks()` first, or the suite stops there on a plain Windows account.
- **A workflow's `run:` step can be tried before the push.** Run its text with `bash -e`
  and the variables it reads, once for each way it can end. What only GitHub can show,
  say so.
- **Git Bash's `tar` isn't PowerShell's.** The first is GNU tar and reads `C:\...` as
  another computer's name. Run what uses `tar` from both.
- **Windows fills in `USERPROFILE`, `TEMP` and `PATH`** when a program is started
  without them. To keep one from a connector in a test, pass it as `""`, but not
  `USERPROFILE`: Node's `os.homedir()` throws when that is empty.
- **On a Mac, `/tmp` is a link,** and a connector's limits go by real paths. Give
  `startOf` a folder that went through `realpathSync`, or the connector can't read its
  own file.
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

## Before and after the merge

`judge` starts only when `check` has ended, and GitHub can queue it for some minutes.
Until then the pull request is blocked and `judge` isn't in its list: that is no fault.

After the merge, compare every file that GitHub serves with `main`:

```sh
git fetch -q; L=https://raw.githubusercontent.com/appideasDOTcom/orchestratinator-add-ons/main
git ls-tree -r --name-only origin/main | xargs -P 8 -I{} sh -c '
  [ "$(curl -sSf "$1/$2" | git hash-object --no-filters --stdin)" = "$(git rev-parse "origin/main:$2")" ] &&
    echo same || echo "NOT THE SAME: $2"' _ "$L" {} | sort | uniq -c
```

`index.json` can be the old one for about five minutes.
