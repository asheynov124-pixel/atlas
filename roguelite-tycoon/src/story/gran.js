// Your grandmother, sold off in twelve lots.
//   Eight come home one at a time, one for every night you win. Three are given back by people who have
//   had enough of them, as you get further down the lane, won or lost. The twelfth is her memory of you.
//
// How the coin works, so that nobody writes a line against it:
//   The twelfth lot went out ON APPROVAL. She was paid one coin, and never spent it: she put it in your pocket.
//   No sale is finished until the money is spent. You spend it every night, which tells the Moon the price will do.
//   It is not your sale to finish, so it stays open and the coin is back by morning. Leave the coin lying on the
//   plank and the price has been refused: then it was never a sale, and she knows you.
//   The old woman with the lantern, first in your queue every night, is what is left of her, walking.
import { talks } from './build.js';

const got = (id) => (f) => f.lotsRegained.includes(id);
const runs = (n) => (f) => f.runs >= n && !f.endingSeen;
const all = (f) => f.lotsRegained.length >= 11 && !f.endingSeen;
const LISTED = ['gran.list', 'gran.listwon'];

// Outline order. `by`: win (the next win brings it), gift (its scene brings it), end (the ending does).
// Never print this list as it stands: outlineOf(facts) hides what the player has not earned.
export const LOTS = [
  { id: 'foot', by: 'gift', name: "Her left foot's opinion of music",
    was: "It tapped through every tune, every meal and one funeral.",
    had: "Pim and Odd, who used it to keep the queue in step.",
    back: "The foot taps. It does not think much of the tempo." },
  { id: 'whistle', by: 'win', name: "Her whistle",
    was: "Two notes. It fetched you, the dog, and once a ferry.",
    had: "Brack, who called lightning down off the hills with it.",
    back: "Two notes, in the music, for good." },
  { id: 'coat', by: 'win', name: "The smell of her coat",
    was: "Wet wool, lamp oil, onions. You could find her in the dark by it.",
    had: "The Thimble Boy. He slept in it.",
    back: "That end of the bench smells of onions." },
  { id: 'temper', by: 'win', name: "Her temper",
    was: "It came up fast, broke one thing, and left her cheerful.",
    had: "Crake, for hardening glass.",
    back: "The outline folds its arms." },
  { id: 'hand', by: 'win', name: "Her left-handedness",
    was: "Every jug in the house poured the wrong way for everybody else.",
    had: "One of your own Hands. You have been hiring it.",
    back: "The outline picks up its cup. Left." },
  { id: 'fear', by: 'gift', name: "Her fear of the sea",
    was: "The only sensible thing she owned. Without it she kept coming back out here.",
    had: "The Bell-Diver. You need a little, or you forget to come up.",
    back: "The outline has moved to the landward end." },
  { id: 'joke', by: 'win', name: "The end of a joke",
    was: "She told it at weddings. She was asked not to.",
    had: "The Hare, who only ever got the first half.",
    back: "Two words. They were worth the wait." },
  { id: 'swearing', by: 'win', name: "Her swearing",
    was: "Nine good words, and a tenth she kept for herring.",
    had: "Tam Nobody, who bought it to stop it being used on him.",
    back: "Gulls give the bench more room." },
  { id: 'endings', by: 'gift', name: "The ends of her stories",
    was: "They fetched more than the beginnings. You grew up on beginnings.",
    had: "The Drowned Clerk, who had them filed.",
    back: "The goose gets what it was owed." },
  { id: 'sleep', by: 'win', name: "Her sleep",
    was: "Nine hours a night, sold in one piece, so somebody would be up when you coughed.",
    had: "Lees, who has been nodding off in it ever since.",
    back: "The outline snores like a saw in wet oak." },
  { id: 'name', by: 'win', name: "What she called you",
    was: "Two words. Nobody else would have given a button for them.",
    had: "Oriel, who kept nearly saying it.",
    back: "Small Change." },
  { id: 'memory', by: 'end', name: "Her memory of you",
    was: "All of it. One lot. She drove a hard bargain and got one coin.",
    had: "Nobody. It went out on approval.",
    back: "She knows whose coat that is." },
];
export const LOT_ORDER = LOTS.map((l) => l.id);
export const WIN_LOTS = LOTS.filter((l) => l.by === 'win').map((l) => l.id);
const GIFTS = LOTS.filter((l) => l.by === 'gift').map((l) => l.id);

