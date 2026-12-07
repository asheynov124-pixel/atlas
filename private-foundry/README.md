# Private Foundry

A phone-sized control room for the engines that run on your Mac. Each engine proposes, you
decide with your thumb, every decision is scored against what actually happened, and one red
button stops everything — for real, down to the solver process an engine left running.

Gemini designed it and wrote the build prompt. This is that build, run and tested, with the holes
in the spec patched. Each patch has its own check in `verify.py`, next to Gemini's original eight.

```
cd private-foundry
python3 verify.py                    # 20 checks, about 30 seconds, uses its own throwaway server
FOUNDRY_PIN=4831 python3 server.py   # pick your own PIN; then open http://127.0.0.1:8420
```

No dependencies. Python 3.10+ and its standard library, nothing to `pip install`.

## On your iPhone

1. On the Mac: `tailscale serve --bg 8420`. Tailscale gives you an `https://<mac>.<tailnet>.ts.net`
   address that only your own signed-in devices can reach.
2. On the phone, open that address in Safari, then Share → Add to Home Screen.
3. It opens full-screen like an app. When the Mac is unreachable it shows the last known state
   under an "Offline" banner and disables every button, so you can't think you approved something
   that never arrived.

## The five bays

| Bay | Engine | Unit | Starts as |
|---|---|---|---|
| 1 · Dojo | WSOP hand review (voice notes + TexasSolver) | big blinds | SHADOW, **post-session only** |
| 2 · Schwab | SEC filings against market-implied odds | USD, $250/day cap | SHADOW, checked by the trade governor |
| 3 · Bids | Contractor bid dissector | — | LOCKED |
| 4 · Piano | By-ear piano coach | — | LOCKED |
| 5 · Parcels | Distressed parcel radar | — | LOCKED |

Bays 3–5 unlock only after Bay 1 shows 30 profitable shadow days. A day counts only when that
day's approved trades have **settled** and made money in total. An estimate at approval time
never counts.

## How a card moves

1. An engine POSTs a card: a thesis, an edge, a quote, a deadline.
2. The server checks it before you ever see it. Is the bay armed? Does the trade governor clear
   the ticker? For Bay 1, did the session already end? Would it break today's cap?
3. Your phone shows the card with a countdown. **Hold 1.5 s to approve** (a tap does nothing).
   To pass, tap PASS and give a reason: thin edge, bad timing, or bad data.
4. Approve or pass, the card lands in the shadow ledger, priced at the side of the spread you'd
   actually trade at: buys at the ask, sells at the bid, never the midpoint. Passed and expired
   cards are graded too. Your filter gets a report card as well as your picks.
5. When the event resolves, settle the row (once) with what it made. Only then can the day count.

## The kill switch

There are three ways to pull it, and they all do the same thing:

- **Phone:** KILL ALL, then HALT NOW.
- **Any terminal on the Mac:** `touch private-foundry/data/FOUNDRY_HALT.lock`. A sweeper thread
  sees it within a second, and it is enforced even if the server was down when you touched it.
- **HTTP:** `curl -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:8420/api/kill`

A kill writes the lockfile and halts every bay. It kills every pending card and refuses new ones
with 423 Locked. Each registered worker gets SIGTERM, then SIGKILL half a second later. If the
worker leads its own process group, the whole group goes too, so the 16 GB solver it spawned
doesn't run on as an orphan. Before signalling, the server checks that each PID still runs the
command it registered with, because PIDs get recycled. It also refuses to signal itself or PID 1.

Re-arming takes a 3-second hold plus your PIN. Five wrong PINs in ten minutes lock re-arm for
ten minutes. Re-arm puts each bay back the way it was before the kill: a bay you had paused
stays paused, and a locked bay stays locked. A live bay comes back in SHADOW, never straight to
live.

## Writing an engine

`worker_example.py` is the pattern, under a hundred lines. Four rules:

1. Check the lockfile at the top of every loop, before touching the network.
2. Heartbeat with your PID, so the kill switch knows whom to signal.
3. Call `os.setpgrp()`, so the server can signal your whole process group.
4. Exit when the heartbeat reply says `"halted": true`, and on SIGTERM.

```
python3 worker_example.py --bay schwab-desk
python3 worker_example.py --bay wsop-dojo --spawn-solver --interval 2   # watch rule 3 work
```

## API

Every POST must be `Content-Type: application/json`. That isn't pedantry: it is the CSRF guard.

