// The moment after you choose: the backer you picked, the one you didn't, and the two who had to share.
import { bubbles } from './build.js';

const now = (fn) => (f) => !!f.now && !!fn(f.now, f);
const n = (b, k) => now((r) => (r.backersPicked[b] || 0) >= k);
const often = (b) => (f) => f.snubs[b] >= 3;
const picked = (b, who, rows) => bubbles('picked.' + b, 'picked.' + b, who, rows);
const snubbed = (b, who, rows) => bubbles('snubbed.' + b, 'snubbed.' + b, who, rows);

const PICKED = [
  ...picked('brack', 'brack', [
    ['third', 20, n('brack', 3), "THREE! Mind your hat! You haven't got a hat! You'll get one, they just sort of land!"],
    ['1', 5, null, "HA! That one! That's the one my mother hid!"],
    ['2', 5, null, "Good! If it starts to hiss, hiss back!"],
    ['3', 5, null, "There! Now you're dangerous! Mostly to yourself! It's a START!"],
    ['4', 5, null, "Sold! Stand on something wooden!"],
    ['5', 5, null, "That's made my night, that has. WHAT? I said that's MADE my NIGHT!"],
  ]),
  ...picked('lees', 'lees', [
    ['third', 20, n('lees', 3), "Another of mine. I shall have to start remembering your name, dear."],
    ['1', 5, null, "Good. It won't do anything for a while. That's how you'll know it's working."],
    ['2', 5, null, "A sensible choice. You'll be sorry, and then you'll be glad, and then you'll be old."],
    ['3', 5, null, "Lovely. Keep it somewhere dark and don't tell it anything."],
    ['4', 5, null, "That was my mother's. She's not using it. She's in the fourth drawer."],
    ['5', 5, null, "There you are, dear. Don't thank me yet. Thank me in a hundred..."],
  ]),
  ...picked('pimodd', 'pim', [
    ['third', 20, n('pimodd', 3), [['pim', "THREE! Ring all the bells!"], ['odd', "That IS all the bells. This is what all the bells sounds like."]]],
    ['1', 5, null, [['pim', "What an eye you have!"], ['odd', "Pity about the other one."]]],
    ['2', 5, null, [['odd', "Sold, to the one with the fog on its chin."], ['pim', "To the CHAMPION with the fog!"]]],
    ['3', 5, null, [['pim', "Everybody! Come and see who picked us!"], ['odd', "Don't push. It's not much to look at. There, that's it, that's what it looks like."]]],
    ['4', 5, null, [['odd', "No refunds."], ['pim', "No REGRETS!"], ['odd', "He's reading it wrong. It says refunds."]]],
    ['5', 5, null, [['pim', "You'll never be lonely again!"], ['odd', "Is that a threat? It sounded like one. Good."]]],
  ]),
  ...picked('crake', 'crake', [
    ['third', 20, n('crake', 3), "A third. I have begun to think of you as unfinished work."],
    ['1', 5, null, "An excellent choice. Stand back a little. No. The other way."],
    ['2', 5, null, "Good. There will be some mess. There will be, I hope, a great deal."],
    ['3', 5, null, "Thank you. I shall be listening."],
    ['4', 5, null, "I made that one on a bad day. It is the best thing I have done."],
    ['5', 5, null, "Then we understand each other. Do sweep towards me."],
  ]),
  ...picked('tam', 'tam', [
    ['third', 20, n('tam', 3), "Again? You're very trusting. I only remark on it."],
    ['1', 5, null, "A pleasure. You've read the back, of course. There's a back."],
    ['2', 5, null, "Thank you. It is all in order. I'd not look at the order."],
    ['3', 5, null, "Splendid. You won't feel a thing. I wonder if I ought to have said that louder."],
    ['4', 5, null, "I'll have it sent round. It has already been sent round. It's behind you."],
    ['5', 5, null, "I'd shake your hand, but you may be needing it."],
  ]),
  ...picked('oriel', 'oriel', [
    ['third', 20, n('oriel', 3), "That's three. Or this is the first one three times. Either way, it suits you."],
    ['1', 5, null, "You said you'd take that one. Just now, I mean. You said it before, too."],
    ['2', 5, null, "Good. Do it once, and do it well, and I'll see that nobody ever has to do it again."],
    ['3', 5, null, "That's a nice one. It still has somebody's summer on it. You can keep the summer."],
    ['4', 5, null, "Oh, I'm glad. I've never seen anyone choose that. I've seen you choose it twice."],
    ['5', 5, null, "There. If it hums, hum the next line. It gets stuck."],
  ]),
  ...picked('hare', 'hare', [
    ['third', 20, n('hare', 3), "THREE of mine! I had you at eleven to one! I can't pay that! Walk faster!"],
    ['1', 5, null, "You took it! Nobody takes it! What's it do? No, don't, I'll watch!"],
    ['2', 5, null, "That's the bad one! I love you! That's the bad one!"],
    ['3', 5, null, "Done! Shake on it! Other hand. That one's holding something behind my back."],
    ['4', 5, null, "Good choice. Four to one good. Look, it's a CHOICE."],
    ['5', 5, null, "Oh, now I've got a stake in you. That usually finishes people."],
  ]),
];

