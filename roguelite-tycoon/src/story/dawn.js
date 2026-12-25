// Gossip about last night, at the tea stall. The backers were there. They remember all of it.
import { talks } from './build.js';
import { hasPerk, total } from './facts.js';

const last = (fn) => (f) => !!f.lastRun && !!fn(f.lastRun, f);
const lost = (fn) => last((r, f) => r.outcome === 'lost' && fn(r, f));
const won = (fn) => last((r, f) => r.outcome === 'won' && fn(r, f));
const cause = (c) => lost((r) => r.causeOfLoss === c);
const like = (id, bit) => !!id && String(id).toLowerCase().includes(bit);
const fellTo = (bit) => lost((r) => like(r.bossId, bit));
const beat = (bit) => last((r) => r.bossesBeaten.some((b) => like(b, bit)));
const ran = (...ids) => last((r) => hasPerk(r.perks, ...ids));          // carried it
const fired = (...ids) => last((r) => hasPerk(r.perksFired, ...ids));   // carried it, and it went off
const sailed = (bit) => last((r) => like(r.vessel, bit));
const snubbed = (b) => last((r) => r.backersSnubbed.includes(b) && !r.backersPicked[b]);
const heavy = (b, n = 4) => last((r) => (r.backersPicked[b] || 0) >= n);

// How you lost.
const CAUSE = talks('dawn', 'cause', [
  ['crack1', 56, cause('crack'), [
    ['crake', "I kept a piece. The bit that was nearly a fortune."],
    ['brack', "Was it a big one?"],
    ['crake', "It was, for about a quarter of a second."],
  ]],
  ['crack2', 56, cause('crack'), [
    ['brack', "You let go LATE! Late's better than early!"],
    ['tam', "I should mention that Brack has lost eleven stalls."],
    ['brack', "TWELVE!"],
  ]],
  ['crack3', 56, cause('crack'), [
    ['lees', "It did scream at you, dear, before it went. We could hear it from up here."],
    ['odd', "Next door's dog came out and apologised."],
  ]],
  ['crack4', 55, cause('crack'), [
    ['crake', "The glass bends sharp, it shivers, then it goes. You had all three."],
    ['hare', "You had time to say 'one more ring'. I read your lips."],
  ]],
  ['hair1', 58, cause('hair'), [
    ['hare', "Do you want to know how close you were?"],
    ['lees', "No, dear, it'd only upset..."],
    ['hare', "One good pour. ONE. I've had to sit... I've had to lean on something."],
  ]],
  ['hair2', 58, cause('hair'), [
    ['tam', "You were short by very little. The Moon was asked if she would let it go."],
    ['pim', "And she was so gracious about it!"],
    ['odd', "She said no."],
  ]],
  ['greed1', 56, cause('greed'), [
    ['pim', "They ADORED you! They just couldn't stay!"],
    ['odd', "You overpoured every one of them. I watched them go home and tell people."],
  ]],
  ['greed2', 56, cause('greed'), [
    ['odd', "There's a gold line on the glass. It's not a dare."],
    ['brack', "It IS a dare!"],
    ['odd', "It's a dare from someone who's leaving."],
  ]],
  ['spent1', 56, cause('spent'), [
    ['tam', "You had the toll in your hand, and then you had forty more bottles of fog."],
    ['odd', "Try paying the Moon in fog. Go on."],
  ]],
  ['spent2', 56, cause('spent'), [
    ['lees', "It was a lovely stall when it went under. Everybody said so."],
    ['crake', "Best-stocked thing on the sea bed. It still is."],
  ]],
  ['shelf1', 56, cause('shelf'), [
    ['hare', "You went under with bottles still ON it! You were waiting for one more doubling. Weren't you?"],
    ['lees', "I had a nephew who was always waiting for one more. We still lay a place for him."],
    ['hare', "When's he due?"],
    ['lees', "Oh, he's not coming, dear. It's his plate he left."],
  ]],
  ['shelf2', 55, cause('shelf'), [
    ['crake', "The sea has your shelf now. It is ageing nicely."],
    ['lees', "Don't be cruel. What was the third one worth, though?"],
  ]],
  ['empty1', 56, cause('empty'), [
    ['pim', "Such an INTIMATE evening! You, the bottle, that one gentleman!"],
    ['odd', "He was lost. He'd come to ask the way."],
  ]],
  ['empty2', 55, cause('empty'), [
    ['odd', "Price times nobody is nobody."],
    ['pim', "And yet you served nobody so beautifully!"],
  ]],
  ['debt1', 56, cause('debt'), [
    ['tam', "You still owe her. I mention it because she has been looking at the boat."],
    ['narr', "The light on the boat gets brighter. Everybody studies their tea."],
  ]],
  ['debt2', 56, cause('debt'), [
    ['hare', "How much did you go under owing?"],
    ['tam', "A figure was mentioned. I had to sit down to hear all of it."],
    ['hare', "I like you more every night."],
  ]],
  ['early1', 57, (f) => cause('early')(f) && f.runs <= 6, [
    ['brack', "Drowned before I'd got my boots off! Happens to everybody!"],
    ['crake', "It has not happened to anybody in some time."],
    ['brack', "I was being NICE."],
  ]],
  ['early2', 56, cause('early'), [
    ['odd', "That was quick. I've had longer sneezes."],
    ['pim', "And so decisive! No dithering!"],
  ]],
  ['early3', 55, (f) => cause('early')(f) && f.runs > 6, [
    ['lees', "You rushed the start, dear. You always do when you think you know it."],
    ['oriel', "You did it on the ninth as well. And on one that I think was somebody else."],
  ]],
  ['toll1', 52, cause('toll'), [
    ['moon', "You were short."],
    ['narr', "That is all she says. She has said it to everyone here."],
  ]],
  ['toll2', 52, cause('toll'), [
    ['tam', "The tolls go up. I believe I said so. I may only have thought it, near you."],
    ['crake', "You thought it very loudly."],
  ]],
  ['toll3', 51, cause('toll'), [
    ['brack', "Good stall! Bad ENDING!"],
    ['crake', "The ending is the part one is paid for."],
  ]],
  ['last', 70, lost((r) => r.leg === 12), [
    ['narr', "Nobody says anything. Somebody moves up so you can have the good end of the bench."],
    ['odd', "Twelfth toll."],
    ['pim', "...I haven't got one for that."],
  ]],
  ['last2', 66, lost((r) => r.leg === 12), [
    ['brack', "I could SEE the sun! I'd got my HAT on!"],
    ['lees', "Give the child a bun."],
  ]],
]);

