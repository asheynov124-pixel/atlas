// Your grandmother, sold off in twelve lots. One comes back for every night you win.
// The twelfth is her memory of you, and you have been spending what she was paid for it all along.
import { talks } from './build.js';

const got = (id) => (f) => f.lotsRegained.includes(id);
const lots = (n) => (f) => f.lotsRegained.length >= n && !f.endingSeen;

// Order is the order they come back in. `was`, `had` and `back` are for the outline screen.
export const LOTS = [
  { id: 'foot', name: "Her left foot's opinion of music",
    was: "It tapped through every tune, every meal and one funeral.",
    had: "Pim and Odd, who used it to keep the queue in step.",
    back: "The foot taps. It does not think much of the tempo." },
  { id: 'whistle', name: "Her whistle",
    was: "Two notes. It fetched you, the dog, and once a ferry.",
    had: "Brack, who called lightning down off the hills with it.",
    back: "Two notes, in the music, for good." },
  { id: 'coat', name: "The smell of her coat",
    was: "Wet wool, lamp oil, onions. You could find her in the dark by it.",
    had: "The Thimble Boy. He slept in it.",
    back: "That end of the bench smells of onions." },
  { id: 'temper', name: "Her temper",
    was: "It came up fast, broke one thing, and left her cheerful.",
    had: "Crake, for hardening glass.",
    back: "The outline folds its arms." },
  { id: 'hand', name: "Her left-handedness",
    was: "Every jug in the house poured the wrong way for everybody else.",
    had: "One of your own Hands. You have been hiring it.",
    back: "The outline picks up its cup. Left." },
  { id: 'joke', name: "The end of a joke",
    was: "She told it at weddings. She was asked not to.",
    had: "The Hare, who only ever got the first half.",
    back: "Two words. They were worth the wait." },
  { id: 'swearing', name: "Her swearing",
    was: "Nine good words, and a tenth she kept for herring.",
    had: "Tam Nobody, who bought it to stop it being used on him.",
    back: "Gulls give the bench more room." },
  { id: 'fear', name: "Her fear of the sea",
    was: "The only sensible thing she owned. Without it she kept coming back out here.",
    had: "The Bell-Diver. You need a little, or you forget to come up.",
    back: "The outline has moved to the landward end." },
  { id: 'endings', name: "The ends of her stories",
    was: "They fetched more than the beginnings. You grew up on beginnings.",
    had: "The Drowned Clerk, who had them filed.",
    back: "The goose gets what it was owed." },
  { id: 'sleep', name: "Her sleep",
    was: "Nine hours a night, sold in one piece, so somebody would be up when you coughed.",
    had: "Grandmother Lees, who has been nodding off in it ever since.",
    back: "The outline snores like a saw in wet oak." },
  { id: 'name', name: "What she called you",
    was: "Two words. Nobody else would have given a button for them.",
    had: "Oriel, who kept nearly saying it.",
    back: "Small Change." },
  { id: 'memory', name: "Her memory of you",
    was: "All of it. One lot. She drove a hard bargain and got one coin.",
    had: "The sale was never finished.",
    back: "She knows whose coat that is." },
];
export const LOT_ORDER = LOTS.map((l) => l.id);

// The first mornings: who the paper woman is, and how the buying back works.
const FIRST = talks('dawn', 'gran', [
  ['bench', 99, null, [
    ['narr', "A boat, upside down. Under it a kettle, a bench, and everybody who took your money."],
    ['narr', "At the far end of the bench there is a woman cut out of paper, with nothing in her."],
    ['brack', "SIT! It's morning! I hate it as well!"],
  ], { once: true, tag: 'gran' }],
  ['outline', 95, (f) => f.runs >= 2, [
    ['crake', "You've seen her, then. End of the bench. All edge and no middle."],
    ['brack', "She sold up out here! In bits! Best stock on the sand!"],
    ['crake', "Don't prod it. I prodded it."],
  ], { once: true, after: 'gran.bench', tag: 'gran' }],
  ['march', 94, (f) => f.runs >= 3, [
    ['oriel', "She had a child to feed. So every bad month she sold a bit of herself."],
    ['oriel', "You ate her whistle one winter. It got you as far as March."],
    ['pim', "And don't you look well on it!"],
  ], { once: true, after: 'gran.outline', tag: 'gran' }],
  ['list', 93, (f) => f.runs >= 4, [
    ['tam', "Finish a night and the Moon will sell you back one lot. Her terms. I only keep the list."],
    ['tam', "There are twelve on it. I can tell you who has eleven."],
    ['hare', "And the other one?"],
    ['tam', "I can tell you who has eleven."],
  ], { once: true, after: 'gran.march', tag: 'gran' }],
]);

