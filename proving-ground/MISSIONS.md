# Missions

Ten ways off the screen, in five lanes. Each one has its Loop (Sense, Decide, Act, Score, Guard),
a needle worth knowing before you start, and a first move small enough to do this week.

Lanes: **Money** (1, 3, 10) · **Mastery** (2, 9) · **Practice** (4, 5, 6) · **Body** (7) · **Property** (8)

---

## 1. Schwab Copilot

Fewer, better, cheaper trading decisions, made by a system that never gets bored, never
revenge-trades and never forgets a wash sale. Full brief: [`schwab-copilot/`](schwab-copilot/).

## 2. WSOP Coach

Cash in a 2027 World Series of Poker bracelet event; the moonshot is winning one. From New
Jersey, some of that fight happens on your couch. Full brief: [`wsop-coach/`](wsop-coach/).

---

## 3. Tax Alpha Desk

**Harvest investment losses on purpose, keep every one of them, and time them for New Jersey.**

- **Score:** dollars of losses harvested *and kept* (not washed) times your marginal rate. Wash
  sales tripped: zero.
- **Sense:** tax lots and cost basis from Schwab; every other account in the household that buys
  securities (IRA, 401(k), a spouse's account).
- **Decide:** the model ranks lots by harvestable loss and proposes a replacement holding; code
  checks the 61-day window across all accounts. Whether two funds are "substantially identical"
  is a gray zone the IRS has never mapped for funds, so the model flags those and you decide.
- **Act:** sell and replace in one session, each order through the governor.
- **Guard:** the governor's wash-sale rules. The window covers your IRA (Rev. Rul. 2008-5: a loss
  washed by an IRA purchase is gone for good, not deferred) and your spouse's purchases (IRS
  Publication 550).
- **The needle:** New Jersey allows no carryback or carryover of losses, and a net loss in one
  income category cannot offset income in another (NJ-1040 instructions). Federally, unused
  losses carry forward forever. So a harvest is worth the most in a year when you also realize
  gains for it to absorb; harvest in a gainless year and only the federal return benefits.
- **First move:** export Schwab's realized and unrealized gain/loss report; list every lot down
  more than $500.

## 4. Hot Bench

**A voice-driven appellate panel that interrupts you, so the real one cannot rattle you.**

- **Score:** real arguments delivered. In practice: seconds from question to first word; share of
  answers that begin "Yes" or "No" before the explanation; times you get back to your theme;
  filler words per minute.
- **Sense:** your brief, the other side's brief, the record excerpts you would cite; audio of
  each practice round.
- **Decide:** three judges with different temperaments. One reads the statute aloud and asks
  where your reading is in the text. One asks what rule you want the court to write and who it
  will hurt next. One has read the record more closely than you have. The panel aims at the
  weakest pages of your brief and keeps pressing when an answer slides.
- **Act:** 20-minute rounds with real interruptions; afterward a transcript, a scorecard, and
  the three questions you fumbled turned into flashcards for the next morning.
- **Guard:** use public filings or redacted versions until a voice platform is vetted (house rule
  4). The panel generates questions; it never supplies facts or authority you have not checked
  (RPC 3.3).
- **Build path:** text first (judge prompts in Claude), voice second (a realtime voice agent),
  scoring third (transcribe the audio and count).
- **First move:** write the three judge personas; run one round on a brief you have already
  argued, whose questions you remember.

## 5. The Trenton Oracle

**Predict New Jersey Supreme Court outcomes after oral argument. Publish before the opinion.
Keep score in public.**

- **Score:** Brier score across predictions, against the naive baseline (always predict the
  historical affirmance rate). Secondary: subscribers; one invitation to write or speak.
- **Sense:** the argument calendar and argument video, the briefs, the Appellate Division opinion
  below; later, the Supreme Court's opinion.
- **Decide:** the model summarizes the question presented and what the justices pressed on, then
  gives a probability with its reasons. You adjust it and commit.
- **Act:** a short prediction note before the decision; a short post-mortem after.
- **Guard:** never a case you or your firm are in; check your firm's social-media and publication
  policy before the first public post. Calibration beats confidence.
- **The needle:** the Brier score is a proper scoring rule: reporting your true belief is the
  best possible strategy under it. It punishes the pundit's favorite move, which is sounding sure.
  Twenty honest 70%s are worth more than five loud calls.
- **First move:** pick the next ten argued cases and write the first ten predictions privately.
  Scoreboard before stage.

## 6. Rainmaker Radar

**A weekly list of five reasons to call people you already know.**

- **Score:** conversations held per month; referrals in; matters originated. That last number is
  the one partners remember at compensation time.
