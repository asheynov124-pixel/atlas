// The last word on a night. One line, over the dark water or the grey light. Kinds: epitaph.<cause>, epitaph.won.
import { bubbles } from './build.js';
import { hasPerk } from './facts.js';

const say = (cause, rows) => bubbles('epitaph.' + cause, 'epitaph.' + cause, 'narr',
  rows.map(([text, when, p], i) => [String(i + 1), p || 0, when || null, text]));
const last = (fn) => (f) => !!f.lastRun && !!fn(f.lastRun, f);
const to = (b) => last((r) => r.bossId === b);

export const EPITAPHS = [
  ...say('crack', [
    ["One more ring, you thought. The glass thought otherwise."],
    ["It held for as long as it could. Then it held for as long as it couldn't."],
    ["Somewhere in the sand there is a very good price, in thirty-one pieces."],
    ["You heard it warn you. You thought it was applause."],
    ["Crake has asked to keep the neck."],
  ]),
  ...say('hair', [
    ["Short by a single pour. The Moon doesn't round up."],
    ["You had almost all of it. She took almost all of it."],
    ["Another four seconds. The sea had them, and wouldn't lend."],
    ["You could have paid it with what you'd dropped behind the plank."],
  ]),
  ...say('greed', [
    ["Everybody paid. Nobody stayed."],
    ["You sold the queue one ring at a time until there wasn't one."],
    ["The last customer left a note. It said 'I asked for two.'"],
    ["Full glasses, right to the end. Just nobody holding them."],
  ]),
  ...say('spent', [
    ["The finest stock on the sea bed. It's on the sea bed now for good."],
    ["You had the toll. You turned it into fog."],
    ["Drowned holding a bargain."],
    ["The Moon was offered forty jars of thunder. She said: rent."],
  ]),
  ...say('debt', [
    ["You owed the Moon. The sea came to collect. They share a door."],
    ["The figure is still growing. You can hear it down there."],
    ["Tam sent a wreath. It has a small bill in it."],
    ["You borrowed the night, and she wanted it back."],
  ]),
  ...say('shelf', [
    ["Every bottle on that shelf was nearly ready."],
    ["You were waiting for the right moment. It came by twice, and knocked."],
    ["The sea has them now. They'll be wonderful in a hundred years."],
    ["One more doubling, and you'd have been the richest person ever to be underwater."],
  ]),
  ...say('empty', [
    ["You kept a lovely stall, and nobody came."],
    ["Price, times ring, times one old man who was only sheltering."],
    ["You can hear the queue from here. It's at somebody else's."],
    ["When the tide came in, it was the first customer in an hour."],
  ]),
  ...say('early', [
    ["The sea hadn't even finished going out."],
    ["Short night. The tea's still hot."],
    ["You'd just got the plank level."],
    ["The Moon asked who you were. Nobody'd had time to find out."],
  ]),
  ...say('toll', [
    ["You were short. The sea wasn't."],
    ["She let go of the water. She'd been holding it since before you were born. Her arms ached."],
    ["The tide came in by the front, like a customer, and didn't wait to be served."],
    ["Your last lamp went under still lit. The fish have been reading by it."],
    ["Toll {leg}. You'd have liked toll {leg}, from the other side."],
    ["Gone, plank and all. There's a gull standing where you were, wanting to complain.", last((r) => r.leg >= 6), 1],
    ["You could see morning from there. Morning could see you.", last((r) => r.leg >= 11), 5],
  ]),
  ...say('boss', [
    ["Buried in your own best idea, by the crate.", to('glut'), 5],
    ["You had one thing everyone wanted, until everyone had it.", to('glut'), 5],
    ["The Hands sat and watched. They'd only wanted to be poured for.", to('folded'), 5],
    ["A dozen workers, and at the end not one lifted a finger. They'd crossed them.", to('folded'), 5],
    ["It took the oldest, then the next oldest, then you.", to('damp'), 5],
    ["The shelf went soft. Then the plank. Then the argument.", to('damp'), 5],
    ["They were very civil. They each took one end.", to('calling'), 5],
    ["You owed everybody, and everybody came. It was your biggest night.", to('calling'), 5],
    ["Beaten by yourself. Not even at your best.", to('opposite'), 5],
    ["Eight seconds after you went under, it did too. It's a true professional.", to('opposite'), 5],
    ["He paid a fair price for everything. That was what was wrong with it.", to('buyer'), 5],
    ["Sold. All of it. He hasn't unwrapped you yet.", to('buyer'), 5],
    ["It wasn't a monster. You'd have known what to do about a monster."],
  ]),
  ...say('won', [
    ["Twelve tolls, paid. The sand is yours, as far as you can see, until it isn't."],
    ["Dawn. You own a market, an ocean's worth of mud, and a very sore thumb."],
    ["The Moon counts it, sighs, and goes home. The water waits for you to get off its bed."],
    ["You began with one coin. You've still got the pocket."],
    ["The sun comes up and asks who's in charge. Everybody points."],
    ["You walk up the beach. Behind you, politely, the sea shuts the door."],
    ["Not a glass broken all night. Crake is inconsolable.", last((r) => r.cracks === 0), 6],
    ["Paid up, still owing, and first in the queue for breakfast.", last((r) => r.debt > 0), 6],
    ["One lamp. That's all it takes, it turns out. Don't tell the other two.", last((r) => r.lampsLeft === 1), 6],
    ["{Cracks} broken bottles, and you own the lot. There's glitter down there for miles.", last((r) => r.cracks >= 20), 6],
    ["A thumb's work, start to finish. The Hands gave you a round of applause, which is most of what they are.", last((r) => r.thumbShare > 0.7), 5],
    ["The Hands did it. You were there. Everyone agrees that you were there.", last((r) => r.handsShare > 0.7), 5],
    ["No stopper in it from start to finish. Brack has gone quiet. It's frightening people.", last((r) => hasPerk(r.perks, 'No Stopper')), 4],
  ]),
];
