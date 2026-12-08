# Apps

Two tools you open, not run. Each is one self-contained web page: no install, no terminal, no
account. They work on a phone or a laptop and remember your entries in that browser only.

| App | What it does | Same logic as |
|---|---|---|
| [Trade Governor](trade-governor.html) | An order ticket. Fill it in and the governor stamps it APPROVED or BLOCKED, with every reason, against your rules and your account. A journal records what you did next. | [`schwab-copilot/governor.py`](../schwab-copilot/governor.py) |
| [ICM Trainer](icm-trainer.html) | How good a hand must be to call an all-in near the money: the ICM bar, the chip-EV bar, and twenty hands ranked between them. Plus prize equity and a scored drill. | [`wsop-coach/icm.py`](../wsop-coach/icm.py) |

## Opening them

- **From GitHub:** open the file, choose *Download raw file*, then double-click the download. It
  opens in your browser.
- **On a phone:** use the copies Claude published for you (links in the chat), or host this folder
  the way Jelly Loop is hosted. Any static host works; there is no server code.

Your entries live in that browser's storage, on that device. Nothing is sent anywhere, which is
the point for a restricted list of firm clients. The flip side: a phone and a laptop each keep
their own copy, and clearing the browser's data clears them. Use the *Copy* buttons for a backup
on Scoreboard Sunday; the backups are the same JSON files the command-line tools read.

## How they stay honest

Each page keeps its rules in one block, `<script id="core">`, written line for line from the
Python. [`parity.mjs`](parity.mjs) runs thousands of random orders and tournament spots through
both and fails on the first difference, down to the wording of each reason. It runs on every push
(see `.github/workflows/proving-ground.yml`), and by hand with:

```
node proving-ground/apps/parity.mjs
```

On its first run it caught a bug in the Python: with no order count in the account, the governor
said "None orders already today."
