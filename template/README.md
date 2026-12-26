<!--
  This becomes your add-on's own page, and it is the first thing people read.
  Keep the headings, and replace what is under them. Delete these comments.
  Pictures are not packed with the add-on. To show one, link to it by its https address.
-->

# Sample

<!-- One or two sentences: what someone can do with it that they could not do before. -->

A small add-on to copy and make your own. It gives agents four tools and adds a window to the board.

## What it does

<!-- What people can ask their agents to do, in their words. Then what the window shows, if there is one. -->

- Ask an agent to use **echo**, and it gets your text back with a greeting in front.
- Ask an agent to use **whoami**, and it says whether a key is saved. It never shows the key.
- Ask an agent to use **page_title**, and it fetches a page at `example.com` and gives its title.
- Ask an agent to use **check**, and it says whether the key is accepted and whether `example.com` answers.
- Type in the **Sample** window and press **Echo** to run the same tool yourself.

## Set it up

<!-- Every setting, by the name people see. For a key, say exactly where to get one. -->

| Setting | What to put there |
|---|---|
| **Greeting** | Any word. It starts as "Hello" |
| **Key** | Any text. Type `bad` or `down` to see how a refused key or an unreachable service looks |

## What it connects to

<!-- Every site it talks to, and what it sends there. Say so if there are none. -->

Only `example.com`. **check** asks it for its front page, and **page_title** for the page an agent names. Neither sends it your key. The window has a link to it.

## License

<!-- The same license as in addon.json and the LICENSE file. -->

MIT-0