const SNUBBED = [
  ...snubbed('brack', 'brack', [
    ['often', 20, often('brack'), "AGAIN! That's it! I'm raining on your side of the beach!"],
    ['1', 5, null, "FINE. Go and sell your nice little drinks."],
    ['2', 5, null, "I'm not upset! This is my FACE! It's WEATHER!"],
    ['3', 5, null, "She liked you, you know. The lightning. She'd rolled over."],
    ['4', 5, null, "Tidy! That's what they'll put on your stone! TIDY!"],
  ]),
  ...snubbed('lees', 'lees', [
    ['often', 20, often('lees'), "No again, dear? I'll wait. I've outwaited two mountains and a bishop."],
    ['1', 5, null, "That's all right. I've been turned down by better, and I went to all their funerals."],
    ['2', 5, null, "As you like. It'll still be here when you aren't."],
    ['3', 5, null, "No? Well. I had the drawer open, that's all. It lets the cold in."],
    ['4', 5, null, "You'll come round, dear. Everything does. It's how I found out it was round."],
  ]),
  ...snubbed('pimodd', 'pim', [
    ['often', 20, often('pimodd'), [['odd', "Three times you've done that."], ['pim', "And we LOVE a running joke!"], ['odd', "He's crying. It's running down my side."]]],
    ['1', 5, null, [['pim', "No hard feelings!"], ['odd', "Several."]]],
    ['2', 5, null, [['odd', "Your loss. And your plank's crooked."], ['pim', "It has CHARACTER!"]]],
    ['3', 5, null, [['pim', "We were just leaving anyway!"], ['odd', "We live on stilts. It takes us a quarter of an hour to just leave."]]],
    ['4', 5, null, [['odd', "Tell him it was his cards that put you off."], ['pim', "Tell HIM it was his hat!"]]],
  ]),
  ...snubbed('crake', 'crake', [
    ['often', 20, often('crake'), "No, again. You are the most unbroken person I have ever met. I say it with pity."],
    ['1', 5, null, "I see. I hope it holds. I hope they all hold. What a long night you will have."],
    ['2', 5, null, "As you wish. I leave you this pebble. It is only a pebble. Put it near the glass."],
    ['3', 5, null, "Careful is a word for people who have not heard it go."],
    ['4', 5, null, "Very well. I shall wait for you to have an accident. You've a good face for one."],
  ]),
  ...snubbed('tam', 'tam', [
    ['often', 20, often('tam'), "You never do choose me. I admire that. There's a list of people who never did. It isn't long."],
    ['1', 5, null, "Quite right. There was a catch. I was about to clear my throat."],
    ['2', 5, null, "I'm not disappointed. You'd see it if I were. You wouldn't, but it would be there."],
    ['3', 5, null, "Wise. The offer stands. It stands just behind you."],
    ['4', 5, null, "I shall withdraw. One moment. Yes. I have been gone for some time."],
  ]),
  ...snubbed('oriel', 'oriel', [
    ['often', 20, often('oriel'), "You said no before. I remembered it as a yes. I'll leave it as a yes, if you don't mind."],
    ['1', 5, null, "That's all right. I remember you taking it. That'll do me."],
    ['2', 5, null, "Oh. I'd already missed you. I'll have to go back and take that out."],
    ['3', 5, null, "You looked sorry. Can I keep that? People pay very well for sorry."],
    ['4', 5, null, "Never mind. Somebody else's never mind, actually. But it fits."],
  ]),
  ...snubbed('hare', 'hare', [
    ['often', 20, often('hare'), "Every time! I bet on you EVERY TIME! Which of us is the fool? Don't answer! Nine to one!"],
    ['1', 5, null, "No? NO? I had a whole boat on yes!"],
    ['2', 5, null, "You wound me. It's fine. I'd got a price on being wounded."],
    ['3', 5, null, "I'd have said no as well. That's a lie. I've never said it. How do you do it?"],
    ['4', 5, null, "Suit yourself. Can you see her from there? Is she laughing?"],
  ]),
];