// What has come home. A won lot is home from the win itself; a gift, once its scene has been heard.
export const lotsHome = (wins, seen, ended) => {
  const won = WIN_LOTS.slice(0, wins), gave = GIFTS.filter((id) => seen.includes('lot.' + id));
  return LOT_ORDER.filter((id) => ended || won.includes(id) || gave.includes(id));
};
// Twelve rows for the outline screen, with nothing in them the player should not know yet.
export const outlineOf = (f) => LOTS.map((l, i) => (f.lotsRegained.includes(l.id)
  ? { n: i + 1, id: l.id, home: true, name: l.name, was: l.was, had: l.had, back: l.back }
  : { n: i + 1, id: l.id, home: false, name: l.by === 'end' ? "Lot twelve. The label is blank." : l.name, was: null, had: null, back: null }));

// The first mornings: who the paper woman is, and how the buying back works.
const FIRST = talks('dawn', 'gran', [
  ['bench', 99, null, [
    ['narr', "A boat, upside down. Under it a kettle, a bench, and everybody who took your money."],
    ['narr', "At the far end of the bench there is a woman cut out of paper, with nothing in her."],
    ['brack', "SIT! It's morning! I hate it as well!"],
  ], { once: true, tag: 'gran' }],
  ['outline', 98, (f) => f.runs >= 2, [
    ['crake', "You have seen her, then. End of the bench. All edge and no middle."],
    ['brack', "That's your GRAN, that is! What's LEFT! She sold up out here! In BITS!"],
    ['crake', "Do not prod her. I prodded her."],
  ], { once: true, after: 'gran.bench', tag: 'gran' }],
  ['march', 97, (f) => f.runs >= 3, [
    ['oriel', "She had a child to feed, your grandmother. So every bad month she sold a bit of herself."],
    ['oriel', "You ate her whistle one winter. It got you as far as March."],
    ['pim', "And don't you look well on it!"],
  ], { once: true, after: 'gran.outline', tag: 'gran' }],
  ['list', 96, (f) => f.runs >= 4 && f.wins === 0, [
    ['tam', "Whoever bought a bit of her has it still. The Moon holds the receipts."],
    ['tam', "Finish a night and she tears one up. There are twelve. I can tell you who has eleven."],
    ['hare', "And the other one?"],
    ['tam', "I can tell you who has eleven."],
  ], { once: true, after: 'gran.outline', unless: LISTED, tag: 'gran' }],
  ['listwon', 96, (f) => f.wins >= 1, [
    ['tam', "You finished a night, so the Moon has torn up a receipt. Somebody must give back a bit of your grandmother."],
    ['tam', "There were twelve. I can tell you who has the others. Bar one."],
    ['hare', "Which one?"],
    ['tam', "I have just not told you."],
  ], { once: true, after: 'gran.outline', unless: LISTED, tag: 'gran' }],
]);

// The fair-play clues. Everybody hears all four before the turn: turn.coin waits for them.
export const CLUES = ['clue.old', 'clue.sale', 'clue.pocket', 'clue.lantern'];
const CLUE = talks('dawn', 'clue', [
  ['old', 95, runs(5), [
    ['hare', "Who's that old girl who's always first in your queue? Lantern. Bit of a stoop."],
    ['odd', "Breath on a window. Every night. Pays her coin, goes home."],
    ['oriel', "She never says who it's for."],
  ], { once: true, any: LISTED, tag: 'gran' }],
  ['sale', 94, runs(6), [
    ['brack', "I sold a man a gale on approval, and he's not SPENT his change! It's still blowing!"],
    ['tam', "No sale is finished here until the money is spent. People forget that."],
    ['tam', "I find it best not to remind them."],
  ], { once: true, any: LISTED, tag: 'gran' }],
  ['pocket', 94, runs(8), [
    ['narr', "You spent your one coin last night. This morning it is in your coat pocket again. It always is."],
    ['hare', "I've got a pocket like that. Only mine's the other way about."],
    ['narr', "Tam opens his mouth, and puts a biscuit in it."],
  ], { once: true, any: LISTED, tag: 'gran' }],
  ['lantern', 94, runs(9), [
    ['narr', "There is a lantern under your grandmother's end of the bench. It's wet. It wasn't there last night."],
    ['odd', "Sand on her shoes, too. Where does a paper woman go, to get sand on her shoes?"],
    ['hare', "Evens she's first in somebody's queue."],
    ['odd', "Don't look at ME. I only said shoes."],
  ], { once: true, after: 'clue.old', tag: 'gran' }],
]);

