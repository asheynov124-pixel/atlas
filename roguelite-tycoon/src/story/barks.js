// Short things shouted while you are busy pouring. Nothing here may be longer than about fifty characters.
// Kinds: bark.<moment>. A backer only pipes up once you carry one of their perks.
import { bubbles } from './build.js';

const got = (b) => (f) => !!f.now && !!f.now.backersPicked[b];
const at = (moment, rows) => rows.map(([who, text, when, p]) => [who, text, when, p]).flatMap(([who, text, when, p], i) =>
  bubbles('bark.' + moment, 'bark.' + moment, who, [[String(i + 1), p || 0, when || (['brack', 'lees', 'crake', 'tam', 'oriel', 'hare'].includes(who) ? got(who) : who === 'pim' || who === 'odd' ? got('pimodd') : null), text]]));

export const BARKS = [
  ...at('true', [
    ['crowd', "To the hair."], ['crowd', "Did you see that? Was that on purpose?"], ['crowd', "Exactly what I asked for. I feel exposed."],
    ['crake', "Exact. How disappointing. How good."], ['oriel', "That one. Keep that one."], ['pim', "Dead centre! Marry us!"],
    ['odd', "Fluke."], ['lees', "Very neat, dear."], ['hare', "Nineteen to one, that was!"],
  ]),
  ...at('streak', [
    ['crowd', "Tell your sister. Tell her to bring a jug."], ['crowd', "Honest! Out here! At this hour!"], ['pim', "They're coming over the RIDGE!"],
    ['odd', "Stop being nice. It's spreading."], ['tam', "All this honesty. I'll wait outside."], ['lees', "Steady as a clock I once buried."],
  ]),
  ...at('greedy', [
    ['crowd', "I asked for two!"], ['crowd', "That's not a measure, that's a burglary."], ['crowd', "I'm paying it. I'm not staying."],
    ['odd', "There goes one. And his brother."], ['pim', "He'll be back! In spirit!"], ['brack', "MORE!"], ['brack', "They'll get used to it!"],
    ['tam', "I'd not have done that in front of them."], ['lees', "A bit full, dear."],
  ]),
  ...at('brim', [
    ['crowd', "It's over the top. It's holding. How's it holding?"], ['crowd', "Nobody breathe."], ['brack', "THAT'S a drink!"], ['brack', "My EARS! Do it again!"],
    ['crake', "So nearly."], ['hare', "I couldn't look! Who won?"], ['oriel', "They'll tell that wrong for years."], ['narr', "The plank bends."],
  ]),
  ...at('crack', [
    ['crowd', "It's in my beard."], ['crowd', "Well, I'm not thirsty now."], ['crowd', "Is that meant to do that?"], ['crake', "Oh, bravo."],
    ['crake', "Leave it. Let me look at it a moment."], ['brack', "So CLOSE!"], ['pim', "It was the bottle's fault!"], ['odd', "It was not the bottle's fault."],
    ['lees', "Mind your feet, dear."], ['tam', "I saw nothing. As ever."], ['hare', "Eight to one it does that again."], ['oriel', "You did that last time, too."],
  ]),
  ...at('dare', [
    ['crowd', "Surprise me."], ['crowd', "I've a big purse and no sense."], ['crowd', "Go on. As far as you dare."], ['hare', "No line! That's the best line!"], ['brack', "He's ASKING for it!"],
  ]),
  ...at('hire', [
    ['narr', "It cracks its paper knuckles."], ['narr', "It rolls up its cuff. There is no arm."], ['narr', "It watches how you do it. It writes nothing down."],
    ['oriel', "Be nice to it. It'll be you all night."], ['odd', "It's got better nails than you."], ['tam', "It never asks for a day off. I'd ask why."],
  ]),
  ...at('ware', [
    ['crowd', "What's that? Is that allowed?"], ['crowd', "New stock. Mind my place."], ['crowd', "My gran had one of those. They took it back."],
    ['lees', "That'll be nice when it's older."], ['brack', "What's it do when you SHAKE it?"], ['tam', "I'll not ask whose it was."],
  ]),
  ...at('milestone', [
    ['crowd', "They're stacking them now."], ['narr', "The shelf groans. The price goes up."], ['pim', "You could swim in it!"], ['odd', "Who needs that many? Who's it FOR?"],
    ['lees', "Doubled again. They do breed, if you leave the lid off."], ['hare', "I had it down for doubling! I had it on PAPER!"],
  ]),
  ...at('shelved', [
    ['lees', "Good. Now forget about it."], ['lees', "Tuck it in, dear."], ['narr', "It settles on the shelf and starts to think."], ['brack', "COWARD!"], ['oriel', "I'll remember where you put it."],
  ]),
  ...at('shelfSold', [
    ['lees', "There. Wasn't that worth being bored for?"], ['crowd', "It's older than me. It's got better legs."], ['brack', "All right. ALL RIGHT. That was good."], ['narr', "The cork comes out with a sigh."],
  ]),
  ...at('borrow', [
    ['moon', "Noted."], ['moon', "I do not forget. I haven't the darkness for it."], ['tam', "Sign there. And there. And don't look there."], ['hare', "Now it's a GAME."], ['narr', "Her silver goes red at one edge."],
  ]),
  ...at('repay', [
    ['moon', "Hm."], ['moon', "I had plans for that."], ['tam', "Oh. Must you?"],
  ]),
  ...at('afford', [
    ['moon', "I can see that from here."], ['moon', "You have it. I'd like it."], ['tam', "You could pay her now. I only mention it."], ['hare', "Pay early! Or DON'T! Oh, either's lovely!"], ['odd', "Pay the woman."],
  ]),
  ...at('soon', [
    ['moon', "Rent."], ['moon', "I'm waiting."], ['moon', "My arms are getting tired."], ['crowd', "Is it me, or is that wall of water leaning?"], ['crowd', "I'll just stand on this rock."],
    ['lees', "It's later than you think, dear. It always was."], ['brack', "POUR SOMETHING!"], ['narr', "Somewhere behind you, the sea clears its throat."],
  ]),
  ...at('paid', [
    ['moon', "Paid."], ['moon', "Correct."], ['moon', "The next one is bigger."], ['moon', "That will do. Until it doesn't."], ['narr', "The Moon counts it twice."], ['pim', "And she SMILED!"], ['odd', "That's a crater."],
  ]),
  ...at('early', [
    ['moon', "You're early. What have you done?"], ['moon', "Take your pearls. Stop looking pleased."], ['hare', "She hates that. Do it every time."], ['crowd', "Paid already? Some people have no manners."],
  ]),
  ...at('missed', [
    ['moon', "You're short."], ['moon', "I'll take what there is."], ['narr', "A lamp goes out. It doesn't flicker first."], ['lees', "Never mind, dear. You've others. For now."], ['odd', "One less thing to dust."], ['narr', "The water steps closer and pretends it didn't."],
  ]),
  ...at('lastLamp', [
    ['narr', "One lamp. The sand around it is already dark."], ['moon', "I would think carefully."], ['hare', "This is where I'd put my money. If I had..."], ['brack', "ONE'S ENOUGH!"],
  ]),
  ...at('bigSale', [
    ['narr', "For a moment nobody on the beach can remember their own name."], ['crowd', "How MUCH?"], ['crowd', "I've bought a house for less. Two houses."], ['tam', "I find I have sat down."],
    ['odd', "All right. I'm impressed. Don't tell him."], ['crake', "And it held. Well. One can't have everything."], ['hare', "I should have been HOLDING that!"],
  ]),
  ...at('idle', [
    ['crowd', "Asleep, do you think?"], ['crowd', "It was twice as quick last time."], ['crowd', "I could pour it myself. I'd only want the bottle."], ['odd', "Take your time. We're only underwater later."], ['lees', "That's it. Do nothing. Lovely."],
  ]),
];