// Each lot coming home.
const HOME = talks('dawn', 'lot', [
  ['foot', 92, got('foot'), [
    ['pim', "We kept it beautifully! On a cushion! Dusted!"],
    ['odd', "We kept it in a bucket. It kicked."],
    ['narr', "At the end of the bench a paper foot starts to tap."],
    ['odd', "Look at it. It's judging the kettle."],
  ], { once: true, tag: 'gran' }],
  ['whistle', 92, got('whistle'), [
    ['brack', "Here. Her whistle. I used it to fetch lightning down off the hills."],
    ['brack', "Best two notes I ever bought. Take it, quick, before I change my mind."],
    ['narr', "The outline whistles. The lightning sits up. So do you, and you couldn't say why."],
    ['brack', "HA! Works on you as well!"],
  ], { once: true, tag: 'gran' }],
  ['coat', 92, got('coat'), [
    ['lees', "The Thimble Boy had it, dear. He'd been sleeping in it. He hadn't a coat, only the smell."],
    ['crake', "He sold it back for the price of a real one. He asked for one with onions."],
    ['narr', "The end of the bench smells of wet wool and lamp oil."],
    ['lees', "There. Now somebody's sitting there."],
  ], { once: true, tag: 'gran' }],
  ['temper', 92, got('temper'), [
    ['crake', "Your grandmother's temper. I have been using it to harden glass."],
    ['crake', "Nothing toughens a pane like a woman who has been told to calm down."],
    ['narr', "The outline folds its arms. A cup throws itself off the boat."],
    ['crake', "Nine pieces. Oh, it is good to see her."],
  ], { once: true, tag: 'gran' }],
  ['hand', 92, got('hand'), [
    ['oriel', "Your third Hand, the one that reaches across itself to pour. Didn't you ever wonder?"],
    ['oriel', "She sold the habit, and somebody cut a Hand to fit it."],
    ['hare', "You've been paying your own grandmother wages! Bad ones!"],
    ['narr', "The outline picks up its cup. Left."],
  ], { once: true, tag: 'gran' }],
  ['joke', 92, got('joke'), [
    ['hare', "I bought this joke off her cheap. It's got no end. I tell it anyway."],
    ['hare', "Woman marches down to the sea and shouts, give me back my husband! And the sea says..."],
    ['narr', "And for the first time the outline speaks. It says: 'Which one?'"],
    ['hare', "I've been telling that as a TRAGEDY."],
  ], { once: true, tag: 'gran' }],
  ['swearing', 92, got('swearing'), [
    ['tam', "I purchased your grandmother's swearing. A good deal of it was pointing at me at the time."],
    ['tam', "I have never used it. I have taken it out, some evenings, and looked at it."],
    ['narr', "The outline says something. A gull falls off the boat."],
    ['tam', "I had missed that one."],
  ], { once: true, tag: 'gran' }],
  ['fear', 92, got('fear'), [
    ['brack', "Bell-Diver had it! You can't dive without a bit of fear! You forget to come UP!"],
    ['lees', "And without it your grandmother walked out here every low tide for twenty years."],
    ['narr', "The outline looks at the standing water. It moves to the other end of the bench, briskly."],
    ['lees', "First sense anybody's shown at this table."],
  ], { once: true, tag: 'gran' }],
  ['endings', 92, got('endings'), [
    ['oriel', "Did she ever finish the one about the goose that was owed money?"],
    ['crake', "The Clerk had all the endings. Damp, but in order."],
    ['narr', "The outline says: 'So the goose bought the inn and barred the lot of them. Go to sleep.'"],
    ['oriel', "I've had the front half of that for years. I thought the goose died."],
  ], { once: true, tag: 'gran' }],
  ['sleep', 92, got('sleep'), [
    ['lees', "I ought to have said, dear. When I nod off like that, it isn't my age. It's hers."],
    ['lees', "She sold me her sleep, so there'd be somebody awake when you coughed."],
    ['narr', "The outline puts its head down and snores like a saw in wet oak."],
    ['lees', "Well. Now I'll have to find out what I'm like. It's been forty years."],
  ], { once: true, tag: 'gran' }],
  ['name', 92, got('name'), [
    ['oriel', "You know I have it. I keep nearly saying it. It's like carrying soup."],
    ['narr', "The outline turns round. 'Shut that door, Small Change, you're letting the weather in.'"],
    ['oriel', "That's it. That's the one. I won't ever say it again."],
    ['narr', "Then it says the same thing to the kettle."],
  ], { once: true, tag: 'gran' }],
]);

