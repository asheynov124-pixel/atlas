// Names and flavour, keyed by the core's own ids. Nothing here is a rule: the core owns every number.

// blurb: on the shop tag. first: when it washes up. ten / hundred: at those milestones. tag: two or three words.
export const WARES = {
  breath: { tag: "somebody leaned in", blurb: "Off a cold window. There was a face drawn in it.", first: "The cheapest thing on the beach. It's always the one they ask for.", ten: "Ten breaths. That's nearly a sentence.", hundred: "A hundred people, all looking out of the same window." },
  frost: { tag: "still sharp", blurb: "The first of the year, before anyone trod on it.", first: "It hums if you hold it to your teeth. Don't.", ten: "The plank has gone white. It rather suits it.", hundred: "Somewhere there's a winter with no beginning." },
  fog: { tag: "contents unclear", blurb: "One jar. Do not open it to see if it's working.", first: "You're fairly sure there are twelve jars.", ten: "Ten jars. Or one, and a very good fog.", hundred: "Ships have started to go round you." },
  thunder: { tag: "shake to use", blurb: "Flashes three times to be polite. Then it goes.", first: "It arrives before its own crate does.", ten: "They've started to answer one another.", hundred: "You no longer sell it. You ask it to leave with people." },
  august: { tag: "wasps included", blurb: "The whole month. Slightly sticky.", first: "Somebody's left a sandwich in it.", ten: "Ten Augusts. The butter's given up.", hundred: "A hundred of them, and it's still over before you know it." },
  kiss: { tag: "one careful owner", blurb: "Behind a boathouse. Both of them missed.", first: "It's still a bit surprised.", ten: "Ten. They keep bumping noses.", hundred: "There are a hundred people out there who can't think why they've stopped walking." },
  shadow: { tag: "crown still on", blurb: "Cut off at the heel while he was making a speech.", first: "It expects you to stand up.", ten: "Ten shadows. They won't agree who goes first.", hundred: "A hundred kings, all standing very carefully out of the sun." },
  birthday: { tag: "candles extra", blurb: "Somebody will be thirty-one for a very long time.", first: "It hums the tune. Don't let it get to the end.", ten: "Ten birthdays. There's jelly on the shadows.", hundred: "A hundred people have stopped getting older, and can't understand the fuss." },
  blue: { tag: "last one", blurb: "All of it. Doors, veins, Mondays, the lot.", first: "The sky's gone a funny colour. Look natural.", ten: "There weren't ten. There are now.", hundred: "Nobody can remember what they've lost. They know it went with their eyes." },
  sea: { tag: "bring a bucket", blurb: "She's holding it up for you. Don't tell her it's sold.", first: "You're standing in the stockroom.", ten: "Ten seas. The Moon has asked what's in the crates.", hundred: "There's more of it than there is of anywhere to put it." },
};

export const VESSELS = {
  errand: { title: "The Errand Girl", intro: "Sent out for lamp oil with one coin. That was some time ago.", first: "One bottle. Your grandmother's. Mind the rim.", won: "She never did get the lamp oil." },
  thimble: { title: "The Thimble Boy", intro: "Sleeps in the smell of somebody else's coat. Sells by the sip, and fast.", first: "Two rings, and he's already looking at the next customer.", won: "He bought a coat. He asked for one with onions." },
  clerk: { title: "The Drowned Clerk", intro: "Went down with the accounts, and is not finished with them.", first: "He begins the night in debt. He'd like it noted that he noted it.", won: "Balanced. He has read it four times. There's a small wet smile on it." },
  diver: { title: "The Bell-Diver", intro: "Went down for a bell. Liked it. Brought up an urn.", first: "Twelve rings, and all the time in the world to get there.", won: "She'd have done it faster, but she didn't see why." },
  glass: { title: "The Glass-Eater", intro: "It began as a bet. The Hare still owes her for it.", first: "The bottle's cracked already. She started without you.", won: "She has eaten the bottle. It was, she says, a good year." },
};

// The core names and rules the tides; this is what somebody at the tea stall says about each.
export const TIDES = {
  glance: ["moon", "I only looked. Things come away when I look."],
  thin: ["crake", "They're blowing the glass thinner this year. I wrote to thank them."],
  lamps: ["odd", "Two lamps. You'll have to be careful in half the places."],
  polite: ["hare", "Nobody's daring anybody! It's like a christening out there!"],
  homesick: ["pim", "They still love you! They just love you from home!"],
  squall: ["brack", "The bosses have started bringing WEATHER! It's the first sense they've shown!"],
  tired: ["oriel", "The Hands stop if you don't show them something good. I'm the same."],
  short: ["tam", "You can see only one lantern ahead. I've never recommended seeing further."],
  pair: ["lees", "Two cards, not three. We've all had to cut back, dear. I'm down to one husband."],
  blind: ["odd", "One in five mumbles. Just pour it. They'll soon tell you what they didn't want."],
  pairs: ["crake", "The first one comes back and brings the last one. Two crashes. I shall wear the good gloves."],
  audit: ["moon", "At the end I count only what you did yourself. You may find it's less."],
};

export const STOPS = {
  table: "A chair pulled out", rivals: "Two chairs, one table", weather: "The sky's idea", crooked: "The long wrong way", pawn: "Three brass buoys",
  swap: "Yours for theirs", crisis: "A bell, underneath", gamble: "Two waves and a post", pool: "Somewhere quiet", gilder: "Gold, by the lick", lost: "Your own lamp",
};

export const ACTS = {
  1: { name: "Small Things", line: "Breath, frost, fog. Things nobody will miss till morning." },
  2: { name: "Weather and Memory", line: "Thunder, August, a kiss. Somebody is going to miss these." },
  3: { name: "What Nobody Should Own", line: "A shadow. A birthday. The colour blue. You'll need a bigger plank." },
};

// Under the three lamps, as they go.
export const LAMPS = { 3: "Three lamps. All yours.", 2: "Two lamps. The dark's moved its chair up.", 1: "One lamp.", 0: "None." };

// Big-money words, as each is first reached.
export const FORTUNES = {
  1e6: "A million. It fits in a bucket. You've checked.", 1e9: "A billion. The plank's asked for a word.", 1e12: "A trillion. The heap has a view of the sea.",
  1e15: "A Fathom. After this they stopped counting and started measuring.", 1e18: "A Tide. It comes up to the Moon's chin.", 1e21: "A Winter. People have gone round the far side of it and not come back.",
  1e24: "A Moon. She'd like you to change the name.",
};