// Who you lost to, and who you beat.
const BOSS = talks('dawn', 'boss', [
  ['glut1', 59, fellTo('glut'), [
    ['odd', "You kept selling the same thing to people who were already carrying six."],
    ['lees', "There's always the breath on the window, dear. Nobody floods the market in that."],
  ]],
  ['glut2', 48, beat('glut'), [
    ['crake', "The Glut is still washing in. The gulls have your best stock. They look wealthy."],
    ['pim', "One of them has opened a STALL!"],
  ]],
  ['fold1', 59, fellTo('fold'), [
    ['oriel', "They only wanted to be asked nicely. One glass each. You could have poured for them."],
    ['tam', "I once went a whole year without being asked nicely. One notices."],
  ]],
  ['fold2', 48, beat('fold'), [
    ['oriel', "The Hands went back to work. The small one on the end is still sulking."],
    ['hare', "They got what they asked for! What DID they ask for?"],
    ['oriel', "To be called by their names. They haven't got names. It took most of the night."],
  ]],
  ['damp1', 59, fellTo('damp'), [
    ['lees', "It got into the shelf, dear. Oldest first. It has very good taste."],
    ['crake', "Sell the old one before it reaches the young one. I would draw it, but my paper has gone soft."],
  ]],
  ['damp2', 48, beat('damp'), [
    ['lees', "You saw the Damp off. I've had it in my knees since before there were knees."],
    ['brack', "Is that a lot of years?"],
    ['lees', "It's a lot of knees."],
  ]],
  ['call1', 59, fellTo('call'), [
    ['tam', "I knew most of them. The queue, I mean. I'd have introduced you, but it seemed late."],
    ['hare', "Two of them were looking for ME. I was under the plank."],
  ]],
  ['call2', 48, beat('call'), [
    ['hare', "You paid them ALL? Every one? To their FACES?"],
    ['tam', "I found it very moving. I moved."],
  ]],
  ['opp1', 60, fellTo('oppos'), [
    ['crake', "It copies you. Next time, do something you would hate to see copied."],
    ['brack', "Break a bottle at it!"],
    ['crake', "I was working up to that."],
  ]],
  ['opp2', 60, fellTo('oppos'), [
    ['odd', "Beaten by your own outline. Doing your own pours. It had done its hair, though."],
    ['pim', "It had a very fine teacher!"],
  ]],
  ['opp3', 50, (f) => beat('oppos')(f) && f.lastRun.oppositeCracks > 0, [
    ['hare', "You cracked that bottle on PURPOSE. And it stood there and did it as well!"],
    ['crake', "Two breakages from one mistake. I applauded until my gloves split."],
  ]],
  ['opp4', 47, beat('oppos'), [
    ['oriel', "The other stall is still there. It's packing up. It's packing up the way you do."],
    ['narr', "Across the sand, eight seconds later, something looks up at you."],
  ]],
  ['buy1', 60, fellTo('buyer'), [
    ['tam', "He is always polite. He always pays. I have never been able to fault him."],
    ['tam', "That's what I would worry about."],
  ]],
  ['buy2', 60, fellTo('buyer'), [
    ['lees', "He took the things you minded about, dear. They always know. It's how you stand in front of them."],
    ['hare', "Put your worst on the plank first! That's how I got rid of my luck!"],
  ]],
  ['buy3', 50, beat('buyer'), [
    ['moon', "I saw the big hand go back up. It was holding its thumb."],
    ['brack', "HA! What did you SELL him?"],
    ['crake', "The bill, I believe."],
  ]],
  ['audit1', 61, lost((r) => r.tide >= 12 && r.leg >= 4), [
    ['moon', "I counted it. Then I counted it honestly."],
    ['hare', "She used to do that with my pockets."],
  ]],
  ['audit2', 51, last((r) => r.tide >= 12 && r.bossesBeaten.length > 0), [
    ['moon', "Your figures were correct. I have been through them nine times."],
    ['hare', "That's as near as she gets to a kiss."],
  ]],
]);

