// What is waiting at the lanterns, and what the sky is up to. Kinds: stop.<kind>, stop.<kind>.<choice>, weather.<id>.
import { talks } from './build.js';

const at = (kind, rows) => talks(kind, kind, rows.map(([lines, when, p], i) =>
  [String(i + 1), p || 0, when || null, typeof lines === 'string' ? [['narr', lines]] : lines]));
const stop = (id, rows) => at('stop.' + id, rows);

export const STOP_LINES = [
  ...stop('table', [
    ["A table, a lamp, and somebody pretending they weren't watching the lane for you."],
    ["There's a chair out. There's a cushion on it. Try not to ask what the cushion is."],
    ["The candle's been lit a while. They'd like you to think it hasn't."],
  ]),
  ...stop('rivals', [
    ["Two of them, one table. They've each put an elbow over the middle of it."],
    ["They stop talking as you come up. You catch the word 'you', and the word 'idiot'."],
    ["Both chairs opposite you are taken. You're the only one standing, and you're the one being sold."],
  ]),
  ...stop('crooked', [
    ["The path bends where there's nothing to go round. At the far end, two tables are laid."],
    [[['moon', "I charge double for that one. It's the view."]]],
    ["A signpost says LONG WAY. The other arm says WRONG WAY. They point at the same lantern."],
  ]),
  ...stop('pawn', [
    ["The pawn man weighs things that don't weigh anything. He's never wrong."],
    ["Three dozen promises in the window, all ticketed. One of them is knocking on the glass."],
    [[['narr', "'I'll keep it warm,' he says, and puts it somewhere cold."]]],
    ["He knows you. He's cleared a hook.", (f) => !!f.lastRun && f.lastRun.pawned.length > 0, 10],
  ]),
  ...stop('swap', [
    ["She won't say what's in the parcel. The parcel won't either, but it's started breathing louder."],
    ["One of yours for one of theirs. Neither of you will be happy, she says, so it's fair."],
    ["The newspaper round it is next week's. She won't let you read it."],
  ]),
  ...stop('crisis', [
    [[['narr', "Under the sand, a bell that drowned two hundred years ago starts to ring."], ['narr', "Everybody runs. You've two arms, and they're not long."]]],
    [[['narr', "The bell. The sand jumps with it. The wall of water leans in to hear."], ['odd', "RUN! Leave the nice things! Leave the NICE things!"]]],
    [[['narr', "It rings once for every stall that didn't listen. It's still going."], ['lees', "Take what you'd come back for, dear. Then you needn't."]]],
  ]),
  ...at('stop.crisis.crowd', [
    ["You ran and they ran after you. By the top of the bank they thought it had been their idea."],
    [[['crowd', "Came back for US. Left all the good stuff. Mad as a gull. I'm buying."]]],
  ]),
  ...at('stop.crisis.pearls', [
    ["Your pockets rattle all the way up the bank. So does what people call after you."],
    [[['odd', "You saved the pearls. The pearls never even said thank you, did they?"]]],
  ]),
  ...at('stop.crisis.perk', [
    ["You drag them out by the collar. They sit up, dry as a biscuit, and open a case of samples."],
    ["'I can swim,' says the stranger. 'But I do like to see who comes.'"],
  ]),
  ...stop('gamble', [
    [[['hare', "Two waves. One post. The big one looks sure of itself. I've lost a lot to things like that."]]],
    [[['hare', "Pick a wave! I'll tell you the odds! They're real! I can't make them any better, I've asked!"]]],
    [[['hare', "Shh. They're lining up. The small one's been training."]]],
    [[['hare', "You again! Good! She's only looking this way because of the light. Pick a wave!"]], (f) => !!f.lastRun && f.lastRun.gamblesWon + f.lastRun.gamblesLost > 0, 10],
  ]),
  ...at('stop.gamble.won', [
    [[['hare', "You WON! Off ME! Oh, that's wonderful! That's awful! Take it, quick!"]]],
    [[['hare', "Look at that! Did you see its little FACE?"]]],
  ]),
  ...at('stop.gamble.lost', [
    [[['hare', "By a splash. By a DROP. I'd give it you if it were mine. It's mine. I can't."]]],
    [[['hare', "I showed you the odds. I did show you. I'll be over here not looking at you."]]],
  ]),
  ...stop('pool', [
    ["A rock pool, very still. A crab is moving a pebble from one side to the other. It has a system."],
    ["Nobody's selling anything here. You stand and wait for the catch. There isn't one."],
    ["Your face in the water looks tired. Behind it there's a small fish, which doesn't care for the resemblance."],
    ["In the pool there's a reflection of an old woman with a lantern. There's nobody next to you.", (f) => !f.endingSeen && f.wins >= 2, 10],
    ["Someone has left a chipped cup on the rock, and drawn a face in the salt on it. Left-handed.", (f) => !f.endingSeen && f.lotsRegained.includes('hand'), 11],
  ]),
  ...stop('gilder', [
    ["The Gilder looks at your teeth, then your perks, then your teeth again. She's sorry for them."],
    ["'It won't do more,' she says, breathing on the gold. 'It'll just stop apologising.'"],
    ["Everything on her stall is gold. The bun is gold. Someone's bitten it."],
  ]),
  ...stop('lost', [
    ["A stall, half sunk. Your knots. Your handwriting on the tags. The lamp's still lit."],
    [[['narr', "It's yours, from the night you didn't come home."], ['narr', "You left it tidy. You don't remember leaving it tidy."]]],
    ["There's a queue of one: a gull. It's been waiting since the last tide, and it lets you know."],
  ]),
  // The weather, as people out in it see it.
  ...at('weather.fog', [["The fog comes up to your elbows and asks for the price list."], [[['crowd', "I can't see the line! Just fill it till one of us shouts!"]]]]),
  ...at('weather.north', [["A north wind. It takes hats, then the people under them."], [[['odd', "There goes the queue. Bye. BYE. That one was holding on to a gate."]]]]),
  ...at('weather.glass', [["Flat calm. The whole market hears you put a spoon down."], [[['lees', "Now THIS is a nice speed, dear."]]]]),
  ...at('weather.hail', [["Hail, straight down, the size of regrets."], [[['crake', "Listen to it. Every roof on the beach. I may weep."]]]]),
  ...at('weather.warm', [["A warm wind off the bottom of the sea. Everybody's tongue is out."], [[['brack', "THAT'S not a storm! That's a storm's HOLIDAY!"]]]]),
  ...at('weather.two', [["Two moons. One of them is trying not to laugh."], [[['hare', "Which one's looking at me? BOTH? That's not possible! That's my worst dream!"]]]]),
  ...at('weather.sand', [["The sand is singing. It only knows the one song, and it's about you."], [[['pim', "Free advertising!"], ['odd', "It's flat."]]]]),
  ...at('weather.dares', [["A bold night. Nobody will say what they want. They just look at the glass, and then at you."], [[['hare', "No lines! Nobody's drawn a LINE! Oh, I may faint."]]]]),
];
