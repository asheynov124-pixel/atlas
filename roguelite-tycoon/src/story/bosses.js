// The six things that happen to money, and what they say while they happen to yours.
// Kinds: boss.<id>.named (the act begins), .enter, .taunt, .beaten, .lost, plus a few of their own.
import { talks } from './build.js';

const boss = (id, part, rows) => talks(`boss.${id}.${part}`, `boss.${id}.${part}`,
  rows.map(([lines, when, p], i) => [String(i + 1), p || 0, when || null, typeof lines === 'string' ? [['narr', lines]] : lines]));
const again = (id) => (f) => !!f.lastRun && f.lastRun.outcome === 'lost' && String(f.lastRun.bossId).includes(id);

export const BOSS_LINES = [
  // THE GLUT: your best ware, by the thousand. Speaks through the people carrying it.
  ...boss('glut', 'named', [
    ["Crates are knocking together out in the dark. They have your name on, spelt nearly right."],
    ["The crabs are wearing your best stock. It suits them."],
    [[['odd', "There's a tide of your own stuff coming in. I'd sell something else."]]],
  ]),
  ...boss('glut', 'enter', [
    ["Crate after crate of it, up the sand. Yesterday it was a wonder. Tonight it's packing."],
    [[['crowd', "That stuff? They're giving it away with herring."], ['narr', "THE GLUT comes in."]]],
    [[['crowd', "Oh, it's you again. We've still got some from last time."], ['narr', "THE GLUT comes in."]], again('glut'), 10],
  ]),
  ...boss('glut', 'taunt', [
    [[['crowd', "Another one? Put it with the others."]]], [[['crowd', "I'm using mine to keep the door open."]]],
    [[['crowd', "What else have you got? What did you have before?"]]], [[['crowd', "My dog has two."]]],
    ["A gull is offered one. It declines."], [[['lees', "Try them with something humble, dear."]]],
  ]),
  ...boss('glut', 'beaten', [
    ["The crates go out again, looking for somebody who believes in them."],
    [[['crowd', "You know what I fancy? A plain breath on a window. Can't get them."], ['narr', "THE GLUT goes out."]]],
    ["Next week the crates will be furniture. You've been paid."],
  ]),
  ...boss('glut', 'lost', [
    ["You were the richest person alive in something nobody wanted."],
    [[['crowd', "Shame. Lovely stall. Do you want these back?"]]],
  ]),

  // THE FOLDED HANDS: a strike. They have no mouths. They have signs.
  ...boss('folded', 'named', [
    ["The Hands have been whispering in the cutlery."],
    ["One of the Hands has drawn a thumb on a bit of card, and crossed it out."],
    [[['oriel', "They'd like a word. They haven't got any, so they'll be sitting down instead."]]],
  ]),
  ...boss('folded', 'enter', [
    ["One after another they put down their bottles, sit in a row, and fold."],
    ["THE FOLDED HANDS hold up a sign. It says: YOU DO ONE."],
    ["Down they sit again. The sign's the same. They've gone over the letters.", again('folded'), 10],
  ]),
  ...boss('folded', 'taunt', [
    ["They drum their fingers. All of them. Together."], ["One of them slow-claps. By itself, against the plank."],
    ["The sign now says: A PROPER ONE."], ["A Hand mimes you pouring. It is unkind and very accurate."],
    ["They're playing cards. They are all cheating."], [[['oriel', "Pour it as if it's for them. It is."]]],
  ]),
  ...boss('folded', 'unfold', [
    ["It sniffs the glass, unfolds, and gets back to work."], ["That one's back. It pats you on the head on the way."],
    ["Two fingers uncross. Then the rest."], ["It drinks. You don't see how. It goes back to its place."],
  ]),
  ...boss('folded', 'beaten', [
    ["The Hands stand up, crack their knuckles and roll down their cuffs. The sign is used for kindling."],
    ["They've gone back to work. One of them has kept your thumb as a drawing."],
  ]),
  ...boss('folded', 'lost', [
    ["When the water came they put up their hands. They thought there'd be a vote."],
    ["They waved. You'll never know if it was goodbye or a point they were making."],
  ]),

  // THE DAMP: soft, intimate, on the side of rot.
  ...boss('damp', 'named', [
    ["Something is dripping behind the shelf. There is nothing behind the shelf."],
    [[['lees', "Move the old ones forward, dear. I can smell it thinking."]]],
    ["The labels have started to curl. They're curling towards the oldest."],
  ]),
  ...boss('damp', 'enter', [
    [[['boss', "Sssso much put by. So many lovely old things. Let me sssit with them."]]],
    [[['narr', "THE DAMP comes up through the plank."], ['boss', "Don't get up. I'll just work my way along."]]],
    [[['boss', "You again. You ssstill keep them all. I hoped you would."]], again('damp'), 10],
  ]),
  ...boss('damp', 'taunt', [
    [[['boss', "The old ones are sssofter."]]], [[['boss', "Leave it. Leave it a little longer. For me."]]],
    [[['boss', "That one had such a good year. It's mine now, the year."]]], [[['boss', "You weren't using it."]]],
    [[['lees', "Sell the eldest, dear. Don't look at it. Just sell it."]]],
  ]),
  ...boss('damp', 'beaten', [
    [[['boss', "Dry? You've gone and got DRY? How sssad."], ['narr', "THE DAMP goes back into the sand, complaining of draughts."]]],
    [[['narr', "The shelf creaks, and dries, and smells of nothing. It's a wonderful smell."]]],
  ]),
  ...boss('damp', 'lost', [
    [[['boss', "There. All one age now."]]],
    ["By the time you sold the oldest, it was a puddle with a cork in."],
  ]),

  // THE CALLING-IN: everyone you owe, in one queue, being polite about it.
  ...boss('calling', 'named', [
    ["People in long coats are asking for you by name. They have it written down."],
    [[['tam', "Some acquaintances of mine will be stopping by. Of yours, I should say. As of this week."]]],
    ["Somebody has chalked a figure on your plank. Somebody else has corrected it upwards."],
  ]),
  ...boss('calling', 'enter', [
    [[['boss', "Good evening. We won't keep you. We'll keep the plank, the lamp and the bottle."]]],
    [[['narr', "The queue turns round. It's a different queue."], ['boss', "We've all come about the same thing."]]],
    [[['boss', "Us again. We bring a stool now. It saves the knees."]], again('call'), 10],
  ]),
  ...boss('calling', 'taunt', [
    [[['boss', "Exactly what's owed, please. I've brought my own spoon."]]], [[['boss', "Take your time. It's all being added."]]],
    [[['boss', "I've a cousin who'd like a word as well."]]], [[['boss', "That's a full glass. I asked for a fair one. Fetch my brother."]]],
    [[['tam', "Pour them what they ask for. It confuses them."]]], [[['boss', "We were so pleased to hear you're doing well."]]],
  ]),
  ...boss('calling', 'settled', [
    [[['boss', "That's me straight. I almost miss it."]]], [[['boss', "Paid? Really? I'd dressed for a longer evening."]]],
    [[['boss', "Much obliged. I'll tell the others you exist."]]],
  ]),
  ...boss('calling', 'beaten', [
    [[['boss', "All square. We've nothing to talk about now. We never did."], ['narr', "The long coats go off up the beach in one line."]]],
    [[['tam', "They've gone. I feel quite exposed. I'd only just got comfortable behind them."]]],
  ]),
  ...boss('calling', 'lost', [
    [[['boss', "No hard feelings. We've had those valued, too."]]],
    ["They took the plank. They let you go on standing where it had been."],
  ]),

  // THE STALL OPPOSITE: you, eight seconds ago. Everything it says, somebody said to you first.
  ...boss('opposite', 'named', [
    ["There's a light across the sand. It is exactly the shape of yours."],
    [[['crake', "Somebody is putting up a stall over there. They hold the hammer the way you do."]]],
    ["You wave. Nothing. Then, after a while, it waves."],
  ]),
  ...boss('opposite', 'enter', [
    [[['narr', "Across the sand your own shape puts out your own plank."], ['boss', "Lovely stall. Isn't it. It was yours."]]],
    [[['boss', "Eight seconds is a long time in this trade."], ['narr', "THE STALL OPPOSITE is open."]]],
    [[['boss', "I've been practising being you. I had last time to work from."]], again('oppos'), 10],
  ]),
  ...boss('opposite', 'taunt', [
    [[['boss', "I'd have held that longer. I did."]]], [[['boss', "Same again, and a little more for it."]]],
    [[['boss', "Your customers say I've got your eyes. I haven't. I've got yours."]]], [[['boss', "Do another good one. I'm short."]]],
    [[['brack', "Give it something HORRIBLE to copy!"]]], [[['crake', "It sweeps up very neatly. I'd like to see that again."]]],
  ]),
  ...boss('opposite', 'cracked', [
    [[['narr', "Eight seconds later, a crash across the sand."], ['boss', "Why would you DO that?"]]],
    [[['boss', "That was on purpose. That was ON PURPOSE."], ['crake', "Oh, bravo. Both of you."]]],
    ["It is sweeping up. It sweeps the way you do, which is badly."],
  ]),
  ...boss('opposite', 'look', [
    [[['moon', "Which of you is richer? Hold still."]]], [[['moon', "Two of you. I shall charge the poorer one."]]], [[['moon', "I am looking now."]]],
  ]),
  ...boss('opposite', 'beaten', [
    [[['boss', "What do I do now? What do you do now?"], ['narr', "You walk off. It has to wait eight seconds to follow."]]],
    [[['narr', "Its lamp goes out. Yours doesn't. For a moment you check which side you're on."]]],
    [[['boss', "I only ever wanted what you had."], ['odd', "Yes. We could tell."]]],
  ]),
  ...boss('opposite', 'lost', [
    [[['boss', "Thank you. I couldn't have done it without you. I couldn't do anything without you."]]],
    ["It paid the Moon with your money, eight seconds after you couldn't."],
  ]),

  // THE BUYER: vast, courteous, already reaching for the next thing.
  ...boss('buyer', 'named', [
    ["The clouds have cuffs."],
    [[['tam', "A gentleman is coming down to look at your stall. All of it. He's never rude."]]],
    [[['hare', "There's a hand up there the size of a parish. It's got a purse. It's got YOUR sort of purse."]]],
  ]),
  ...boss('buyer', 'enter', [
    [[['narr', "A hand comes down through the cloud, very slowly, and sets a purse on your plank."], ['boss', "Do go on. I'll only take a little at a time."]]],
    [[['boss', "What a charming business. I'd like it."], ['narr', "THE BUYER doesn't ask how much. He tells you."]]],
    [[['boss', "I remember you. I still have most of you."]], again('buyer'), 10],
  ]),
  ...boss('buyer', 'taunt', [
    [[['boss', "Thank you. This too."]]], [[['boss', "You'll find that's more than fair."]]], [[['boss', "What is this one's name? No matter."]]],
    [[['boss', "Don't carry on so. You have been paid."]]], [[['boss', "I collect them. I don't use them."]]],
    [[['lees', "Give him the one you don't like, dear. And smile as if it hurts."]]], [[['tam', "Buy the lanterns. He can't pick up what's already owned."]]],
  ]),
  ...boss('buyer', 'bought', [
    [[['boss', "Mine."]]], [[['boss', "Wrap it, please."]]], [[['boss', "And what do you have that you'd miss?"]]],
    ["He lifts it off the plank between two fingers. There's a clean square where it stood."], ["Your heap gets bigger. Your stall gets smaller."],
  ]),
  ...boss('buyer', 'lantern', [
    ["One lantern is yours. He pauses."], [[['boss', "I was looking at that."]]], [[['boss', "Name a price. No? How unusual."]]], ["Another light goes your colour. The cuff draws back an inch."],
  ]),
  ...boss('buyer', 'beaten', [
    [[['boss', "I don't seem to be able to pick you up."], ['narr', "The hand goes back through the cloud. It has left its purse."]]],
    [[['narr', "Six lanterns, all yours. He stands about in the sky a while, like a man locked out of a shop."]]],
    [[['boss', "Not for sale. I shall have to look that up."]]],
  ]),
  ...boss('buyer', 'lost', [
    [[['boss', "And you, I think, to finish. Hold still. What a lot of sand you're standing in."]]],
    ["You were very rich, on a plank, with nothing on it. Then he bought the plank."],
  ]),
];