// The machine you built.
const COMBO = talks('dawn', 'combo', [
  ['monster', 62, fired('brack.no_stopper', 'oriel.the_good_one'), [
    ['brack', "One pour! ONE! And then every Hand on the plank doing it back at you!"],
    ['oriel', "They dream about it. I've had to take it off two of them. It's still dripping."],
  ]],
  ['stopper', 46, fired('brack.no_stopper'), [
    ['brack', "No stopper! That's how I was brought up! No stopper, no roof, one shoe!"],
    ['odd', "Explains the roof."],
  ]],
  ['forked', 45, fired('brack.forked'), [
    ['lees', "Your lightning got in among my shelf, dear. A year older, every one of them, in a blink."],
    ['brack', "You're WELCOME!"],
    ['lees', "I'd been telling one of those a story. It missed the middle."],
  ]],
  ['gasp', 46, fired('brack.last_gasp'), [
    ['hare', "You let go with NOTHING left! A tenth of a second! What do you do for the rest of the day?"],
    ['crake', "I had my hands over my ears. I had them ready to clap."],
  ]],
  ['loaded', 45, fired('brack.loaded_weather'), [
    ['odd', "Honest, honest, honest, honest, and then you robbed a man blind."],
    ['brack', "That's what WEATHER is! It's lovely until it isn't!"],
  ]],
  ['half', 45, ran('brack.half_full'), [
    ['tam', "Every bottle came to you half full already. You didn't ask who had been at them."],
    ['odd', "Me. I had a sip of each. You're welcome."],
  ]],
  ['sits', 49, fired('brack.storm_sits'), [
    ['brack', "It SAT! On your stall! It's never sat for anyone! What did you DO?"],
    ['narr', "There is a singed ring on the plank, about the size of a contented storm."],
  ]],
  ['neck', 45, fired('brack.second_neck'), [
    ['crake', "Two necks on a bottle. My old master would have had you whipped."],
    ['brack', "Strict, was he?"],
    ['crake', "He had two necks himself. He was sensitive about it."],
  ]],
  ['allinone', 47, fired('lees.all_in_one'), [
    ['lees', "You melted a whole shelf down into one. I've not seen that done since my third husband."],
    ['hare', "What was in the rest of them?"],
    ['lees', "My first two, mostly."],
  ]],
  ['patience', 47, fired('lees.do_not_disturb'), [
    ['lees', "You sat there with your thumb in the air and sold nothing at all. I was so proud I nearly woke up."],
    ['odd', "I thought you'd died. I'd started on your bun."],
  ]],
  ['measure', 47, fired('pimodd.any_measure'), [
    ['pim', "Tap tap tap! Like rain on a rich man!"],
    ['odd', "Like a woodpecker who owes money."],
  ]],
  ['parade', 48, fired('pimodd.the_parade'), [
    ['pim', "The PARADE! Did you see them? They had a TUBA!"],
    ['odd', "And then they all went home and you'd got one old man and the tuba."],
  ]],
  ['breakage', 47, fired('crake.good_breakage'), [
    ['crake', "{Cracks} breakages. I counted them in like geese."],
    ['lees', "You've cut your thumb, dear."],
    ['crake', "It's a very good cut."],
  ]],
  ['stained', 47, fired('crake.stained_glass'), [
    ['crake', "The window you made is still out there. The sea is going through it in four colours."],
    ['oriel', "A fish stopped to look. I've got it here, if anyone wants a fish's afternoon."],
  ]],
  ['thin', 46, fired('crake.thin_glass'), [
    ['crake', "Thin glass. Most people are too well brought up."],
    ['pim', "They came CLOSER when it broke! Oh, I like a crowd with no sense!"],
  ]],
  ['paidfirst', 47, fired('tam.paid_first'), [
    ['tam', "They paid you before you poured. Did you enjoy that? I always found it went to my head."],
    ['crake', "You have not got one."],
    ['tam', "It went to the place."],
  ]],
  ['weight', 47, fired('tam.weight_of_it'), [
    ['hare', "Rich because you owed so much! I tried that! It only works if you're HER favourite!"],
    ['moon', "You were my favourite."],
    ['narr', "The Hare spills his tea."],
  ]],
  ['somebody', 48, fired('tam.somebody_elses'), [
    ['tam', "The gentleman you pinned your debt on came ashore about four. He asked for you by hat."],
    ['tam', "I said you were expected. I didn't say where."],
  ]],
  ['again', 47, fired('oriel.again_again'), [
    ['oriel', "Ten seconds of last night are still going round. I can hear you being quite good."],
    ['odd', "I can hear you sneezing. It's in there. Every ten seconds."],
  ]],
  ['forget', 47, ran('oriel.forget_me'), [
    ['oriel', "You had Forget Me on you last night. Did you press it?"],
    ['narr', "You think about this for some time."],
    ['oriel', "That's what I like about that one. It's never any use asking."],
  ]],
  ['callit', 47, fired('hare.call_it'), [
    ['hare', "Tossing the Moon for the rent! I'd kiss you, but she's looking!"],
    ['moon', "I am looking."],
  ]],
  ['wrong', 46, fired('hare.wrong_bottle'), [
    ['hare', "That wasn't your stock! You'd never SEEN it before! And you poured it like an old friend!"],
    ['tam', "Most trades come to that."],
  ]],
  ['pact', 44, last((r) => r.pactIds.length > 0), [
    ['narr', "Two of the backers are sitting closer than usual. Neither will discuss it."],
    ['odd', "You got them to sign the same bit of paper. Some of us can't share a sleeve."],
  ]],
  ['pacts', 45, last((r) => r.pactIds.length >= 2), [
    ['crake', "Two pacts in a night. You have us agreeing with each other. It's unhealthy."],
    ['brack', "I DISAGREE!"],
    ['crake', "Thank you."],
  ]],
  ['butter', 47, fired('crake.butterfingers'), [
    ['crake', "You sold a bottle and dropped it. Then you sold another, and dropped that. I took my hat off."],
    ['lees', "You can't sweep up in that hat, dear."],
    ['crake', "I was not sweeping. I was being respectful."],
  ]],
  ['manners', 47, fired('pimodd.bad_manners'), [
    ['odd', "They queued up to be robbed. I told one he was a fool, and he asked how much."],
    ['pim', "And he's coming back with his MOTHER!"],
  ]],
  ['breath', 46, fired('pimodd.one_breath'), [
    ['pim', "You served them without once letting GO! One long lovely pour! I forgot to breathe!"],
    ['odd', "I didn't. I had his go as well."],
  ]],
  ['water', 48, fired('tam.under_water'), [
    ['tam', "You were worth less than nothing for some of last night. I have never seen trade so brisk."],
    ['brack', "HOW does that WORK?"],
    ['tam', "I should hate to be the one who looked into it."],
  ]],
  ['slate', 46, fired('tam.on_the_slate'), [
    ['tam', "You bought a good deal last night with money I wouldn't have described as yours."],
    ['moon', "I would describe it."],
  ]],
  ['nobody', 48, fired('tam.nobody_pays'), [
    ['moon', "Somebody did not pay me last night."],
    ['tam', "Nobody did, in point of fact. It is all written down."],
    ['narr', "The Moon looks at Tam for a long while. It's difficult to tell where."],
  ]],
  ['vinegar', 47, fired('lees.vinegar'), [
    ['lees', "One of them turned on you, dear. I heard it go. They sulk for ten seconds, and then they mean it."],
    ['odd', "I had it on my chips. Not bad."],
  ]],
  ['bottomless', 46, fired('lees.bottomless'), [
    ['hare', "You sold a man a bottle, and he went off happy, and the bottle was still on the SHELF!"],
    ['lees', "He got a year out of it. That's more than most people get out of me."],
  ]],
  ['daydream', 47, fired('oriel.daydream'), [
    ['oriel', "You drifted off, and the Hands poured deeper. They like you best when you're elsewhere."],
    ['crake', "They are not alone in that."],
  ]],
  ['retired', 48, fired('oriel.early_retirement'), [
    ['oriel', "You put your bottle down and just sat. How was it?"],
    ['odd', "It hummed. Four minutes in and it was telling the Hands how it used to be done."],
  ]],
  ['dust', 47, fired('hare.dust'), [
    ['hare', "The dead middle, or NOTHING! No pudding, no second place! I taught you that!"],
    ['pim', "And you got so MUCH nothing! Nobody gets nothing like you do!"],
  ]],
  ['cup', 47, fired('hare.under_a_cup'), [
    ['hare', "I hid that cup so well that I'd forgotten which. I was as excited as you were."],
    ['tam', "He had it in his other hand."],
    ['hare', "I was VERY excited."],
  ]],
  ['ride', 47, fired('hare.let_it_ride'), [
    ['hare', "You had a pot going! You could have TAKEN it! Did you take it? Don't tell me!"],
    ['moon', "He never took it."],
    ['hare', "She's not talking about you."],
  ]],
  ['watch', 46, fired('hare.pawned_watch'), [
    ['lees', "You burnt time last night, dear. On purpose. I had to go and lie down."],
    ['hare', "It was going to go ANYWAY!"],
  ]],
  ['strings', 48, fired('pact.puppet_strings'), [
    ['oriel', "They only moved when you did. Every finger. You scratched your nose, and forty glasses went over."],
    ['odd', "Best bit of the night."],
  ]],
  ['encore', 48, fired('pact.encore'), [
    ['pim', "You broke one and they shouted for ANOTHER! They were throwing flowers!"],
    ['odd', "Those were gloves. They'd still got the frost in them."],
    ['crake', "I threw a glove. I regret nothing but the glove."],
  ]],
  ['insured', 48, fired('pact.insurance_job'), [
    ['tam', "A number of bottles met with accidents last night. All covered. I'm sure you were devastated."],
    ['crake', "I was there. It was like watching a child with a drum."],
  ]],
]);