// Signing a pact: both of them have to stand near each other.
const PACT = bubbles('pact', 'pact', 'narr', [
  ['bl', 30, now((r) => r.backersPicked.brack && r.backersPicked.lees), [['brack', "I'll do the noise!"], ['lees', "And I'll do the afterwards, dear."]]],
  ['bp', 30, now((r) => r.backersPicked.brack && r.backersPicked.pimodd), [['odd', "He's got his thumb over where I sign."], ['brack', "That IS my signature!"]]],
  ['bc', 30, now((r) => r.backersPicked.brack && r.backersPicked.crake), [['crake', "We have agreed that something will break."], ['brack', "We have NOT agreed how BIG!"]]],
  ['bo', 30, now((r) => r.backersPicked.brack && r.backersPicked.oriel), [['brack', "One enormous pour!"], ['oriel', "And I'll see to it that it never stops happening."]]],
  ['lc', 30, now((r) => r.backersPicked.lees && r.backersPicked.crake), [['lees', "It takes me ninety years to make one."], ['crake', "And me no time at all. We complete each other."]]],
  ['lt', 30, now((r) => r.backersPicked.lees && r.backersPicked.tam), [['tam', "The lady will wait for the money, and I'll see that it is late."], ['lees', "He has lovely handwriting, dear. I'd worry about that."]]],
  ['pt', 30, now((r) => r.backersPicked.pimodd && r.backersPicked.tam), [['pim', "A crowd that OWES us! The best sort of friends!"], ['tam', "I'd have said the only sort."]]],
  ['po', 30, now((r) => r.backersPicked.pimodd && r.backersPicked.oriel), [['oriel', "Which of you signs?"], ['pim', "He does!"], ['odd', "He does."]]],
  ['ct', 30, now((r) => r.backersPicked.crake && r.backersPicked.tam), [['tam', "Every breakage will be charged for."], ['crake', "To whom?"], ['tam', "I left that blank. For elegance."]]],
  ['ch', 30, now((r) => r.backersPicked.crake && r.backersPicked.hare), [['hare', "I bet it breaks!"], ['crake', "I cannot take that bet. I have seen the hammer."]]],
  ['th', 30, now((r) => r.backersPicked.tam && r.backersPicked.hare), [['hare', "Between us we've got no money and no face!"], ['tam', "And yet here we are, lending."]]],
  ['oh', 30, now((r) => r.backersPicked.oriel && r.backersPicked.hare), [['oriel', "I remember how this turns out."], ['hare', "DON'T SAY. Oh, you'd have ruined me. What were the odds?"]]],
  ['any1', 5, null, "Two names go on one piece of paper. Each covers it with a sleeve while the other signs."],
  ['any2', 5, null, "They shake on it, count their fingers, and then count each other's."],
  ['any3', 4, null, "Nobody at the table looks happy. That is generally the sign of a fair pact."],
]);

export const REACT = [...PICKED, ...SNUBBED, ...PACT];