// Each lot coming home. Descending, so that a backlog still comes home in order.
const HOME = talks('dawn', 'lot', [
  ['whistle', 92, got('whistle'), [
    ['brack', "Here. Her whistle. I used it to fetch lightning down off the hills."],
    ['brack', "Best two notes I ever bought. Take it, quick, before I change my mind."],
    ['narr', "The outline whistles. The lightning sits up. So do you, and you couldn't say why."],
    ['brack', "HA! Works on you as well!"],
  ]],
  ['coat', 91, got('coat'), [
    ['lees', "The Thimble Boy had it, dear. He'd been sleeping in it. He hadn't a coat, only the smell."],
    ['crake', "He gave it up like a lamb. Then he asked me what a real one costs. With onions."],
    ['narr', "The end of the bench smells of wet wool and lamp oil."],
    ['lees', "There. Now somebody's sitting there."],
  ]],
  ['temper', 90, got('temper'), [
    ['crake', "Your grandmother's temper. I have been using it to harden glass."],
    ['crake', "Nothing toughens a pane like a woman who has been told to calm down."],
    ['narr', "The outline folds its arms. A cup throws itself off the boat."],
    ['crake', "Nine pieces."],
  ]],
  ['hand', 89, got('hand'), [
    ['oriel', "Your third Hand, the one that reaches across itself to pour. Didn't you ever wonder?"],
    ['oriel', "She sold the habit, and somebody cut a Hand to fit it."],
    ['hare', "You've been paying your own grandmother wages! Bad ones!"],
    ['narr', "The outline picks up its cup. Left."],
  ]],
  ['joke', 88, got('joke'), [
    ['hare', "I bought this joke off her cheap. It's got no end. I tell it anyway."],
    ['hare', "Woman marches down to the sea and shouts, give me back my husband! And the sea says..."],
    ['narr', "And for the first time the outline speaks. It says: 'Which one?'"],
    ['hare', "I've been telling that as a TRAGEDY."],
  ]],
  ['swearing', 87, got('swearing'), [
    ['tam', "I purchased your grandmother's swearing. A good deal of it was pointing at me at the time."],
    ['tam', "I have never used it. I have taken it out, some evenings, and looked at it."],
    ['narr', "The outline says something. A gull falls off the boat."],
    ['tam', "I had missed that one."],
  ]],
  ['sleep', 86, got('sleep'), [
    ['lees', "I ought to have said, dear. When I nod off like that, it isn't my age. It's hers."],
    ['lees', "She sold me her sleep, so there'd be somebody awake when you coughed."],
    ['narr', "The outline puts its head down and snores like a saw in wet oak."],
    ['lees', "Well. Now I'll have to find out what I'm like. It's been forty years."],
  ]],
  ['name', 85, got('name'), [
    ['oriel', "You know I have it. I keep nearly saying it. It's like carrying soup."],
    ['narr', "The outline turns round. 'Shut that door, Small Change, you're letting the weather in.'"],
    ['oriel', "That's it. That's the one. I won't ever say it again."],
    ['narr', "Then it says the same thing to the kettle."],
  ]],
  // Not won. Handed back, and it need not have been a good night.
  ['foot', 82, (f) => f.runs >= 5 && f.bestLeg >= 5 && !f.endingSeen, [
    ['pim', "A PRESENT! Your grandmother's left foot! Its opinion of music! We kept it on a cushion!"],
    ['odd', "We kept it in a bucket. It's kicked through the bucket. You have it."],
    ['narr', "At the end of the bench a paper foot starts to tap."],
    ['odd', "Look at it. It's judging the kettle."],
  ]],
  ['fear', 81, (f) => f.runs >= 7 && f.bestLeg >= 9 && !f.endingSeen, [
    ['brack', "Bell-Diver left you this! Your gran's fear of the sea! She says you need it more! It's DRIPPING!"],
    ['lees', "Without that she's walked out here every low tide for twenty years, dear."],
    ['narr', "The outline looks at the standing water. It moves to the other end of the bench, briskly."],
    ['lees', "First sense anybody's shown at this table."],
  ]],
  ['endings', 80, (f) => f.runs >= 9 && f.bestLeg >= 12 && !f.endingSeen, [
    ['crake', "The Clerk sends these up with his compliments. The ends of her stories. Damp, but in order."],
    ['oriel', "Did she ever finish the one about the goose that was owed money?"],
    ['narr', "The outline says: 'So the goose bought the inn and barred the lot of them. Go to sleep.'"],
    ['oriel', "I've had the front half of that for years. I thought the goose died."],
  ]],
]).map((e) => ({ ...e, once: true, tag: 'gran', any: LISTED }));