// Whose table you kept going back to, and whose you walked past.
const TASTE = talks('dawn', 'taste', [
  ['brack', 40, heavy('brack'), [
    ['brack', "MY night, that was! Mostly mine! Everybody SAW!"],
    ['crake', "Everybody heard. There is a woman in Lower Ness who has written to complain."],
  ]],
  ['lees', 40, heavy('lees'), [
    ['lees', "You kept coming back to my table, dear. I thought at first you were lost."],
    ['hare', "Four of hers in one night! You'll be wearing a shawl by spring!"],
  ]],
  ['pimodd', 40, heavy('pimodd'), [
    ['pim', "You chose US! Again and again! What TASTE!"],
    ['odd', "Nobody chooses us twice. What's wrong with you?"],
  ]],
  ['crake', 40, heavy('crake'), [
    ['crake', "You took a great deal of my advice. How are your hands?"],
    ['narr', "You hold them up."],
    ['crake', "Yes. That's the look."],
  ]],
  ['tam', 40, heavy('tam'), [
    ['tam', "You trusted me several times last night. I'd like you to know I noticed."],
    ['lees', "He means he's touched, dear. He's had the tablecloth washed."],
  ]],
  ['oriel', 40, heavy('oriel'), [
    ['oriel', "You let the Hands do nearly all of it. Do you remember any of last night?"],
    ['oriel', "Good. I do. Would you like to buy some?"],
  ]],
  ['hare', 40, heavy('hare'), [
    ['hare', "You took every bet I had. Nobody takes EVERY bet. I had to make some up."],
    ['moon', "He was the same about breakfast."],
  ]],
  ['loyal', 42, last((r) => { const n = Object.keys(r.backersPicked).length; return n === 1 && total(r.backersPicked) >= 5; }), [
    ['tam', "One table, all night. The rest of us sat there with our cards out."],
    ['odd', "I ironed my half of the shirt."],
  ]],
  ['all', 42, last((r) => Object.keys(r.backersPicked).length === 7), [
    ['crake', "You took something from every one of us. I have known magpies with more of a plan."],
    ['odd', "One of mine was only there to keep the table level."],
  ]],
]);