// What the queue says to itself. Overheard, never aimed at you.
export const CROWD = bubbles('crowd', 'crowd', 'crowd', [
  ['old', 20, (f) => !f.endingSeen && f.runs >= 3, "The old one with the lantern's first again. Same as ever. One breath, one coin."],
  ['old2', 19, (f) => !f.endingSeen && f.runs >= 6, "What does she want with a breath on a window? She draws on it, my lad says. Little faces."],
  ['old3', 18, (f) => f.endingSeen, "The old one with the lantern's not come tonight. I've been moved up one. I don't like it."],
  ['fog', 12, (f) => !!f.now && f.now.topWare === 'fog', "I bought a jar of fog last week. Can't find it."],
  ['thunder', 12, (f) => !!f.now && f.now.topWare === 'thunder', "It's for my mother-in-law. She says nobody ever brings her anything loud."],
  ['frost', 12, (f) => !!f.now && f.now.topWare === 'frost', "Put it on the butter. It'll think it's the morning."],
  ['august', 12, (f) => !!f.now && f.now.topWare === 'august', "I only want the Thursday out of it. Do they split them?"],
  ['kiss', 12, (f) => !!f.now && f.now.topWare === 'kiss', "Whose was it, do you think? It tastes of plums and somebody's brace of pheasants."],
  ['shadow', 12, (f) => !!f.now && f.now.topWare === 'shadow', "I had a king's shadow once. It wouldn't go through the door before me."],
  ['birthday', 12, (f) => !!f.now && f.now.topWare === 'birthday', "I'll have a birthday. No, not mine. I've had enough of mine."],
  ['blue', 12, (f) => !!f.now && f.now.topWare === 'blue', "If somebody buys the blue, what happens to my door?"],
  ['sea', 12, (f) => !!f.now && f.now.topWare === 'sea', "That's the sea for sale, there. I'm standing where it goes. Should I be worried?"],
  ['small', 10, (f) => !!f.now && f.now.crowd <= 3, "Not very busy, is it? Do you think it's the smell?"],
  ['big', 10, (f) => !!f.now && f.now.crowd >= 60, "I joined at the back a week ago. I've made friends. We've named the baby."],
  ['huge', 11, (f) => !!f.now && f.now.crowd >= 300, "What's it a queue for? Doesn't matter. I've got a place in it."],
  ['cracks', 10, (f) => !!f.now && f.now.cracks >= 4, "Stand behind the fat gentleman. He catches most of it."],
  ['hands', 10, (f) => !!f.now && f.now.hands >= 3, "Don't stare at the gloves. They stare back, and they've nothing to do it with."],
  ['debt', 10, (f) => !!f.now && f.now.debt > 0, "That one owes the Moon. Look how the shadow keeps its distance."],
  ['lamp', 11, (f) => !!f.now && f.now.lamps === 1, "One lamp left. I'll have mine to go."],
  ['diver', 10, (f) => !!f.now && f.now.vessel === 'diver', "By the time that's full I'll have forgotten what I came for. That's all right. That's what I came for."],
  ['thimble', 10, (f) => !!f.now && f.now.vessel === 'thimble', "He's quick, the lad. I hadn't finished asking."],
  ['clerk', 10, (f) => !!f.now && f.now.vessel === 'clerk', "He gave me a receipt. It was wet. It had a little crab on it."],
  ['glass', 10, (f) => !!f.now && f.now.vessel === 'glass', "She ate the change jar. She said sorry. With her mouth full."],
  ['win', 9, (f) => f.wins >= 1, "That's the one who owned the whole sand once. You'd never know it. Pity."],
  ['g1', 1, null, "I walked eleven miles over the sea bed for this. I passed my own boat."],
  ['g2', 1, null, "My husband thinks I'm at my sister's. My sister thinks I'm at my husband's."],
  ['g3', 1, null, "Don't touch the anchor. It's somebody's."],
  ['g4', 1, null, "You can get it cheaper at the other end, but it's been cried in."],
  ['g5', 1, null, "I sold a tune here once. I keep nearly whistling it."],
  ['g6', 1, null, "Is that whale dead or is it just being polite?"],
  ['g7', 1, null, "Never buy an hour off a man who looks tired."],
  ['g8', 1, null, "She's taller up close. The Moon, I mean."],
  ['g9', 1, null, "I'll just have a small one. I've got the sea to climb out of."],
  ['g10', 1, null, "Last time I bought a wind here it only knew my cousin's name."],
  ['g11', 1, null, "They found a stall out past the wreck. Lamp still lit. Nobody in it. Nice stock, too."],
  ['g12', 1, null, "If the crabs start walking uphill, don't wait for me."],
  ['g13', 1, null, "I got a bargain. I can't remember what I gave for it, so it must have been."],
  ['g14', 1, null, "There's a man over there who'll buy your knees. Not have them off. Just own them."],
]);