// Who she was. For the mornings with nothing else to bring home, which is most of them if you are losing.
const few = (n) => (f) => f.runs >= n && f.lotsRegained.length <= 5 && !f.endingSeen;
const WAS = talks('dawn', 'was', [
  ['bottle', 56, few(5), [
    ['oriel', "That bottle you pour from was your grandmother's. There's a chip in the rim. Who did that?"],
    ['narr', "You don't know."],
    ['oriel', "No. I've got nine people's memories of that chip, and they're all guessing."],
  ]],
  ['cup', 55, few(6), [
    ['lees', "We pour your grandmother one every morning, dear. Three sugars. It goes straight through her."],
    ['odd', "It goes straight through her on to ME."],
    ['lees', "It's only manners."],
    ['narr', "Odd moves his knees. It has never crossed his mind to suggest stopping."],
  ]],
  ['early', 54, few(7), [
    ['moon', "Your grandmother paid me on time for nineteen years. Then one night she paid me early."],
    ['brack', "What did you DO?"],
    ['moon', "I gave her a pearl. I thought it was good news."],
  ]],
  ['notch', 53, few(9), [
    ['hare', "That notch in your plank's your gran's. She hit it with a spoon when anyone said she looked tired."],
    ['odd', "It's a deep notch."],
    ['hare', "She looked VERY tired."],
  ]],
  ['jam', 52, few(10), [
    ['pim', "You used to come out here under her coat! Four feet, one coat! We thought she'd bought a HORSE!"],
    ['odd', "You had jam on you. I know, because then I had jam on me."],
    ['narr', "You remember the coat. You had thought it only ever went to the shops."],
  ]],
  ['door', 51, few(12), [
    ['crake', "She came to me for one pane of glass. By the time she had finished, I owed her a door."],
    ['tam', "She taught the Moon to count change. The Moon would prefer that I left that out."],
    ['moon', "I would."],
  ]],
]).map((e) => ({ ...e, once: true, tag: 'gran', any: LISTED }));

