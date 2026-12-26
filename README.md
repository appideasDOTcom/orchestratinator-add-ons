# Orchestratinator add-ons

**Give your agents new tools, and your board new windows.**

Add-ons are extras for [Orchestratinator](https://appideas.com/orchestratinator/), the app for running a team of Claude Code agents. An add-on can do one or both of these:

- **Connect your agents to a service you use.** With an add-on for your issue tracker, your agents can look up an issue, file a new one and update it as they work.
- **Add a window to your board**, like Meetings and Needs you. It shows what its author made it for, such as the open issues in a project or a chart of your numbers.

Every add-on here is free and open source.

## Get an add-on

1. In Orchestratinator, open **Settings ▸ Add-ons**. This list is there.
2. Press **Add**, fill in what the add-on needs, and choose the floors that get it.

You stay in charge of it:

- **Before you add it,** you see what it does, including whether it runs a program on your computer. Every file is plain text, so you can also read all of it here first.
- **Only the floors you choose** get its tools.
- **A new version waits** until you press **Update**.
- **Turn it off or remove it** whenever you like. Removing it also deletes the keys you gave it.

## Make an add-on

An add-on is a folder with a few text files. You need [Node](https://nodejs.org) 24 or later, and there is nothing else to install.

1. **Copy the template.** Fork and clone this repository, then copy its `template` folder to a place outside it.
2. **Make it yours.** Start with `addon.json`: the id, name, version, description and author. Write a README of your own, and put your license's text in `LICENSE`. The template's own license, MIT-0, lets you pick any license on the list. Then change the two parts, and read their comments as you go:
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
5. **Try it in Orchestratinator.** Open **Settings ▸ Add-ons** and drop your folder there. After a change, press **Settings** on its card, then **Add again…**, and drop the folder again. It keeps its settings.

## Share it

1. **Pack it.** In your clone of the fork, make a branch and pack your folder there. This makes your folder in `add-ons` and updates `index.json`, so you never edit either by hand:

   ```
   git switch -c my-add-on
   node tools/pack.mjs ../my-add-on
   ```

   Changed something before sharing it? Pack it again with `--again`.

2. **Commit it, then check it** as the pull request will be checked:

   ```
   node tools/check.mjs --base origin/main
   ```

3. **Open a pull request** with that one folder and `index.json`, and nothing else. The same checks run on it, and then a person reads it. The reference says [what review refuses](REFERENCE.md#what-review-refuses).

   To take your add-on off the list, open an issue. A pull request can't remove one.

**To update it,** raise the version in `addon.json`, then pack it, check it and open a pull request again. A version that is already listed never changes.

## What an add-on needs

| | |
|---|---|
| **Files** | `addon.json`, `README.md` and `LICENSE`, plus a connector, a view or both |
| **Name** | 40 characters at most |
| **Description** | One sentence, 160 characters at most |
| **Icon** | Optional. One SVG with the view box `0 0 24 24`, and no text or script in it |
| **README and license** | Your own README, and the text of the license you name |
| **Connector** | One JavaScript file, 4 MB at most, using only what comes with Node |
| **View** | One HTML file, 4 MB at most, with its script and style inside it |
| **License** | An open source license that fits with the GPL, such as MIT, Apache-2.0 or GPL-3.0. The check lists them all |

Three things we ask:

- **Keep it free.** Your README can link to your own website, including one that sells something.
- **Name every site it connects to**, under `sites` in `addon.json`. People see that list before they add it. If people type an address into a setting, refuse any that is not under `sites` before you send a request, and never follow a redirect with a key in the request.
- **Use another company's name if you need it, never its logo.** "Jira" tells people what an add-on connects to. Draw an icon of your own, and keep the logo out of your window too.

## License

The tools and the pages here are GPL-3.0. See [LICENSE](LICENSE). The template is [MIT-0](template/LICENSE), and each add-on has a license of its own.

## Everything else

The [reference](REFERENCE.md) has every field, what a connector can and can't do, a view's messages, and how an add-on should look and read. Read its part on [the connector](REFERENCE.md#the-connector) before you write one.
