# Mission 1: Schwab Copilot

**Grow the account by making fewer, better, cheaper decisions, with a system that never gets
bored, never revenge-trades, and never forgets a wash sale.**

## The honest premise

Trading alpha is scarce, and the evidence is not subtle. Of Brazilians who day-traded futures for
more than 300 days, 97% lost money (Chague, De-Losso & Giovannetti, *Day Trading for a Living?*,
2019). In Taiwan, fewer than 1% of day traders could predictably profit net of fees (Barber, Lee,
Liu & Odean, *J. Fin. Markets*, 2014).

So the copilot's edge is the unglamorous one: position sizing, settlement rules, tax lots, and
the discipline to do nothing. The benchmark is a total-market fund held after tax. If six months
of shadow trading cannot beat it, the answer is the index fund, and the mission still won: you
learned it for free instead of for tuition.

## The Loop

| | |
|---|---|
| **Sense** | Schwab Trader API, read-only first: positions, balances, settlement, transactions. Plus your watchlist and thesis notes. |
| **Decide** | Claude proposes in a fixed format: symbol, side, size, limit, thesis, exit, and the line it must not skip: *what would prove this wrong*. |
| **Act** | L1: you place orders by hand, or not at all (shadow). L2 and up: governor-approved orders go through the API under a hard cap. |
| **Score** | After-tax return against VTI; proposals blocked and whether the block was right; rule breaches (must be zero); losses harvested and kept. |
| **Guard** | [`governor.py`](governor.py). Code that can say no, checked before anything reaches a broker. |

## What is built: the governor

`governor.py` takes a proposed order, your constitution and your account, and returns APPROVE or
BLOCK with every reason. It never talks to a broker. Standard library only.

It fails closed. Anything missing, misspelled or unreadable blocks new risk and names the field; to
switch a rule off, write `null` instead of leaving it out. An order that only reduces risk (selling
what you hold, or buying back a short) still passes with a warning, unless the unreadable part is
one that order itself depends on, such as the restricted list.

| Check | What it stops |
|---|---|
| restricted list | trading a firm client, an adversary, anything you might know from the inside |
| universe | tickers you never chose, once you list the ones you do |
| options, short sales | always: the governor cannot size them yet, so no setting allows them. An option contract's symbol counts as an option whatever the order calls it |
| limit orders only | a fast market filling you at a price you never agreed to |
| order size, position size | one idea quietly becoming a third of the account |
| daily loss stop | after the stop, only orders that reduce risk pass until tomorrow, even if the account bounces |
| account age | new risk judged on numbers more than 15 minutes old (`max_account_age_minutes`), or not from today |
| tilt cooldown | new risk within N minutes of closing a loser |
| order throttle, trading window | overtrading; the opening and closing scramble; weekends, NYSE holidays and 1 p.m. closes (tables for 2026 to 2028; any other year blocks new risk) |
| buying power, good-faith | cash-account trades that break settlement rules |
| wash sales | rebuying inside the 61-day window; rebuying in an IRA (the loss is deleted, Rev. Rul. 2008-5). Selling at a loss after a recent buy gets a warning, a strong one if that buy was in an IRA |
| account type | a buy in an account whose name it does not know. It knows taxable, ira, roth_ira, 401k and their usual spellings |

The easiest way in is the app: [`../apps/trade-governor.html`](../apps/trade-governor.html), the
same rules on an order ticket you fill in and tap, on a phone or a laptop. The command line does
the same checks. To practise on the example files, from the repository root on a Mac (the command
is `python3`):

```
python3 proving-ground/schwab-copilot/governor.py demo
python3 proving-ground/schwab-copilot/governor.py check buy 4 VTI 300 --now 2026-12-07T10:20
python3 proving-ground/schwab-copilot/governor.py check buy 1 TSLA 400 ira --now 2026-12-07T10:20
python3 proving-ground/schwab-copilot/governor.py check '{"symbol":"VTI","side":"buy","qty":4,"limit_price":300}' --now 2026-12-07T10:20
cd proving-ground/schwab-copilot && python3 -m unittest -v
```

