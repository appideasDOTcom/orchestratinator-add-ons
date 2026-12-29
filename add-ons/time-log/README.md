# Time Log

Shows how long each of your agents worked, by client and floor, so you can bill for it.

Time Log adds a window to your board. It has no tools for your agents, and it sends nothing anywhere.

## What it does

- **Pick a period:** today, this week, last week, this month, last month, or dates of your own. Weeks start on Monday, and days are your own, in your time zone.
- **See each agent's time:** how long it worked, and how long it waited for a person's answer or on an error.
- **Choose what you bill:** working time, waiting time, or both.
- **Name your clients.** Press **Add client** beside a floor and type a name. Floors can share a client, and each client gets a total. A client stays with its floor when you rename the floor.
- **See about how many tokens** each agent used.
- **Save it as a CSV file** for a spreadsheet or an invoice, with one line a day for each agent. It holds the same minutes as the window, and the exact number of tokens. If your spreadsheet separates with semicolons, it can open the file as one column. Import the file instead, as comma-separated with a point for decimals.

## Set it up

Press **Add**. There is nothing to fill in.

**It starts empty.** Your board records when agents work only while Time Log, or another add-on that reads the record, is added. The board keeps each day for 400 days, also after you remove Time Log.

**Deleting a floor deletes its times,** at once and for good. Save the file first if you still have to bill for it.

## How the time is counted

- **Several agents at once are each counted.** Three agents that work through the same hour are three hours, so a day can come to more than 24.
- **Times are rounded once,** to the minute, for each agent, floor and day. Every total adds those rounded numbers, and the file has the same ones.
- **A turn that is still going** counts up to now. The window reads the record again about once a minute.
- **A turn over midnight** is split between the two days. Its tokens go to the day it ended.
- **Waiting goes on until somebody answers,** nights included, as long as the computer is awake. A question left for 14 hours is then 14 hours of waiting, and so is an error nobody clears. Look at it before you bill waiting time.
- **A computer's sleep isn't counted** when it lasts a minute and a half or more. A shorter one can be. The last half minute before a long sleep can be missing too.
- **Short turns nobody typed count too,** such as when an agent reads a notice from the board. The record doesn't say which turns those are.

**It doesn't count** your own time, or agents you run in an editor or a terminal.

## The tokens

The window rounds them to a tenth of a million: 11.1M is about 11.1 million. Its totals add the rounded numbers, and round what is behind every "<0.1M" together. So a total can be off by up to 50,000 for each agent in it, on each floor. The file has the exact numbers.

**Text counts each time it is read.** An agent reads the conversation so far again at each step, so the number grows fast. It doesn't tell you what the tokens cost.

A "–" means that no tokens were reported. It doesn't mean that none were used. Only agents on the computer that has Time Log report them, and only when a turn ends. A turn that was already going when you added Time Log brings all its tokens, but only the minutes since then. A total adds the tokens that were reported, so it can be less than the whole.

## Other people's agents

If you invite people to a floor, their agents on it are in the record too. Time Log shows those agents' names and their time, and counts it in the totals. The name of the computer an agent ran on is in the file. When two agents on a floor have the same name, the window shows each one's computer beside it. If that doesn't tell them apart, it shows each agent's id on the board, and the file has that id after the name.

## What it keeps, and what it connects to

It connects to no service.

Your choices and your clients' names are kept on your board as plain text, and are in your board's backups. With each client goes the number and the start time of one turn on its floor, which is how it stays with a floor you rename. Removing Time Log deletes them. The record of when your agents worked is the board's own, and stays.

## License

MIT