const SNUB = talks('dawn', 'snub', [
  ['brack1', 44, snubbed('brack'), [
    ['narr', "Brack has turned his back on you. It takes up most of the view."],
    ['brack', "I'M NOT SULKING."],
    ['crake', "There's a small cloud over his cup."],
  ]],
  ['brack2', 41, snubbed('brack'), [
    ['brack', "Walked RIGHT past my table! With your CAREFUL little face on!"],
    ['oriel', "He practised what he was going to say to you. He had a card."],
  ]],
  ['lees1', 44, snubbed('lees'), [
    ['lees', "You walked past my table, dear. That's all right. People do, and then they're dead."],
    ['hare', "She means that kindly."],
    ['lees', "I do."],
  ]],
  ['lees2', 41, snubbed('lees'), [
    ['lees', "I'd knitted you something. It doesn't matter. It'll fit somebody."],
    ['narr', "It has your name on it."],
  ]],
  ['pimodd1', 44, snubbed('pimodd'), [
    ['pim', "We hardly noticed! We were so busy! Weren't we busy?"],
    ['odd', "He cried on my shoulder. It's his shoulder as well, so I got the other half."],
  ]],
  ['pimodd2', 41, snubbed('pimodd'), [
    ['odd', "Tell him we're not hurt."],
    ['pim', "Tell HIM I never said we were!"],
    ['crake', "You turned down their table and now they are nearly talking. Do it again."],
  ]],
  ['crake1', 44, (f) => snubbed('crake')(f) && f.lastRun.cracks === 0, [
    ['crake', "You passed my table last night. And you came home without a scratch. I make no comment."],
    ['lees', "That was a comment, dear."],
  ]],
  ['crake2', 41, snubbed('crake'), [
    ['crake', "I had three things on that table I have never shown anybody."],
    ['crake', "They remain so."],
  ]],
  ['tam1', 44, snubbed('tam'), [
    ['tam', "You left my table with your hands empty. Quite right. I'd have advised it, if you had asked."],
    ['odd', "He's been folding that napkin for an hour."],
  ]],
  ['tam2', 41, snubbed('tam'), [
    ['tam', "I wasn't offended. I had an offended look ready, and nothing to put it on."],
    ['lees', "Drink your tea, dear. Wherever it goes."],
  ]],
  ['oriel1', 44, snubbed('oriel'), [
    ['oriel', "You didn't stop at my table. I've gone back and checked. You didn't stop there either."],
    ['oriel', "I'm not cross. I've got somebody's cross here, though, if you'd like to see it."],
  ]],
  ['oriel2', 41, snubbed('oriel'), [
    ['oriel', "It's all right. I'll have forgotten by..."],
    ['oriel', "Who are you all looking at?"],
  ]],
  ['hare1', 44, snubbed('hare'), [
    ['hare', "I gave seven to two you'd sit down with me. Seven to TWO. I had friends in on that."],
    ['tam', "Friends."],
    ['hare', "People I owe. It's the same people."],
  ]],
  ['hare2', 41, snubbed('hare'), [
    ['hare', "You looked at my table, you looked at me, and you walked. Do you know who else did that?"],
    ['moon', "I do."],
  ]],
  ['habit', 46, (f) => Object.keys(f.snubs).some((b) => f.snubs[b] >= 5 && f.picks[b] === 0), [
    ['tam', "There is one of us you never sit with. We've all agreed not to say which."],
    ['odd', "It's going round the table like a cold."],
  ]],
]);

