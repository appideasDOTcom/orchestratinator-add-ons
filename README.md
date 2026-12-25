# Orchestratinator add-ons

**Give your agents new tools, and your board new windows.**

This is the public list of add-ons for [Orchestratinator](https://appideas.com/orchestratinator/), the app for running a team of Claude Code agents. An add-on can do one or both of these:

- **Connect your agents to another service.** Its tools show up for the agents on the floors you choose.
- **Add a window to your board**, like Meetings and Needs you.

Every add-on here is free and open source.

## Get an add-on

1. Open its folder in `add-ons` and read its README.
2. Download the `.tgz` file and unpack it. You get one folder.
3. In Orchestratinator, open **Settings ▸ Add-ons** and add that folder.

Orchestratinator shows you what the add-on does before you add it, including whether it runs a program on your computer. Every file is plain text, so you can also read all of it here first.

## Make an add-on

An add-on is a folder with a few text files. You need [Node](https://nodejs.org) 24 or later, and there is nothing else to install.

1. **Copy the template.** Fork and clone this repository, then copy its `template` folder to a place outside it.
2. **Make it yours.** Start with `addon.json`: the id, name, version, description and author. Then change the two parts, and read their comments as you go:
   - `connector.js` is a small program that gives agents their tools.
   - `view.html` is the window. It already has Orchestratinator's look, in light and dark.

   If you only need one of them, delete the other file and its entry in `addon.json` (`server` or `view`).
3. **Check it.** This tells you what to fix, in plain words. It starts your connector but calls none of its tools:

   ```
   node tools/validate.mjs ../my-add-on
   ```

4. **Try one tool.** This prints what an agent would read. The call is real, so whatever the tool changes at the service really changes:

   ```
   node tools/call.mjs ../my-add-on echo '{"text": "hi"}' --set key=anything
   ```

   `--set` fills in a setting. For a real key, `--set-env key=MY_KEY` reads it from your environment variable `MY_KEY`, so it's never part of the command.

   No account to test with? Run a small server of your own and add `--stand-in <port>`. Requests your connector makes with `fetch` go there instead, and `tools/stand-in.cjs` shows how they arrive.
5. **Try it in Orchestratinator.** Add your folder in **Settings ▸ Add-ons**. After a change, add it again: it replaces the last one and keeps its settings.

## Share it

1. **Pack it.** This makes your folder in `add-ons` and updates `index.json`, so you never edit either by hand:

   ```
   node tools/pack.mjs ../my-add-on
   ```

   Changed something before sharing it? Pack it again with `--again`.

2. **Open a pull request** with that one folder and `index.json`, and nothing else. The same checks run on it.

**To update it,** raise the version in `addon.json`, then pack it and open a pull request again. A version that is already listed never changes.

## What an add-on needs

| | |
|---|---|
| **Files** | `addon.json`, `README.md` and `LICENSE`, plus a connector, a view or both |
| **Name** | 24 characters at most |
| **Description** | One sentence, 80 characters at most |
| **Icon** | Optional. One SVG with the view box `0 0 24 24`, and no text or script in it |
| **Connector** | One JavaScript file, 1 MB at most, using only what comes with Node |
| **View** | One HTML file, 1 MB at most, with its script and style inside it |
| **License** | An open source license that fits with the GPL, such as MIT, Apache-2.0 or GPL-3.0. The check lists them all |

Three things we ask:

- **Keep it free.** Your README can link to your own website, including one that sells something.
- **Name every site it connects to**, under `sites` in `addon.json`. People see that list before they add it. If people type an address into a setting, refuse any that is not under `sites` before you send a request, and never follow a redirect with a key in the request.
- **Use another company's name if you need it, never its logo.** "Jira" tells people what an add-on connects to. Draw an icon of your own, and keep the logo out of your window too.

## Everything else

The [reference](REFERENCE.md) has every field, what a connector can and can't do, a view's messages, and how an add-on should look and read. Read its part on [the connector](REFERENCE.md#the-connector) before you write one.
