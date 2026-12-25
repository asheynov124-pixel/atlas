// Everything anybody says in Moonwrack. For the UI:
//
//   const e = pick(kind, facts, mem.seen, rng);              // select.js; null means say nothing
//   if (e) { show(render(e, facts)); mem.seen = mark(mem.seen, e.id); }     // [{ who, text }]
//
// kind                        when
//   greet.<backer>            a backer leans in with the draft
//   picked.<b> snubbed.<b>    one was taken / their table was turned down.   pact: a pact was signed
//   bark.<moment>             true streak greedy brim crack dare hire ware milestone shelved shelfSold borrow
//                             repay afford soon paid early missed lastLamp bigSale idle  (say one now and then)
//   crowd                     overheard in the queue, every half minute or so
//   boss.<id>.<part>          named enter taunt beaten lost; folded.unfold calling.settled opposite.cracked
//                             opposite.look buyer.bought buyer.lantern
//   stop.<kind>               also stop.crisis.<choice>, stop.black.<choice>, stop.gamble.won, stop.gamble.lost.   weather.<id>
//   tut.<cue>                 first run only: coin tap hold line honest rings greedy dare brim crack buy hand
//                             ware toll pay miss perk lane shelf debt boss
//   epitaph.<causeOfLoss>     the over screen; epitaph.won when it was a win
//   dawn                      do not pick() these: pickDawn(facts, seen, rng) gives one to three conversations
//   ending                    do not pick() these either: walk ENDING by `cue` and `at`, once `turn.rule` is in seen
//
// facts.js says how to feed all this: watch(), extrasOf(), factsFor(), runFacts(), remember(), storyFlags().
// NAMES holds shop tags, vessel intros, tide remarks, act titles, lamp captions and the words for each new size of
// fortune. For the outline screen use outlineOf(facts), never LOTS itself: LOTS gives the ending away.
import { ARCS } from './arc.js';
import { GRAN } from './gran.js';
import { DAWN } from './dawn.js';
import { GREET } from './greet.js';
import { REACT } from './react.js';
import { BARKS, CROWD, TUTORIAL } from './barks.js';
import { BOSS_LINES } from './bosses.js';
import { STOP_LINES } from './stops.js';
import { EPITAPHS } from './epitaphs.js';

export const STORY = [...GRAN, ...ARCS, ...DAWN, ...GREET, ...REACT, ...BARKS, ...CROWD, ...TUTORIAL, ...BOSS_LINES, ...STOP_LINES, ...EPITAPHS];

export { LOTS, LOT_ORDER, WIN_LOTS, CLUES, ENDING, outlineOf } from './gran.js';
export * as NAMES from './names.js';
export * from './facts.js';