// The glass you took out. There is only ever one of you: the others lend you theirs, and some of the habits come with it.
const VESSEL = talks('dawn', 'vessel', [
  ['loan', 62, (f) => !!f.lastRun && f.lastRun.vessel !== 'errand', [
    ['crake', "That was not your own glass last night."],
    ['tam', "They lend it to you, and a little of themselves with it. It washes off by morning."],
    ['odd', "Mostly."],
    ['narr', "You find you've folded your napkin in a way you never learnt."],
  ], { once: true }],
  ['errand', 25, (f) => sailed('errand')(f) && f.runs >= 8, [
    ['odd', "Your own bottle again. No fuss, no cleverness."],
    ['pim', "A CLASSIC!"],
    ['odd', "I was being nice. That was me being nice. He's ruined it."],
  ]],
  ['thimble1', 45, sailed('thimble'), [
    ['pim', "The Thimble Boy's glass! Fill, pop, fill, pop! I got through a whole sandwich in time to it!"],
    ['crake', "Two rings. I have ground bigger glasses than that for a mole."],
  ]],
  ['thimble2', 38, sailed('thimble'), [
    ['lees', "You had the boy's glass, so you had the boy's manners. Nothing stood a minute. I told him so in the spring."],
    ['oriel', "What did he say?"],
    ['lees', "He'd gone, dear."],
  ]],
  ['clerk1', 45, sailed('clerk'), [
    ['tam', "The Clerk's glass comes with the Clerk's debts. You began owing more than most people finish with."],
    ['narr', "Someone has left a wet receipt on the bench. It thanks you for the loan of your lungs."],
  ]],
  ['clerk2', 38, sailed('clerk'), [
    ['hare', "Do you know you wrote it all DOWN last night? What you owed? In INK? That's him, that is!"],
    ['crake', "And then one drowns. It saves blotting."],
  ]],
  ['diver1', 45, sailed('diver'), [
    ['brack', "TWELVE RINGS! Now THAT'S a glass! I went and stood next to it!"],
    ['odd', "You blocked the queue."],
    ['brack', "I WAS the queue!"],
  ]],
  ['diver2', 38, sailed('diver'), [
    ['lees', "All that time to fill it, and you just stood there and let it come up. The Diver has lovely manners."],
    ['pim', "And the CROWD! Holding its breath!"],
    ['odd', "It's a diver's glass, you fool. That's them being polite."],
  ]],
  ['glass1', 45, sailed('glass'), [
    ['crake', "The Glass-Eater lends you a bottle that is cracked already. I find that very honest."],
    ['lees', "What does she say about it?"],
    ['crake', "Crunch, chiefly."],
  ]],
  ['glass2', 38, sailed('glass'), [
    ['narr', "The Glass-Eater came to fetch her bottle, and stayed for tea. There are two cups fewer."],
    ['lees', "She asked very nicely if we'd finished with them."],
  ]],
]);

// Winning. They don't quite know what to do with it.
const WIN = talks('dawn', 'win', [
  ['first', 97, (f) => won(() => true)(f) && f.wins === 1, [
    ['narr', "You walk up out of the sea bed owning it. The bench goes quiet."],
    ['odd', "Well, that's thrown me."],
    ['moon', "Paid. All twelve. I had already let your place."],
    ['tam', "She has something for you, in return. I have the list here."],
  ], { once: true, tag: 'win' }],
  ['again', 50, (f) => won(() => true)(f) && f.wins >= 2, [
    ['moon', "Paid."],
    ['hare', "That's seven words shorter than last time. She's warming to you."],
  ]],
  ['odds', 49, won(() => true), [
    ['hare', "I lost a coat on you last night. I'd bet against. I was so sure of you."],
    ['lees', "That doesn't make sense, dear."],
    ['hare', "I'm TIRED. I've got no COAT."],
  ]],
  ['brim', 48, won((r) => r.greedy > r.honest + r.trues), [
    ['brack', "You overcharged them ALL NIGHT and you WON! I'm going to CRY!"],
    ['narr', "It starts to rain, indoors."],
  ]],
  ['honest', 48, won((r) => r.honest + r.trues > 4 * (r.greedy + 1)), [
    ['pim', "An honest win! Measure after measure! They'll be talking about it for years!"],
    ['odd', "They won't. Nobody ever told a story about getting what they paid for."],
  ]],
  ['clean', 60, won((r) => r.cracks === 0), [
    ['crake', "You owned the market by dawn and you did not break a single glass."],
    ['crake', "I hope you're ashamed."],
  ]],
  ['scrape', 58, won((r) => r.lampsLeft === 1), [
    ['oriel', "One lamp. You did the end of it by one lamp. I've put that on its own spool."],
    ['hare', "I couldn't watch. I watched. I couldn't, though."],
  ]],
  ['whole', 52, won((r) => r.lampsLeft >= 3), [
    ['tam', "All three lamps still lit. I wonder if you were trying."],
    ['odd', "Smug, isn't it, the light off three lamps."],
  ]],
  ['streak', 55, (f) => won(() => true)(f) && f.winStreak >= 3, [
    ['moon', "You have beaten me {wins} times now. I should like to see your shoes."],
    ['hare', "She thinks you're standing on something."],
  ]],
  ['owe', 57, won((r) => r.debt > 0), [
    ['tam', "You own the whole market and you still owe for it. I have never been so fond of anyone."],
    ['moon', "I am sending somebody round."],
  ]],
  ['fast', 50, won((r) => r.timeS > 0 && r.timeS < 1200), [
    ['lees', "All done already? I'd only just got comfortable."],
    ['crake', "You paid her so early she had to go and find a purse."],
  ]],
]);

