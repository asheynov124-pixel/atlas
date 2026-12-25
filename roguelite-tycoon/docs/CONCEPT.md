# MOONWRACK: locked concept
(Overrides docs/PITCH.md, where the market was called "the Brim". The game and the market are now both called **Moonwrack**. "The brim" stays as the word for the sixth ring.)

One night in a long while the sea goes out too far. On the bare seabed a market opens: Moonwrack. You run a stall with one bottle and one coin, selling what cannot be sold anywhere else. The Moon is the landlady, holding the sea back, and she wants paying. Twelve tolls to dawn. Miss them and the tide comes in.
Tone: greed, a held-back sea, rude and funny backers. No greetings-card whimsy. The grandmother story arrives slowly, between runs.

## The sentence the whole game hangs on
**STALL x RING x CROWD.** Every sale is shown as that sum.
- **STALL**: total worth of the wares you have stocked. This is the clicker/tycoon layer (AdVenture Capitalist's itch). A ladder of about ten wares (a breath on a window, first frost, fog, thunder, an August, a first kiss, a shadow, a birthday, the colour blue, the sea). Each is bought in quantity (x1 / x10 / next milestone / max), costs grow exponentially, and milestones (10, 25, 50, 100...) DOUBLE that ware with a big moment. The next unaffordable ware always shows as a silhouette with its price.
- **RING**: hold to fill, let go to sell. Each of six rings doubles: 1,2,4,8,16,32. The sixth is the brim; past it the glass cracks. A quick tap is a one-ring sale, so tapping like a clicker works from the first second. Different wares give the bottle a different climb and tell. The crack is ALWAYS announced, never random.
- **CROWD**: a gold line on the glass marks what this customer asked for. Release on the line = HONEST: crowd grows by 1 (dead-centre = TRUE: more). Under the line: paid, no growth. Past the line = GREEDY: each ring past costs a SHARE of the crowd (about 10-14% per ring, at least 1), so greed still hurts at a crowd of 400. Crack = no money, big share of the crowd gone. Neither "always honest" nor "always brim" may be the best policy; simulations must prove it.
- **HANDS**: each ware can be given a Hand (a black paper hand, long-fingered, rolled cuff), which sells that ware by itself on that ware's own cycle, copying the player's pour. A Hand copies the last HONEST-or-better pour by default and never changes the crowd unless a perk says so, so passive income is a copy of your own skill. Visible cycle bars filling and paying is the idle joy.
- **SHELF**: put a bottle by to age; it doubles on a clock to a cap; sell when you dare. Dormant until unlocked in-run by a perk or by reaching act 2 (first run: when Grandmother Lees is met).
- **DEBT**: owe the Moon. Dormant until Tam Nobody is met.

## Run shape (about 25 minutes, 12 legs, 3 acts of 4; the 4th leg of each act is a boss)
- A leg is a stretch of trading, about 75-95 s, against a TOLL paid from the money you are holding. Investing against saving is the constant tension. You may PAY THE MOON EARLY the moment you can afford it: time left turns into **pearls** (the in-run token currency: rerolls, gilding a perk, mercies, black-market stalls). Early legs shorter.
- Miss a toll: the Moon takes what you have and puts out one of your three **lamps**. No lamps: the sea comes in. A lamp can be relit at some stops.
- Between legs: draft (one backer offers three perks, pick one), then the LANE (branching map; two rows clearly visible, farther ones as colour only). Stops: a backer's table, two at one table, strange weather, the crooked path (harder toll, two perks), pawn-stall, the swap, a crisis, a gamble with stated odds, the rock pool, your own **lost stall** from the last failed run, lamp still lit, holding one perk from that run.
- Numbers: 1 coin at second 0; about 1,000 at 60 s; about a million by the end of act 1; trillions by the end of act 2; past 10^24 in a strong act 3. Something new every 10 s in minute one and a visible jump at least every 20-30 s all run. Minutes 2-6 climb steepest.
- Crack is taught early with a cheap funny break before it can hurt.

## Backers (7) and perks
Brack (POUR), Grandmother Lees (SHELF), Pim and Odd (CROWD), Crake (BREAKING), Tam Nobody (DEBT), Oriel (HANDS), the Hare (WAGERS). Each is identified by what covers or replaces their eyes/face. **8 perks each = 56, plus at least 14 PACTS that need two named backers = 70+.** Every perk is ONE plain sentence that changes a rule. No "+10%". Perks can be GILDED once (the same rule, pushed further). About 12-14 perks in a run. Backers warm to you (favour) and offer rarer perks. Limits on multipliers are visible in the sentence.
Test each perk must pass: it changes what the thumb does, when you let go, what you buy, or what counts as success.

## Bosses (each has at least two answers inside the normal verb; no build arrives dead)
Act 1, chosen by your ledger: THE GLUT (crash: your best ware floods; each sale cheapens it), THE FOLDED HANDS (strike), THE DAMP (rot for shelf-hoarders), THE CALLING-IN (creditors in the queue). Act 2: THE STALL OPPOSITE (a rival who copies your pours eight seconds late, and your perks). Act 3: THE BUYER (hostile takeover: a vast calm hand buys pieces of your stall and you cannot refuse, only choose the order; spend the flood buying the lanes of the market before it owns you). High tides: two at once; the Moon's Audit.

## Between runs
Grey dawn at a tea stall made of an upturned boat. Backers sit there off duty and REMEMBER: how you lost, whom you snubbed, what combination you ran. Currency **sand** buys vessels (starting characters that alter the verb), trust of new backers, small permanent rules, and clues. Your grandmother's hollow outline fills in one lot per win. The turn: the coin you spend in second two of every run is the coin she was paid for her memory of you. True ending: begin a night and do not tap the coin.
Vessels: the Errand Girl (plain), the Thimble Boy (two rings, fills in a blink), the Drowned Clerk (starts in debt), the Bell-Diver (huge urn, eight seconds, twelve rings), the Glass-Eater (starts cracked). After the ending: twelve Spring Tides (each adds a rule), and a daily night on a shared seed.

## Technical shape
- `src/core/`: pure, seeded, deterministic, JSON-serialisable state; no DOM, no Date, no Math.random. Fixed 50 ms tick. Same seed + same inputs = same run.
- `src/art/`, `src/ui/`, `src/audio/`: read the core's view and its event stream; never change the rules.
- `node tools/build.mjs` makes one self-contained `dist/index.html`.