- **Sense:** CourtListener docket and search alerts (a new federal suit in your niche in the
  District of New Jersey; a classmate's company named as a defendant), contacts' job changes,
  firm news.
- **Decide:** the model matches events to people and drafts a three-line personal note. You pick
  which five go out.
- **Act:** five notes or calls a week, every week.
- **Guard:** it finds reasons to reach people you know; it never cold-contacts people in legal
  trouble (RPC 7.3). Conflicts are checked before any substantive conversation.
- **First move:** set one CourtListener search alert for your practice area in D.N.J. The
  CourtListener connector in this workspace can create it.

## 7. Built for Day 7

**Train the body that has to think clearly on day seven of the Main Event and day three of
trial.**

- **Score:** a spring 2027 race time (a half marathon is a good target), resting heart-rate trend,
  average sleep across the three nights before big days, and a two-minute reaction-time test
  before every poker or trading session.
- **Sense:** an Apple Health, Garmin or Oura export; your calendar (trial dates, WSOP dates).
- **Decide:** the model writes the week's training plan and rewrites it when sleep or the
  calendar breaks.
- **Act:** the workouts, and the cross-mission link: a short-sleep night lengthens the trading
  cooldown and caps the next poker session.
- **Guard:** not medical advice. Pain goes to a professional, not a prompt.
- **The needle:** this mission is where the space becomes one system. Your body's data is an
  input to the trading governor and the poker plan, because a tired brain makes the same mistakes
  at a card table and in a brokerage account.
- **First move:** export your health data once and have the model describe your baseline.

## 8. Two-Family Underwriter

**Underwrite two-to-four-family houses in Essex and Hudson counties like an analyst. Then buy
one.**

- **Score:** properties underwritten, offers made, one closing; afterward cash-on-cash return and
  debt-service coverage.
- **Sense:** listings, rent comparables, tax records, the town's rent-control ordinance, insurance
  quotes, existing leases.
- **Decide:** the model extracts the facts (rents, taxes, lease terms); code does the math (net
  operating income, cash-on-cash, break-even occupancy). Same split as everywhere here.
- **Act:** offers.
- **The needle:** New Jersey's Anti-Eviction Act (N.J.S.A. 2A:18-61.1) covers residential
  tenancies *except* "owner-occupied premises with not more than two rental units." Live in one
  unit of a three-family and two rental units remain: outside the Act. Live in one unit of a
  four-family and three remain: every tenant has good-cause protection. One unit changes the risk
  profile of the entire deal. Also underwrite the rents the local ordinance actually allows, and
  remember you inherit the existing leases.
- **Guard:** the shot budget, set in advance; an inspection contingency every time.
- **First move:** underwrite ten listings: model extracts, spreadsheet computes, you sanity-check.

## 9. Ironbound Fluent

**Conversational Portuguese or Spanish to the level of a real client intake, scored by someone
other than you.**

- **Score:** an outside rating (ACTFL OPIc), then one real intake conversation in the language.
- **Sense:** transcripts of daily voice sessions; your recurring errors.
- **Decide:** the tutor drills your error patterns and the vocabulary of the intakes you actually
  see (landlord-tenant, employment, accidents).
- **Act:** twenty minutes of conversation a day; one mock intake a week.
- **Guard:** court proceedings still need certified interpreters; competence (RPC 1.1) means you
  do not advise in a language beyond your level.
- **First move:** one twenty-minute voice session, then a self-assessment against the ACTFL scale.

## 10. Forecast Book

**Make calibrated calls on the economy (Fed decisions, CPI, payrolls), keep score, and only then
consider putting money behind them.**

- **Score:** Brier score over 50+ forecasts, compared with market-implied probabilities.
- **Sense:** data releases, market-implied odds, your notes.
- **Decide:** the model gathers base rates and the best argument on each side; you commit a
  number.
- **Act:** paper only at L0 and L1. At L2, small positions on a CFTC-regulated exchange.
- **Guard:** the law here is moving. In *KalshiEX LLC v. Flaherty* (3d Cir. Apr. 6, 2026), a
  divided panel affirmed an injunction barring New Jersey from enforcing its gambling laws against
  Kalshi's sports event contracts on preemption grounds; New Jersey petitioned for certiorari in
  September 2026. Economic contracts are the cleaner lane; check the status before money moves.
  Never trade a contract on anything you could know from the inside, court decisions in your own
  matters above all.
- **The needle:** this is the economics degree with a scoreboard attached: base rates,
  incentives, and a scoring rule that rewards honesty.
- **First move:** twenty forecasts, written down, before any account is opened.

---

## Moonshots, parked

- **Bill negotiator:** a voice agent that calls to lower insurance, phone and internet bills.
  Score: dollars saved per year.
- **Home-game ICM chop:** when a home tournament reaches the final three, `icm.py` already does
  the fair-deal math. Wrap it in a phone page and you are the most popular person at the table.
- **The 48-hour bear case:** any purchase over $1,000 waits 48 hours while the model writes the
  strongest argument against it. Score: money not spent and not missed.