// Runs of luck, odd habits, and round numbers.
const HABIT = talks('dawn', 'habit', [
  ['lose3', 64, (f) => f.lossStreak === 3, [
    ['brack', "Three in a row! You know what that means?"],
    ['odd', "It means three."],
  ]],
  ['lose5', 64, (f) => f.lossStreak === 5, [
    ['pim', "You're so CONSISTENT!"],
    ['lees', "I lost for ninety years once, dear. Then I had a very good Wednesday."],
  ]],
  ['lose8', 57, (f) => f.lossStreak >= 8, [
    ['tam', "{Streak} nights running. The sea has begun to leave you things."],
    ['narr', "There is a wet boot on your end of the bench. It has a bow on it."],
  ]],
  ['best', 65, (f) => lost((r) => r.furthest && r.leg >= 5)(f) && f.wins === 0, [
    ['hare', "That's the furthest you've got. Toll {leg}. I had you down for {leg}. I'm RICH."],
    ['crake', "What did you win?"],
    ['hare', "Odd's half of the bun."],
  ]],
  ['ten', 64, (f) => f.runs === 10, [
    ['odd', "Ten nights. That's your cup now. The one with the crack."],
    ['crake', "I chose it."],
  ]],
  ['quarter', 64, (f) => f.runs === 25, [
    ['moon', "Twenty-five nights. I had stopped learning their names by three."],
    ['hare', "She knows yours. She's been saying it to the tide to see how it sounds."],
  ]],
  ['fifty', 64, (f) => f.runs === 50, [
    ['lees', "Fifty nights, dear. I've had marriages that weren't."],
    ['pim', "We got you a CAKE!"],
    ['odd', "He ate it. I tasted it."],
  ]],
  ['hands', 43, last((r) => r.handsShare > 0.65), [
    ['crake', "The Hands made most of that. What did you do?"],
    ['pim', "SUPERVISED! Magnificently!"],
    ['odd', "It was asleep. A crab had moved into its boot."],
  ]],
  ['thumb', 43, last((r) => r.thumbShare > 0.7), [
    ['oriel', "You did nearly every one yourself. You can hire a Hand, you know. They don't bite."],
    ['odd', "One bites."],
  ]],
  ['shelf', 43, last((r) => r.shelfShare > 0.5), [
    ['lees', "Most of last night came off the shelf. You see? You can be taught to do nothing."],
    ['brack', "I could NEVER!"],
    ['lees', "No, dear."],
  ]],
  ['crowd', 44, last((r) => r.crowdPeak >= 200), [
    ['pim', "The QUEUE! It went over the sandbar! It had its own weather!"],
    ['brack', "I noticed that! Nice bit of drizzle about the middle!"],
  ]],
  ['trues', 43, last((r) => r.trues >= 40), [
    ['crake', "{Trues} pours dead on the line. I measured, because I did not believe you."],
    ['crake', "I still do not. I am keeping the ruler."],
  ]],
  ['cracks', 44, last((r) => r.cracks >= 12 && !hasPerk(r.perks, 'crake.good_breakage')), [
    ['crake', "{Cracks} bottles. And none of it my doing. You did it for the love of it."],
    ['narr', "Crake moves up, and pats the bench."],
  ]],
  ['pawn1', 46, last((r) => r.pawned.length > 0), [
    ['tam', "You left something in the pawn-stall. It's in the window. It's looking out."],
    ['odd', "I waved at it. It didn't wave back. It's got your manners."],
  ]],
  ['pawn2', 40, last((r) => r.pawned.length > 1), [
    ['hare', "Two in pawn! I've still got a brother in there!"],
    ['tam', "He is very reasonably priced."],
  ]],
  ['stall1', 47, last((r) => r.lostStallFound), [
    ['oriel', "You found your own stall out there, with the lamp still lit. Was anybody in it?"],
    ['oriel', "Don't tell me. I sold somebody the answer to that."],
  ]],
  ['stall2', 42, last((r) => r.lostStallFound), [
    ['lees', "You left a lamp on in that old stall of yours. Somebody's been trimming it."],
    ['narr', "Everyone at the table looks at Brack. Brack looks at the kettle."],
  ]],
  ['bets1', 44, last((r) => r.gamblesLost >= 2), [
    ['hare', "You lost those bets fair. I showed you the odds. Did I not show you the odds?"],
    ['odd', "He's going to say you were unlucky. It's coming. Look at his ears."],
    ['hare', "...You were unlucky."],
  ]],
  ['bets2', 44, last((r) => r.gamblesWon >= 2), [
    ['hare', "You keep WINNING. Do you know how that makes me feel? Do it again."],
    ['tam', "He has never had a friend who could pay."],
  ]],
  ['tide1', 46, last((r) => r.tide >= 1), [
    ['moon', "I made it harder. You came anyway. I shall have to think of something else."],
    ['hare', "She used to say that to me about doors."],
  ]],
  ['tide6', 49, last((r) => r.tide >= 6), [
    ['crake', "Nobody asks for a sixth spring tide."],
    ['lees', "I did, dear, when I was young. It's where I left my waist."],
  ]],
  ['tide12', 63, last((r) => r.tide >= 12), [
    ['narr', "There is nothing higher than a twelfth tide. The Moon has come down quite close to look."],
    ['moon', "What ARE you?"],
    ['odd', "Overtired."],
  ]],
]);