// What she is like half-filled, between the lots.
const HALF = talks('dawn', 'half', [
  ['duet', 45, (f) => got('foot')(f) && got('whistle')(f) && !f.endingSeen, [
    ['narr', "The outline whistles and taps. They are not the same tune."],
    ['pim', "She has RANGE!"],
    ['odd', "She has two songs and she's winning."],
  ], { once: true, tag: 'gran' }],
  ['cups', 45, (f) => got('temper')(f) && !f.endingSeen, [
    ['crake', "We are down to four cups."],
    ['lees', "She was in a mood, dear."],
    ['crake', "I know. I laid them out for her."],
  ], { once: true, tag: 'gran' }],
  ['jug', 45, (f) => got('hand')(f) && !f.endingSeen, [
    ['narr', "The outline pours the milk. All of it goes on Brack."],
    ['brack', "LEFT-HANDED! I should have known by the puddle!"],
  ], { once: true, tag: 'gran' }],
  ['wage', 45, (f) => got('hand')(f) && f.lastRun && f.lastRun.handsShare > 0.5 && !f.endingSeen, [
    ['hare', "The Hands made most of it last night. One of them's family. Did you tip?"],
    ['tam', "One would hope so. I say no more. I rarely do."],
  ], { once: true, tag: 'gran' }],
  ['which', 45, (f) => got('joke')(f) && !f.endingSeen, [
    ['hare', "Give me back my husband! WHICH ONE! Ha! It's the sea's face I like."],
    ['brack', "I don't get it."],
    ['crake', "You have been married three times, Brack."],
    ['brack', "...OH."],
  ], { once: true, tag: 'gran' }],
  ['herring', 45, (f) => got('swearing')(f) && !f.endingSeen, [
    ['narr', "A herring is put in front of the outline. Everybody waits."],
    ['narr', "The tenth word is said."],
    ['tam', "Worth every penny."],
  ], { once: true, tag: 'gran' }],
  ['middle', 45, (f) => f.lotsRegained.length >= 6 && !f.endingSeen, [
    ['crake', "Six lots. She has a middle now."],
    ['odd', "She's had the last bun as well."],
    ['crake', "I said. A middle."],
  ], { once: true, tag: 'gran' }],
  ['drains', 90, lots(11), [
    ['crake', "Eleven lots. She is whole, near enough. There is one gap."],
    ['narr', "Your grandmother looks you straight in the face and asks if you've come about the drains."],
    ['crake', "That gap."],
  ], { once: true, after: 'lot.name', tag: 'gran' }],
]);