// What she is like half-filled, between the lots.
const HALF = talks('dawn', 'half', [
  ['fear', 58, got('fear'), [
    ['brack', "She's SCARED of the water now! I saw her shaking! And there's wet sand on her shoes AGAIN!"],
    ['lees', "She still goes out, then."],
    ['crake', "It used to be habit. Now she has to mean it."],
  ], { after: ['lot.fear', 'clue.lantern'] }],
  ['duet', 45, (f) => got('foot')(f) && got('whistle')(f), [
    ['narr', "The outline whistles and taps. They are not the same tune."],
    ['pim', "She has RANGE!"],
    ['odd', "She has two songs and she's winning."],
  ], { after: ['lot.foot', 'lot.whistle'] }],
  ['cups', 45, got('temper'), [
    ['crake', "We are down to four cups."],
    ['lees', "She was in a mood, dear."],
    ['crake', "I know. I laid them out for her."],
  ], { after: 'lot.temper' }],
  ['jug', 45, got('hand'), [
    ['brack', "LEFT-HANDED! I should have known by the PUDDLE!"],
    ['narr', "The outline goes on pouring the milk. All of it goes on Brack."],
  ], { after: 'lot.hand' }],
  ['wage', 46, (f) => got('hand')(f) && !!f.lastRun && f.lastRun.handsShare > 0.5, [
    ['hare', "The Hands made most of it last night. One of them's family. Did you tip?"],
    ['tam', "One would hope so. I say no more. I rarely do."],
    ['narr', "One of the Hands has left a very small bill under your saucer."],
  ], { after: 'lot.hand' }],
  ['which', 45, got('joke'), [
    ['hare', "Give me back my husband! WHICH ONE! Ha! It's the sea's face I like."],
    ['brack', "I don't get it."],
    ['crake', "You have been married three times, Brack."],
    ['brack', "...OH."],
  ], { after: 'lot.joke' }],
  ['herring', 45, got('swearing'), [
    ['narr', "A herring is put in front of the outline. Everybody waits."],
    ['narr', "The tenth word is said."],
    ['tam', "Worth every penny."],
  ], { after: 'lot.swearing' }],
  ['middle', 47, (f) => f.lotsRegained.length >= 6, [
    ['crake', "{Lots} lots home. She has a middle now."],
    ['odd', "She's had the last bun as well."],
    ['crake', "I said. A middle."],
  ]],
]).map((e) => ({ ...e, once: true, tag: 'gran', when: ((when) => (f) => !f.endingSeen && when(f))(e.when) }));

// The turn, on two mornings: the gap, then the coin. Hearing turn.rule is what lets the coin be refused.
const TURN = [
  ...talks('dawn', 'half', [['drains', 78, all, [
    ['crake', "Eleven lots. She is whole, near enough. There is one gap."],
    ['narr', "Your grandmother looks you straight in the face and asks if you've come about the drains."],
    ['crake', "That gap."],
  ], { once: true, after: ['lot.name', ...CLUES], then: 'turn.blank', tag: 'turn' }]]),
  ...talks('dawn', 'turn', [
    ['blank', 77, all, [
      ['tam', "I said I could account for eleven. I had hoped you wouldn't ask again."],
      ['tam', "The twelfth is her memory of you. The buyer's name is blank. I didn't blank it."],
      ['hare', "I've asked everyone who buys. I've asked people who steal. Nobody's got it."],
    ], { once: true, after: 'half.drains', tag: 'turn' }],
    ['coin', 76, all, [
      ['oriel', "That coin you begin every night with. Where did you get it?"],
      ['narr', "It was in your coat pocket, the morning she stopped knowing whose coat it was."],
      ['oriel', "Turn it over."],
      ['narr', "There is a face on the back, nearly rubbed away. A child. Two ears. A hat."],
      ['narr', "You used to have that hat."],
    ], { once: true, after: ['turn.blank', ...CLUES], then: 'turn.rule', tag: 'turn' }],
    ['rule', 75, all, [
      ['tam', "One coin, for all she knew of you. She never spent it. She put it in your pocket."],
      ['tam', "The lot went out on approval. There is no buyer. So the sale stays open, and by morning the coin is back."],
      ['hare', "And you've spent it in the first two seconds of every single night!"],
      ['tam', "Which tells the Moon, every night, that the price will do."],
      ['lees', "So tell her it won't, dear. Begin the night, and leave the coin where it lies."],
      ['brack', "Do NOTHING? That's the most frightening thing I ever heard!"],
    ], { once: true, after: 'turn.coin', tag: 'turn' }],
    ['nerve', 60, all, [
      ['odd', "You tapped it again."],
      ['pim', "Such reflexes!"],
      ['crake', "The coin lies there. You do not tap it. I can draw a diagram."],
    ], { once: true, after: 'turn.rule', tag: 'turn' }],
    ['nerve2', 59, all, [
      ['hare', "I had money on you leaving it alone. I'd like you to know what you cost me."],
      ['lees', "The hardest thing to sell is nothing, dear. Sit on your thumb."],
    ], { once: true, after: 'turn.nerve', tag: 'turn' }],
  ]),
];