// No occasion at all. Six o'clock in the morning, more or less.
const IDLE = talks('dawn', 'idle', [
  ['tea', 12, null, [
    ['crake', "This tea has been made with the same leaves since the last low tide."],
    ['lees', "They're only just coming into their own."],
  ]],
  ['roof', 12, null, [
    ['pim', "I do love sitting under a boat! You always know where the boat is!"],
    ['odd', "It's an odd thing to be smug about."],
  ]],
  ['bun', 12, null, [
    ['odd', "There's one bun. I'm not saying whose it is. I'm saying I've licked it."],
    ['pim', "Isn't he DIRECT!"],
  ]],
  ['colour', 12, null, [
    ['oriel', "Somebody paid me with a colour last night. It's not one we have."],
    ['brack', "What's it like?"],
    ['oriel', "Like brown, but pleased about it. It's gone off already."],
  ]],
  ['hat', 12, null, [
    ['hare', "Two to one Brack's hat points north before I finish this sentence."],
    ['narr', "It does."],
    ['hare', "I meant the OTHER north."],
  ]],
  ['leash', 12, null, [
    ['odd', "Your lightning's on my foot."],
    ['brack', "She LIKES you!"],
    ['odd', "I can't feel my foot."],
    ['brack', "She likes you a LOT!"],
  ]],
  ['nose', 12, null, [
    ['oriel', "Tam, were you here yesterday?"],
    ['tam', "I was."],
    ['oriel', "I've got you down as a coat."],
    ['tam', "It was a quiet day."],
  ]],
  ['stitch', 12, null, [
    ['brack', "What are you knitting?"],
    ['lees', "I started it as a scarf, dear. That was two kings ago. I think now it's a road."],
  ]],
  ['window', 12, null, [
    ['crake', "Someone in the village has a new window. South wall. Very clean."],
    ['lees', "No, Crake."],
    ['crake', "I was only saying where it was."],
  ]],
  ['gull', 11, null, [
    ['narr', "A gull lands on the boat. Odd insults it. Pim tells it that it has lovely feet."],
    ['narr', "The gull buys two tickets. Nobody was selling tickets."],
  ]],
  ['price', 12, null, [
    ['brack', "What's the most you ever got for a thing?"],
    ['tam', "I once sold a man his own front door. He was standing in it."],
    ['brack', "And he PAID you?"],
    ['tam', "He asked if it came in green."],
  ]],
  ['biscuit', 11, null, [
    ['lees', "I've been keeping you a biscuit, dear."],
    ['narr', "It is very old. It has a king on it. It isn't a king that anybody has heard of."],
    ['lees', "No. It was a very short war."],
  ]],
  ['moonset', 11, null, [
    ['moon', "I am going down now. Nobody touch anything."],
    ['narr', "Six hands and two paws come away from the biscuit tin."],
  ]],
  ['count', 11, null, [
    ['crake', "I have counted the cups. There are the same number as yesterday."],
    ['hare', "You sound sad."],
    ['crake', "I had hopes of you all."],
  ]],
  ['sand', 11, null, [
    ['odd', "There's sand in this bun."],
    ['pim', "There's a bun in that sand! It's all in how you look at it!"],
    ['narr', "Odd looks at it. He eats round it, on Pim's side."],
  ]],
  ['weather', 11, null, [
    ['brack', "Know what I can smell? Weather!"],
    ['crake', "That is the kettle."],
    ['brack', "SMALL weather!"],
  ]],
  ['mirror', 11, null, [
    ['oriel', "Did I say this yesterday?"],
    ['odd', "Yes."],
    ['oriel', "Was I right?"],
    ['odd', "No."],
  ]],
  ['drawer', 11, null, [
    ['hare', "One of your drawers just sneezed."],
    ['lees', "That's November. Leave it be, it's teething."],
  ]],
  ['name', 11, (f) => !f.lotsRegained.includes('name'), [
    ['oriel', "Pass the milk, Small Ch..."],
    ['oriel', "Sorry. No. That's not yours. I mean, it's not mine. Is there milk?"],
  ]],
]);

const tagged = (list, tag) => list.map((e) => ({ ...e, tag: e.tag || tag }));
export const DAWN = [
  ...tagged(CAUSE, 'cause'), ...tagged(BOSS, 'boss'), ...tagged(COMBO, 'combo'), ...tagged(TASTE, 'taste'),
  ...tagged(SNUB, 'snub'), ...tagged(VESSEL, 'vessel'), ...tagged(WIN, 'win'), ...tagged(HABIT, 'habit'), ...tagged(IDLE, 'idle'),
];
