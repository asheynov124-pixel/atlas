# Apps

Two tools you open, not run. Each is one self-contained web page: no install, no terminal, no
account. They work on a phone or a laptop and remember your entries in that browser only.

| App | What it does | Same logic as |
|---|---|---|
| [Trade Governor](trade-governor.html) | An order ticket. Fill it in and the governor stamps it APPROVED or BLOCKED, with every reason, against your rules and your account. A journal records what you did next, and an order you placed counts toward your limits until you update your numbers. | [`schwab-copilot/governor.py`](../schwab-copilot/governor.py) |
| [ICM Trainer](icm-trainer.html) | How good a hand must be to call an all-in near the money: the ICM bar, the chip-EV bar, and twenty hands ranked between them. Plus prize equity and a scored drill. | [`wsop-coach/icm.py`](../wsop-coach/icm.py) |

## As Mac apps

Both install as Mac apps from the **Claude desktop app**: open the app's page there and press
**Install as a Mac app** (or use *Install as app* in the page's menu). Each gets its own window,
Dock icon and menu bar menu. In the app:

| | Trade Governor | ICM Trainer |
|---|---|---|
| Menus | Governor menu: the four tabs on Command-1 to 4, *I just closed a losing trade* on Command-L | Trainer menu: the three tabs on Command-1 to 3, and the four practice spots |
| Dock badge | Minutes left on a tilt cooldown | Drill spots left today, out of 20 (about ten minutes) |
| Asks permission for | Notifications and a menu bar item, only when you press *Remind me when a cooldown ends*. The menu bar item keeps the app running with its window closed, so the reminder arrives when the cooldown ends. | Nothing |
| Also | *Print the journal*, for a paper record of what you checked and what you did | |

The poker app deliberately has no floating window, global shortcut or notifications. It is a
study tool for between sessions, and a device that sits beside a live game is what NRS 465.075
makes a felony.

Neither app asks for access to your files or the ability to run programs. One thing to know: the
installed app keeps its own saved data, separate from the copy in your browser, so use *Copy*
and *Paste a backup* once to move your rules, account and journal into it.

## Opening them

- **From GitHub:** open the file, choose *Download raw file*, then double-click the download. It
  opens in your browser.
- **On a phone:** use the copies Claude published for you (links in the chat), or host this folder
  the way Jelly Loop is hosted. Any static host works; there is no server code.

In the Trade Governor, *My account* asks you to confirm the numbers are right, as of now. After 15
minutes (your rule to change) they are old, and new risk is blocked until you confirm them again.
Orders that only reduce risk still pass, with a warning.

Your entries live in that browser's storage, on that device. Nothing is sent anywhere, which is
the point for a restricted list of firm clients. The flip side: a phone and a laptop each keep
their own copy, and clearing the browser's data clears them. Use the *Copy* buttons for a backup
on Scoreboard Sunday; the backups are the same JSON files the command-line tools read. Pasting one
in checks it first: an empty, damaged or different file is refused and nothing changes.

## How they stay honest

Each page keeps its rules in one block, `<script id="core">`, written line for line from the
Python. [`parity.mjs`](parity.mjs) runs thousands of random orders and tournament spots through
both and fails on the first difference, down to the wording of each reason. A third of the orders
are damaged on purpose: junk values, missing fields, misspelled names. It also checks how the Trade
Governor loads backups, adds up positions and counts placed orders. It runs on every push
(see `.github/workflows/proving-ground.yml`), and by hand with:

```
node proving-ground/apps/parity.mjs
```

On its first run it caught a bug in the Python: with no order count in the account, the governor
said "None orders already today."