// The true ending, played over phase `coin` once turn.rule has been heard. `at` is seconds of not tapping.
// `cue`: wait = on the clock; refused = the night starts without the coin; pour = her glass is sold.
// Hearing ending.pour is what ends the story: whatever becomes of the rest of that night, she knows you.
const step = (slug, cue, at, lines) => ({
  id: 'ending.' + slug, kind: 'ending', p: 0, when: null, after: null, any: null, unless: null, then: null, once: true, tag: null, cue, at,
  lines: lines.map(([who, text]) => ({ who, text })),
});
export const ENDING = [
  step('moon1', 'wait', 5, [['moon', "It's a coin. You know what it does."]]),
  step('moon2', 'wait', 9, [['moon', "No coin, no bottle. No bottle, no stall. I am holding up an ocean here."]]),
  step('brack', 'wait', 13, [['brack', "TAP THE... No. No! Good! HOLD it, small weather!"]]),
  step('hare', 'wait', 17, [['hare', "Evens you don't last the minute. I'm on your side. I've bet Crake's hat."]]),
  step('twins', 'wait', 21, [['pim', "Nobody does nothing like you do!"], ['odd', "You look like a post. Stay like it."]]),
  step('tam', 'wait', 25, [['tam', "I have stopped talking. I mention it so you'll know it's deliberate."]]),
  step('first', 'wait', 29, [['narr', "The first customer comes down the sand. The stooped one, with the lantern. She is always first."]]),
  step('window', 'wait', 33, [['oriel', "One breath on a window, one coin, every night. None of us ever asked what she wants it for."]]),
  step('look', 'wait', 37, [['narr', "She looks at the plank. She looks at the coin. She looks at you."]]),
  step('glass', 'refused', 0, [
    ['narr', "She takes a glass out of her own coat, breathes on it, and draws a face there. Left thumb."],
    ['gran', "Hold that. Mind the rim, it's chipped. You chipped it."],
  ]),
  step('pour', 'pour', 0, [
    ['gran', "Call that a measure? Who taught you to pour?"],
    ['gran', "...Well. I did what I could with you."],
  ]),
  step('moon3', 'pour', 5, [
    ['moon', "The coin wasn't spent. Then it was never a sale."],
    ['moon', "I want that written down as my mistake. I have not had one before."],
  ]),
  step('home', 'pour', 10, [
    ['gran', "Go on, finish your night. I'll be on the bench. Somebody's boiled that kettle to death."],
    ['gran', "And do your coat up, Small Change."],
  ]),
];