`--now` sets the clock by hand to match the made-up account, and the output says so in capitals.
Leave it off for a real order: the governor then uses the real New York time and your own files.

A few lines of the demo:

```
-- Restricted name
BLOCK    buy 2 ACME @ 50
   [BLOCK] restricted-list: ACME is on your restricted list (firm clients, adversaries, ...).
   United States v. O'Hagan, 521 U.S. 642 (1997), was a law-firm partner trading on a firm
   client's deal. A bot does not know who your clients are unless you tell it here.

-- Rebuy after a loss (IRA)
BLOCK    buy 1 TSLA @ 400
   [BLOCK] wash-sale-ira: You sold TSLA at a $640 loss on 2026-11-20. Buying it back in a
   retirement account inside 30 days does not defer the loss, it deletes it (Rev. Rul. 2008-5, on
   IRAs).
```

A real order needs your own `constitution.json` and `account.json`. Copy the two `*.example.json`
files, take out `.example`, and put your own numbers in. Without them `check` gives no verdict: the
examples only serve `demo` and practice. Both are git-ignored (this repository is public). Every
`check` is appended to `journal.jsonl`, also ignored, which is also how the loss stop is remembered
until the day ends. The app's *Copy* buttons produce those same files, so the two stay
interchangeable.

`as_of` in `account.json` says when its numbers were true. Times are New York time; one with a zone
marker, such as `2026-12-07T15:15:00Z`, is converted. Orders you have placed that the numbers do not
show yet go in `pending_orders`, and count toward every limit until you take them out.

## Three things that changed in 2026

1. **The pattern-day-trader rule is gone.** The SEC approved FINRA's amendments to Rule 4210 on
   April 14, 2026, effective June 4, 2026: the $25,000 minimum and the "pattern day trader" label
   are replaced by intraday margin standards. Brokers have until October 20, 2027 to finish
   implementing; Schwab published its updated rules in July 2026. Two consequences. In a margin
   account the old wall is down. In a cash account, T+1 settlement still governs, which is why the
   governor checks good-faith violations. And when regulators remove a guardrail, you need your
   own more, not less.
2. **The API logs you out weekly.** Access tokens last 30 minutes; the refresh token lasts 7 days,
   and only a browser login issues a new one. A bot that "just runs" dies silently every week.
   Design for it: fail closed, and re-authorize on Scoreboard Sunday.
3. **Access takes days.** Individual developers register an app at developer.schwab.com and wait
   for approval. Apply first; build while you wait.

## Roadmap

| When | Rung | Work | Exit test |
|---|---|---|---|
| This week | L0 | Set your caps in the app's *My rules*; load any firm restricted list. Apply for API access. | constitution written; application in |
| Weeks 1–4 | L1 | Every idea, yours or Claude's, goes on the app's ticket before you place it by hand; tap *I placed it* or *I didn't*. The journal records verdicts next to what you did. | 4 weeks, zero breaches |
| After approval | L1 | A read-only connector writes `account.json` from Schwab (positions, balances, settlement dates, lots) via `schwab-py` or `schwabdev`. No order endpoints imported, so it cannot trade even by accident. | snapshot matches the Schwab site to the cent |
| Months 2–3 | L1 | The proposal step: Claude reads `account.json`, your watchlist and notes, and proposes orders in JSON; the governor rules; you decide. | proposals scored against VTI |
| Month 4+ | L2 | Governor-approved orders go out by API, one confirmation tap each, under a hard notional cap. Shorts, options and margin stay off. | a quarter beating the benchmark |

## Tripwires a lawyer should not trip

- **Inside information.** *O'Hagan* upheld the misappropriation theory against a partner whose firm
  represented a client in a tender offer. If your firm has a restricted list or pre-clearance
  policy, the governor enforces it in code, and the list stays out of this public repository.
- **Tax.** The wash-sale window runs 30 days on either side of a loss sale and reaches your IRA and
  your spouse's purchases. New Jersey allows no capital-loss carryover at all (see
  [Tax Alpha Desk](../MISSIONS.md#3-tax-alpha-desk)).
- **This is a seatbelt, not advice.** The governor enforces rules you wrote. Whether the rules are
  any good is what the scoreboard is for.
