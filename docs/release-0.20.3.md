# What changed for Orchestratinator 0.20.3, 2026-12-27

True of commit `8d9a339`, merged to `main` as `8105e04` by pull request 9.

## What changed

- **The format has three new fields:** `reads`, `storage` and `events`. A view has three new messages: `read`, `store` and `save`. An add-on that uses any of them needs Orchestratinator 0.20.3. Nothing was renamed, removed or tightened.
- **`addon-guard.mjs` is the app's own again.** It now also stops a connector from signalling another program.
- **REFERENCE.md** describes all of it. The template's window only got a comment.
- **Review has a new rule.** An add-on may send rows of the work record to the sites it names, and only if its README says what is sent. The owner decided this.
- **No sample add-on is listed.** The owner decided this too.

## What was checked

| Check | Result | Whose reading |
|---|---|---|
| `node tools/test.mjs`, Node 24.22.2, macOS | 338 of 338 | QA's and the maintainer's |
| `addon-manifest.mjs` and `addon-guard.mjs` against the app's files | the same bytes | QA's |
| Six deliberate breakages of the manifest rules | 6 noticed | QA's |
| The six listed add-ons, with the tools from before and after | the same answer | QA's |
| A finished copy of the template through `validate`, `pack` and `check` | passes | the maintainer's, at `6cc6011`: only words changed after it |
| `check` and `judge` on pull request 9 | both green | GitHub's |
| Every file on `main` as GitHub serves it, after the merge | 69 of 69 the same as `8d9a339` | the maintainer's |

## Still open

1. The suite was not run on Windows with these tools.
2. Nothing in this repository's checks compares the three copied tools with the app's. They were the same on this day.
3. REFERENCE.md doesn't say yet that restoring a backup replaces what storage held, that a wait on an error has no event, or that the page answers `fault` at once when more than 100 messages wait. Closed by [0.20.5](release-0.20.5.md): it says all three.
4. For a computer that was removed from the board, `computer` in the work record holds an internal id and not a name. Closed by the app in 0.20.5: it is the name, or `null`.