// Afterwards she is on the bench, complete, and has views.
const AFTER = talks('dawn', 'after', [
  ['years', 98, (f) => f.endingSeen, [
    ['gran', "So I've missed a few years. What have you been living on?"],
    ['narr', "You explain the stall. The bottle, the queue, the tolls. It takes most of a pot."],
    ['gran', "I sold my SLEEP so you could learn a trade. And you're a barmaid for the Moon."],
  ], { once: true, tag: 'gran' }],
  ['tam', 80, (f) => f.endingSeen, [
    ['gran', "You. The coat with nobody in it. You were very polite while I was being robbed."],
    ['tam', "I was. It was the least I could do. I make a point of doing the least."],
    ['gran', "Pour the tea, then."],
    ['narr', "Tam pours the tea. He has never been seen to do that."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['still', 79, (f) => f.endingSeen, [
    ['gran', "You've got me back. What are you still going out there for?"],
    ['brack', "There's a BIGGER tide behind this one!"],
    ['gran', "That isn't a reason. That's greed."],
    ['gran', "...How much bigger?"],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['coin', 78, (f) => f.endingSeen, [
    ['gran', "I see you're still tapping that coin."],
    ['narr', "You start to explain."],
    ['gran', "It's only money now. I've drawn a hat on it."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['faces', 77.5, (f) => f.endingSeen, [
    ['oriel', "All those breaths on windows. You drew the same face on every one. Did you know whose it was?"],
    ['gran', "No. I thought it was a bad drawing of a potato."],
    ['gran', "I kept thinking, one more go and I'll have it."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['moon', 77, (f) => f.endingSeen, [
    ['moon', "You are sitting on my sea bed."],
    ['gran', "I've paid for it. Twelve times. Keep the light down, I'm resting."],
    ['narr', "The Moon goes behind a cloud. There weren't any clouds."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['wages', 76, (f) => f.endingSeen, [
    ['gran', "That third Hand of yours. It worked every night I was gone?"],
    ['hare', "Every night! Never missed!"],
    ['gran', "Then it's owed. I've done the sum. It's on the back of your cup."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['lees', 75, (f) => f.endingSeen, [
    ['gran', "Forty years you had my sleep. What was it like?"],
    ['lees', "You dreamt about a gate, dear. Every night. Whether you'd shut it."],
    ['gran', "Had I?"],
    ['lees', "I got up and shut it. About the second week."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['crack', 58, (f) => f.endingSeen && !!f.lastRun && f.lastRun.crackedLate, [
    ['gran', "You held on too long. You broke a gate like that when you were six."],
    ['crake', "What sort of gate?"],
    ['gran', "Don't encourage it."],
  ], { once: true, tag: 'gran' }],
  ['debt', 58, (f) => f.endingSeen && !!f.lastRun && f.lastRun.borrowed && f.lastRun.debt > 0, [
    ['gran', "You borrowed off the MOON? What with? You haven't a thing she'd want. I'd have known."],
    ['moon', "I took a view."],
    ['gran', "I'll give you a view."],
  ], { once: true, tag: 'gran' }],
  ['won', 56, (f) => f.endingSeen && !!f.lastRun && f.lastRun.outcome === 'won', [
    ['gran', "You own the whole sand again, then. Did you wash the bottle?"],
    ['narr', "You did not wash the bottle."],
  ], { once: true, tag: 'gran' }],
  ['lost', 55, (f) => f.endingSeen && !!f.lastRun && f.lastRun.outcome === 'lost', [
    ['gran', "Drowned again? Sit down. There's a dry end."],
    ['gran', "I lost my first four stalls. I lost one to a pig."],
    ['pim', "A PIG! A lucky pig!"],
  ], { once: true, tag: 'gran' }],
  ['clerk', 54, (f) => f.endingSeen && !!f.lastRun && f.lastRun.vessel === 'clerk', [
    ['gran', "Was that the Clerk's glass you had out last night? He reads aloud beautifully."],
    ['oriel', "He read you your own stories?"],
    ['gran', "Only the endings. I kept telling him, I know how it ends, I sold it you."],
  ], { once: true, tag: 'gran' }],
  ['cheat', 30, (f) => f.endingSeen, [
    ['narr', "Your grandmother is playing cards with the Hare."],
    ['hare', "She's shown me the odds. They're real. I'm being robbed with REAL ODDS."],
    ['gran', "Hush, and turn over your king."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['face', 29, (f) => f.endingSeen, [
    ['narr', "There is a breath on the side of the kettle, and a face drawn in it. Two ears. A hat."],
    ['crake', "Is that you or her?"],
    ['narr', "Nobody owns up. There is another one tomorrow."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['tideproud', 28, (f) => f.endingSeen && !!f.lastRun && f.lastRun.tide >= 3, [
    ['gran', "Spring tides. In my day we had one tide, and it hated us, and we were glad of it."],
    ['brack', "I LIKE her! Where did you FIND her?"],
    ['crake', "In eleven pieces and a pocket."],
  ], { once: true, after: 'after.years', tag: 'gran' }],
  ['bench', 27, (f) => f.endingSeen, [
    ['moon', "The bench is now full. I count nine and a dog."],
    ['odd', "That's not a dog, that's lightning."],
    ['moon', "I charge for dogs."],
  ], { once: true, after: 'after.still', tag: 'gran' }],
]);

export const GRAN = [...FIRST, ...CLUE, ...HOME, ...WAS, ...HALF, ...TURN, ...ENDING, ...AFTER];