| Method & path | What it does |
|---|---|
| `GET /api/state` | Everything the phone renders |
| `GET /api/health` | `{"ok": true, "halted": false}` |
| `GET /api/audit/verify` | Re-walks the hash chain over the audit trail |
| `GET /api/cards/<id>` | One card and its ledger row |
| `POST /api/cards/ingest` | New card (fields below). Retries with the same `idempotency_key` return the same card |
| `POST /api/cards/<id>/decide` | `{"action":"APPROVE"\|"PASS","idempotency_key":…,"pass_reason":…}` |
| `POST /api/cards/<id>/quote` | `{"bid":…,"ask":…}`: a fresh market, so approval is scored at the price you faced |
| `POST /api/bays/<id>/heartbeat` | `{"worker_pid":…,"sensor_latency_ms":…,"oauth_expires_at":…}` |
| `POST /api/bays/<id>/toggle` | Bay breaker: pause (kills that bay's cards) or re-arm |
| `POST /api/ledger/<id>/settle` | `{"outcome_net": 7.25}`, once per row |
| `POST /api/kill` | Master kill |
| `POST /api/rearm` | `{"pin":"…"}` |
| `POST /api/admin/simulate-card` | A sample card, for testing the controls |
| `POST /api/admin/clean-slate` | Deletes sample data only |

Card fields: `bay_slug`, `idempotency_key`, `title`, `thesis` (required); `side` (BUY/SELL), `qty`,
`signal_bid`, `signal_ask`, `edge_pct`, `fee_drag_usd`, `risk_usd`, `ttl_sec` (default 900),
`deterministic_summary`, `unit_label`; `order` and `related_symbols` (these go through the trade
governor); `session_ended_at` (unix seconds, required for Bay 1).

```
curl -X POST http://127.0.0.1:8420/api/cards/ingest -H 'Content-Type: application/json' \
  -d '{"bay_slug":"schwab-desk","idempotency_key":"edgar-0001","title":"8-K vs. contract price",
       "thesis":"Two plain sentences.","side":"BUY","qty":100,"signal_bid":0.41,
       "signal_ask":0.43,"edge_pct":6.5,"risk_usd":43,"fee_drag_usd":0.70,"ttl_sec":300}'
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `FOUNDRY_PIN` | `2027` | Four-digit re-arm PIN. The default is printed in a public repo. Set your own. |
| `PORT` / `HOST` | `8420` / `127.0.0.1` | Keep `HOST` on loopback and let `tailscale serve` do the exposing |
| `FOUNDRY_DATA_DIR` | `./data` | SQLite database and the halt lockfile |
| `FOUNDRY_GOVERNOR_DIR` | `../proving-ground/schwab-copilot` | Where `governor.py` lives. If it's missing, governed cards are refused with 503 |
| `FOUNDRY_ALLOWED_HOSTS` | (none) | Extra `Host` headers to accept, beyond localhost and `*.ts.net` |
| `FOUNDRY_ACCESS_LOG` | off | Set to `1` to log every request |

The first run seeds a month of fictional history (made-up tickers, made-up hands) so the
scoreboards have something on them. Settings → Clean slate removes the seed data and leaves your
own data and the audit trail alone.

## What changed from Gemini's spec, and why

| Gemini's spec | The problem | This build |
|---|---|---|
| Use Bay 1 "from a tournament break hallway" | Nevada makes it a felony to use a device to analyze strategy for a game in progress (NRS 465.075). A break between levels is arguably still the same game | Bay 1 refuses any card without a finished session |
| "Nobody outside your Tailscale devices can see that address exists" | Every HTTPS certificate is published in Certificate Transparency logs, `ts.net` names included. The name is public, the port isn't | CSRF guard, Host allowlist (DNS rebinding), CSP, no path traversal |
| "Sell at the bid" scoring | The schema had no buy/sell column, so the rule couldn't be implemented | `side` on cards and ledger rows |
| 30-day gate | Nothing ever incremented the counter. The gate could never open | Counted from settled ledger rows |
| Daily risk cap | Never reset, so it was a lifetime cap | Computed from today's approvals; resets at midnight |
| Cap checked at ingest | Two cards can each fit and together blow the cap | Checked again at approval, atomically |
| `outcome_net_usd`, `settled_at` | In the design, missing from the build prompt | Restored, with a settle endpoint |
| "Tamper-evident" event log; Clean Slate wipes the database | Neither was true | SHA-256 hash chain, append-only triggers, Clean Slate removes sample rows only |
| SIGTERM each worker PID | Orphans the solver it spawned; a recycled PID kills a stranger | Process-group kill, command-line check, SIGKILL fallback |
| Lockfile as the out-of-band kill | Nothing read it. Touching it did nothing | Swept every second and at boot |
| Re-arm sets every bay to SHADOW | Hardcoded; a paused bay came back armed | Restores the mode before the halt, never LIVE |
| 4-digit PIN | 10,000 guesses, no limit | Five tries, then a 10-minute lockout |
| `navigator.vibrate` for haptics | iOS Safari doesn't have it | iOS 17.4+ switch-input trick, best effort |
| Web Push "needs a paid Apple certificate" | Wrong since iOS 16.4: Web Push uses VAPID keys, no Apple account. The real blocker is that Python's standard library has no ECDSA to sign them | Not built; see below |
| Governor "wired in" | It wasn't | Every card that names an `order` or a ticker goes through `governor.py`, and is refused if the governor is missing |

## Honest limits

- **The hash chain catches edits, not deletions from the end.** Anyone with your disk can drop
  the newest events or rebuild the whole chain. If that matters, send the head hash somewhere
  else daily, like an email to yourself.
- **Nothing here places a real order.** `LIVE_CAPPED` exists as a mode, but no code path executes
  a trade. Going live means a broker integration and another round of review.
- **The second price check is only as real as your feed.** Without a worker posting
  `/quote`, approval is scored at the engine's quote, and the ledger row says so.
- **No push alerts.** Options in order of effort: ntfy.sh (one HTTP POST), Pushover, a Telegram
  bot, or real Web Push with the `cryptography` package, which ends the zero-dependency rule.
- **Bays 3–5 are Gemini's placeholders.** They don't match the missions in `proving-ground/`, and
  the 30-profitable-day gate is a different test from proving-ground's L1 rule ("4 weeks of
  journal, no guard breaches"). Pick one.

## Start it at login (optional)

Save as `~/Library/LaunchAgents/com.atlas.foundry.plist`, fix the paths, then run
`launchctl load ~/Library/LaunchAgents/com.atlas.foundry.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.atlas.foundry</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/python3</string><string>/Users/YOU/atlas/private-foundry/server.py</string>
  </array>
  <key>EnvironmentVariables</key><dict><key>FOUNDRY_PIN</key><string>4831</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
```

## Files

`server.py` HTTP API, kill switch, sweeper · `db.py` schema, scoring, hash chain, seed data ·
`public/` the PWA (no build step, no framework) · `make_icons.py` draws the app icons in pure
Python · `worker_example.py` the engine pattern · `verify.py` the 20 checks.