// The turn. Seeing `turn.coin` should set profile.flags.knowsCoin.
const TURN = talks('dawn', 'turn', [
  ['blank', 89, lots(11), [
    ['tam', "I said I could account for eleven. I had hoped you wouldn't ask again."],
    ['tam', "The twelfth is her memory of you. The buyer's name is blank. I didn't blank it."],
    ['hare', "I've asked everyone who buys. I've asked people who steal. Nobody's got it."],
  ], { once: true, after: 'half.drains', tag: 'turn' }],
  ['coin', 88, lots(11), [
    ['oriel', "That coin you begin every night with. Where did you get it?"],
    ['narr', "It was in your coat pocket, the morning she stopped knowing whose coat it was."],
    ['oriel', "Turn it over. There's a child on the back, nearly rubbed away. That's you. That's the price."],
    ['hare', "You've been spending it in the first two seconds of every single night."],
  ], { once: true, after: 'turn.blank', tag: 'turn' }],
  ['rule', 87, lots(11), [
    ['tam', "No sale on this sand is finished until the money is spent. I do say so. I say it often."],
    ['tam', "She never spent it. She put it in your pocket. And every night you finish the sale for her."],
    ['lees', "So leave it lie, dear. Begin the night, and don't touch the coin."],
    ['brack', "Do NOTHING? That's the most frightening thing I ever heard!"],
  ], { once: true, after: 'turn.coin', tag: 'turn' }],
  ['nerve', 60, lots(11), [
    ['odd', "You tapped it again."],
    ['pim', "Such reflexes!"],
    ['crake', "The coin lies there. You do not tap it. I can draw a diagram."],
  ], { after: 'turn.rule', tag: 'turn' }],
  ['nerve2', 59, lots(11), [
    ['hare', "I had money on you leaving it alone. I'd like you to know what you cost me."],
    ['lees', "The hardest thing to sell is nothing, dear. Sit on your thumb."],
  ], { after: 'turn.nerve', tag: 'turn' }],
]);

// The true ending, played over phase `coin` once the player knows. `at` is seconds of not tapping.
// `cue`: wait = on the clock; refused = the night starts without the coin; pour = her glass is sold.
const step = (slug, cue, at, lines) => ({
  id: 'ending.' + slug, kind: 'ending', p: 0, when: null, after: null, once: true, tag: null, cue, at,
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
  ['crack', 58, (f) => f.endingSeen && f.lastRun && f.lastRun.causeOfLoss === 'crack', [
    ['gran', "You held on too long. You broke a gate like that when you were six."],
    ['crake', "What sort of gate?"],
    ['gran', "Don't encourage it."],
  ], { once: true, tag: 'gran' }],
  ['debt', 58, (f) => f.endingSeen && f.lastRun && f.lastRun.debt > 0, [
    ['gran', "You borrowed off the Moon."],
    ['narr', "It is a short sentence. It goes on for some time."],
  ], { once: true, tag: 'gran' }],
  ['won', 56, (f) => f.endingSeen && f.lastRun && f.lastRun.outcome === 'won', [
    ['gran', "You own the whole sand again, then. Did you wash the bottle?"],
    ['narr', "You did not wash the bottle."],
  ], { once: true, tag: 'gran' }],
  ['lost', 55, (f) => f.endingSeen && f.lastRun && f.lastRun.outcome === 'lost', [
    ['gran', "Drowned again? Sit down. There's a dry end."],
    ['gran', "I lost my first four stalls. I lost one to a pig."],
    ['pim', "A PIG! A lucky pig!"],
  ], { once: true, tag: 'gran' }],
  ['clerk', 54, (f) => f.endingSeen && f.lastRun && f.lastRun.vessel === 'clerk', [
    ['gran', "Was that the Clerk out there last night? He reads aloud beautifully."],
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
  ['tideproud', 28, (f) => f.endingSeen && f.lastRun && f.lastRun.tide >= 3, [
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

export const GRAN = [...FIRST, ...HOME, ...HALF, ...TURN, ...ENDING, ...AFTER];