// The first run only. One whisper at a time, each said once. UI shows kind `tut.<cue>`.
const cue = (id, who, text) => ({ id: 'tut.' + id, kind: 'tut.' + id, p: 0, when: null, after: null, once: true, tag: null, lines: [{ who, text }] });
export const TUTORIAL = [
  cue('coin', 'narr', "All you have in the world."),
  cue('tap', 'narr', "Tap. A small pour is still a sale."),
  cue('hold', 'narr', "Hold to fill. Let go to sell."),
  cue('line', 'crowd', "To the gold line, please."),
  cue('honest', 'crowd', "Honest! I'll fetch my cousin."),
  cue('rings', 'narr', "Every ring is worth double the last."),
  cue('greedy', 'crowd', "I'll pay it. I shan't come back."),
  cue('dare', 'narr', "No line. He wants to see how far you'll go."),
  cue('brim', 'narr', "To the brim, then. When it sings, let go."),
  cue('crack', 'crake', "Oh, lovely. That's what 'too far' sounds like."),
  cue('buy', 'narr', "Buy more of what sells. Ten of a thing, and it doubles."),
  cue('hand', 'narr', "A Hand. It will do whatever you did last, only for ever."),
  cue('ware', 'narr', "Something new has washed up. It isn't cheap."),
  cue('toll', 'moon', "That's my sea bed you're standing on. Rent."),
  cue('pay', 'moon', "Pay me early and I'll find you a pearl."),
  cue('miss', 'moon', "Short. I'll take a lamp. You have two more mistakes."),
  cue('perk', 'narr', "Take one. They don't take them back."),
  cue('lane', 'narr', "Pick a lantern. You can see two ahead. After that, only colours."),
  cue('shelf', 'lees', "Flick it up, dear. On the shelf. Now leave it alone."),
  cue('debt', 'tam', "Short of money? How short? I only ask."),
  cue('boss', 'narr', "No teeth on it. It's only the market, and it has noticed you."),
];
