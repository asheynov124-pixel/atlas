/* Guesses who a message is for, on every keystroke. Never throws.
   Points: "ask" is what a sentence opens with ("proofread ..."), "thing" is what they want made ("caption for"),
   "clue" is anything else, anywhere ("red flag"). Each counts at its best plus a quarter of the rest. "sure" needs
   one unmistakable signal, or kinds that add up, and a clear lead. Lists are [strong, weak, faint], as regular
   expressions on whole words; a plural s is free. */
import type { AgentId } from "./crew";

type Mark = [number, number];
type Kind = "ask" | "thing" | "clue";
type Hit = { who: AgentId; kind: Kind; points: number; mark: Mark };
export type Guess = { state: "quiet" | "sure" | "probably" | "either" | "unsure"; who?: AgentId; other?: AgentId; marks: Mark[] };

const POINTS = { ask: [4, 2.25], thing: [1.75, 0.75], clue: [3, 1.25, 0.5] }, MADE = [4, 2.25];
const SURE = 2.75, SURE_LEAD = 1.75, FLOOR = 1, LEAN = 0.75;
const r = String.raw;

/* Shorthand for the lists; ~ is "a few words". */
const SHORT: Record<string, string> = {
  "~": ".{0,30}?", WE: "(i|we)", MY: "(my|our|the|this|an?)", APPS: "(insta(gram)?|linkedin|facebook|youtube|tik ?tok)",
  FILM: "(photo|picture|video|podcast|reel)", DAY: r`\b((mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?|sun)(day)?)\b`,
  FUN: "(film|song|name|biscuit|cake|pizza|game|joke|book|gift)",
  LAW: r`(visa|passport|licen[cs]e|permi\w+|tax|wage|allowed|legal)`,
  THEY: r`(husband|wife|partner|\w*friend|brother|sister|mum|dad|ex|boss|landlord|builder|he|she|they)`,
  DECIDE: "(tell|sell|buy|quit|leave|take|sign|move|accept|let|lend|pay)",
};
const PEOPLE: Record<AgentId, Record<Kind, string[]>> = {
  voss: {
    ask: [r`compare|research|recommend|look (up|into)|find out|explain (how|why|what)|how do(es)? (?!i |we |you )~ work`,
      r`why|which|who is|what happened|(did|has|have) the|(are|is|do|does) .{2,50} (cheaper|better|safer?|worse|bad for \w+|work)|(best|cheapest|most \w+)(?! (\w+ ){0,2}FUN)|(how|what|am i|can i|do i)(?= .{0,60}LAW)`],
    thing: ["reviews|evidence", "price|hotel|flight|weather"],
    clue: [r`latest|studies|proven|visa|rules (on|for)|interest rate|election|is it true|going rate|the research say|(real|actual) (\w+ )?(cost|number|range|figure)|numbers please|confirmed (by|any)|official(ly)?|minimum wage|set percentage`, r`vs|cheapest|news|side effect|current|right now|these days|rates?|how do(es)? ~(actually|even|work)|do .{3,40} really|against the`, "how (much|long|many|safe)|when|did"],
  },
  chassis: {
    ask: [r`code|automate|debug|(alert|text|email) me ~(when|if)|why (won'?t|does|is|doesn'?t|isn'?t) ~(run|script|formula|site|app|page|total)|keep track of|build (me|us)(?! ([\w'-]+ ){0,3}(case|argument|plan|itinerary|outline|strategy|speech|story|letter|resume|cv|memo|brief|report|essay|proposal|pitch)( ?$| ?[^\w ]| (for|to|of|on|about|against|that|so|if|before|by|and|with|in|under|from|this)\b))`,
      "build|fix|(some)?thing that"],
    thing: [r`app|web ?(site|page)|calculator|tracker|spreadsheet|excel|formula|regex|python|javascript|html|code|dashboard|bot|csv|macro|google sheet`, "sheet|page|quiz|game|tool|form|site|timer|button|files"],
    clue: [r`(page|thing|tool|game|script) (for ~ )?(where|that)|column [a-z]|automatically|(something|\w+) (that )?i can ~(tick|tap|search|spin|filter|drag|drop|share|stick)|keep (re)?(typing|retyping|copying)|spits? out|like (trello|notion|excel|wordle) but|by hand every|[xvh]lookup|pivot|css|sql|null|undefined|404|cop(y|ying) .{3,50} into`, "error"],
  },
  vee: {
    ask: ["(what .{0,12})?(title|words|text|something|say) (?!in )~(with|for|under|on|about) ~FILMs?"],
    thing: ["caption|hashtag|tagline|slogan|headline|tweet|reel|thread|post|(story|video) idea", "APPS|video|content|poll|title|hook|poster|bio|ad"],
    clue: [r`followers|strapline|voice ?over|thumbnail|for (insta|tik ?tok|linkedin)(gram)?(?! ads?)|script for (a|my) (\w+ )?(video|reel|tik ?tok|short)|hook about`, "comment|APPS"],
  },
  quill: {
    ask: [r`re-?(write|word|phrase)|proof ?read|edit|shorten|polish|soften|tighten|(tidy|clean) (up )?(this|my \w+)|make (it|MY|_+) ~(sound|formal|nicer|(less|more) \w+)|say(ing)? no|tell(ing)? MY THEYs?|(an )?out of office`,
      "word|shorter|summari[sz]e|reply|answer"],
    thing: ["blog( ?post)?|letter|email|speech|toast|eulogy|essay|cv|resume|apology|complaint|poem|profile|message|reference|statement|wording|words", "paragraph|text|card|note|draft"],
    clue: [r`better version|adverb|sonnet|ending for|job ad|listing for|response to|what (do|should|can) i (put in|send back|say (back )?to|write (in|to))|thank you note`, "polite(ly)?|grammar|spelling|sound less", "write"],
  },
  milo: {
    ask: [r`(should|do) WE DECIDE|is (it|that|this) (normal|fair|a scam|worth|mad)|(am i|are we) (being|wrong|mad|over\w+)|thinking (of|about)|talk me out|what am i missing|what(('?s| is| could)( go(ing)?)?)? wrong (with|if)|((pick|poke) )?holes in|(be )?honest(ly)?`,
      r`should WE|do WE(?! need| have| want)|is (it|MY|\d+k?) .{0,50}(real|enough|normal|fair|ok|any good)|what do you think`],
    thing: ["pros and cons|(second|honest) opinion", "decision"],
    clue: [r`red flag|(good|bad) idea|worth it|walk away|is it (weird|nuts|crazy|dumb|stupid|mad|silly|odd|insane)|am i (crazy|nuts|mad|wrong|dumb)|is (that|this|it) (standard|too much|a lot|reasonable|legit)|yes or no|my gut|thoughts ?\?|what do you say|bring it up|poke holes|or (let|drop|leave) it|too much for|would you (tell|do|take|go|pay)|(fair|normal)(?= ?\?)|push back|would you (sign|trust|lend)|a scam|the catch|torn between|don'?t know (whether|if)`,
      r`contract|lease|landlord|offer(ed|ing)?|quoted?|risky?|reckon|THEY (just )?(say|think|want)s?(?! to know)|pays`, "or|but"],
  },
  pip: {
    ask: [r`(plan|sort) (out )?MY ~(\w*day|week|month|trip|party|inbox)|(re)?schedule(?! for)|remind me|reply to all|cancel MY|find a (time|day)`,
      "plan|sort|book|move|what do WE need to do|what ~bag"],
    thing: ["check ?list|itinerary|timetable|rota|agenda|meal plan|routine", "calendar|schedule|diary|list|forms"],
    clue: [r`(what|which) order|things to do|inbox|unread|DAY .*DAY|on top of|work backwards|(week|day) by (week|day)|what needs doing|get me through|set me up|lay out (a|my)|back to back|i have \d+ (min\w*|hours?)|break (it|this) down|list what i need`, r`plan|due|deadline|(by|before) (\d+|DAY)|meet up`],
  },
  blip: {
    ask: [r`translate|define|spell|convert \d+\w*|what do(es)? .{1,40} (mean|stand for)|(meaning|capital) of|another word for|how many ~ (in|to) (a|an|the)|who (do|should) i (ring|call|ask)|what (should|can) i (wear|cook|make|eat|watch)|what (day|time) is|how long ~(boil|cook|roast|bake|last)|is an? \w+ an? \w+|who (painted|wrote|sang|invented)|what('?s| is) an? \w+$`,
      r`who won|cook|bake|is it (rude|bad luck)|(best|most \w+) (\w+ ){0,2}FUN`],
    thing: ["recipe|(party|shower) game|joke|riddle|gift", "dinner|lunch|name|fact|questions|story|present|game"],
    clue: [r`bored|can'?t sleep|what (goes|pairs) with|what do i do with|what do (people|you) (wear|bring|say)|(good )?morning(?= ?[!,])|tell me something|time ?zone|another (word|name) for|word for|nickname|(something|anything) to (watch|read)|roman numeral|how long for`, "chicken|pasta|oven|what'?s the difference", "how (do|to|are)|whats?|birthday|dinner"],
  },
};

/* Look like a signal but aren't. Blanked out first, like quoted words. */
const NOT_THIS = words(r`post ?(office|code|box)|build(ing)? (muscle|up|trust|credit)|(dress|zip|qr) code|code (of|word)|test message|write[- ]?off|(in|by) the post|goal ?post|toast with|on toast|best (man|friend|wishes)|making an app|book club`);
const QUOTED = /(^|[\s(:,])(["“][^"”\n]{2,400}["”]|['‘](?=\S)[^\n]{2,400}?[^\s]['’](?!\w))/g;
/* "Make it longer" is about the last answer. */
const FOLLOW_UP = /^(?!.*\b(this|my|the)\b).{0,28}\b(long|short)er\b[^.]{0,20}$/;
const OPENER = /((hi|hey|hello|ok|so|and|also|please|pls|just|any|(can|could|would|will) (yo)?u|help( me| us)?( to| with)?|((i|we)('d| would)?( really| just)? )?(need|want|like)( you)?( to)?|(i'?m )?(looking for|trying to)|(give|get|tell) me|how (do|can|should) (i|we|you)|how to)[ ,!.]+)+/y;
const MAKING = /((make|write|create|draft|do|design|come up with|put together|set up|find|build) )?((me|us) )?/y;
const JOINING = "for|about|to(?!.do)|that|which|where|who|with|from|into?|on|of|and|or|is|are|was|has|have|had|got|so|because|when|if|this|these|by|at|i|we|you|he|she|it|they|what|how|why|do(?! list)|does|did|can|should|not?";
const PHRASE = new RegExp(r`((?!(${JOINING})\b)[\w'&£$-]+ ?){1,7}`, "y");
/* "Letter for ..." wants one; "letter came from" and "my letter" only mention it. */
const WANTED = new RegExp(r`^( ?$| ?[^\w ]| (${JOINING}|option|idea|please)s?\b)`), OWNED = /\b(my|our|his|her|their|the|your|\w+'s)\b/;
const FOREIGN = words("que|para|una|los|por|con|est|les|des|une|pour|avec|je|der|das|und|ist|ich|ein|eine|für|mit|che|não|het|een|voor|ik");
const ENGLISH = words("the|a|my|me|" + JOINING), OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/gu;

function words(list: string, sticky = false): RegExp {
  const full = list.replace(/~|[A-Z]{2,}/g, (name) => SHORT[name]);
  return sticky ? new RegExp(`(${full})(?!\\w)`, "y") : new RegExp(`(?:^|[^\\w'])((?:${full})s?)(?!\\w)`, "g");
}
const IDS = Object.keys(PEOPLE) as AgentId[];
const rules = (kind: Kind) => IDS.flatMap((who) => PEOPLE[who][kind].map((list, n) => ({ who, kind, n, re: words(list, kind === "ask") })));
const ASKS = rules("ask"), THINGS = rules("thing"), ANYWHERE = [...THINGS, ...rules("clue")];

const all = (re: RegExp, text: string) => Array.from(text.matchAll(re), (m): Mark => [m.index + m[0].length - m[1].length, m.index + m[0].length]);
const blank = (s: string) => "_".repeat(s.length);
function endAt(re: RegExp, text: string, from: number): number {
  re.lastIndex = from;
  return from + (re.exec(text)?.[0].length ?? 0);
}
/* Same length, so positions still line up. */
function lower(text: string): string {
  const low = text.toLowerCase();
  return (low.length === text.length ? low : text).replace(/[‘’`]/g, "'").replace(/\s/g, " ");
}

function collect(low: string): Hit[] {
  const hits: Hit[] = [];
  // A request can also begin after punctuation, or "into" ("turn this into a post").
  const starts = [0, ...all(/([.?!:;,] | - | (?:into|then|and|but) )/g, low).map((m) => m[1])];
  for (const at of starts.filter((_, i) => i < 14 || i > starts.length - 7)) {
    const start = endAt(OPENER, low, endAt(/[\s"'(.,!?-]*/y, low, at)), from = endAt(MAKING, low, start);
    const passing = /(,| and) $/.test(low.slice(0, at)) ? 0.6 : 1;
    // After "how do I ..." a thing is only what the verb acts on.
    let acting = /\b(i|we|you|u|to) $/.test(low.slice(at, start));
    for (const { who, kind, n, re } of ASKS) {
      const end = endAt(re, low, start);
      if (end === start) continue;
      hits.push({ who, kind, points: POINTS.ask[n] * (n ? passing : 1), mark: [start, end] });
      acting = true;
    }
    if (acting && from === start) continue;
    // The last thing named is the one wanted: a "recipe scaler" is a scaler.
    const phrase = low.slice(from, endAt(PHRASE, low, from));
    const [last] = THINGS.flatMap((t) => all(t.re, phrase).map(([a, b]) => ({ ...t, a, b }))).sort((x, y) => y.b - x.b || x.a - y.a);
    if (!last) continue;
    const { who, kind, n, a, b } = last, made = start < 40 && !OWNED.test(phrase) && (from > start || WANTED.test(low.slice(from + b)));
    hits.push({ who, kind, points: MADE[n] * (made ? passing : 0.6), mark: [from + a, from + b] });
  }
  for (const { who, kind, n, re } of ANYWHERE) for (const mark of all(re, low)) hits.push({ who, kind, points: POINTS[kind][n], mark });
  return hits.sort((x, y) => y.points - x.points);
}

function weigh(hits: Hit[]) {
  const [a, b] = IDS.map((who) => {
    const used: Hit[] = [];
    let points = 0;
    for (const h of hits) {
      if (h.who !== who || used.some(({ mark }) => mark[0] < h.mark[1] && h.mark[0] < mark[1])) continue; // no word counts twice
      points += used.some((u) => u.kind === h.kind) ? h.points / 4 : h.points;
      used.push(h);
    }
    // Shown as the reason: the words that weighed most. A lone "but" is one only when there is nothing better.
    const told = used.filter((h) => h.points > POINTS.clue[1]);
    return { who, points, marks: (told.length ? told : used.slice(0, 1)).map((h) => h.mark) };
  }).sort((x, y) => y.points - x.points);
  const lead = a.points - b.points;
  return { state: a.points >= SURE && lead >= SURE_LEAD ? "sure" : a.points < FLOOR ? "unsure" : lead >= LEAN ? "probably" : "either", a, b } as const;
}

export function guess(text: string): Guess {
  const quiet: Guess = { state: "quiet", marks: [] }, unsure: Guess = { state: "unsure", marks: [] };
  if (typeof text !== "string") return quiet;
  // Long text: the first 600 and last 200 characters.
  const long = text.length > 800, head = long ? text.slice(0, 600).replace(/\S*$/, "") : text;
  let low = lower(head + (long ? text.slice(-200).replace(/^\S*/, "") : ""));
  const typed = low.trim(), count = typed.split(/ +/).length, letters = typed.match(OTHER_SCRIPT)?.length ?? 0;
  if (letters > typed.length * 0.3) return letters < 6 ? quiet : unsure;
  if (count < 3) return count === 1 && typed.length > 24 ? unsure : quiet;
  low = low.replace(QUOTED, (m, before: string) => before + blank(m.slice(before.length)));
  const foreign = new Set(low.match(FOREIGN)).size;
  if ((foreign > 1 && foreign > new Set(low.match(ENGLISH)).size) || FOLLOW_UP.test(typed)) return unsure;
  low = low.replace(NOT_THIS, (m, it: string) => m.slice(0, -it.length) + blank(it));

  const hits = collect(low), { state, a, b } = weigh(hits);
  if (state === "unsure") return /\w$/.test(low) && count < 4 ? quiet : unsure;
  const marks = whole(state === "either" ? [...a.marks, ...b.marks] : a.marks, text, low, head.length);
  if (state === "either") return { state, who: a.who, other: b.who, marks };
  // The last word may still be growing, "app" into "appointment", so it can't make it sure.
  const safe = /\b\w{1,4}$/.test(low) ? weigh(hits.filter(({ mark: [x, y] }) => y < low.length || y - x > 12)) : { state, a };
  return { state: safe.state === "sure" && safe.a.who === a.who ? state : "probably", who: a.who, marks };
}

/* Whole words, placed in the original. Of a long match, the first two. */
function whole(marks: Mark[], text: string, low: string, cut: number): Mark[] {
  const glued = (i: number) => /^[\p{L}\p{N}\p{M}_'’]{2}/u.test(text.slice(i - 1, i + 1));
  const out: Mark[] = [];
  for (const [from, to] of marks.sort((x, y) => x[0] - y[0])) {
    const shift = from < cut ? 0 : text.length - low.length, last = out.at(-1);
    let a = from + shift, b = shift + (to - from > 26 ? endAt(/\S+ +\S+/y, low, from) : to);
    while (a && glued(a)) a--;
    while (glued(b)) b++;
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/* Talked about as if attached: "this email", "read my draft", "the contract below". Not "this article I read". */
const ATTACHED = words(r`(?:this|these|attached|(?:see|is|read|edit|check|re\w+|critique|shorten|fix|polish|improve|mark|translate|look at|over|cut|make|turn|rate|wrong with|mistakes in|(?:feedback|thoughts) on|(?:think|make) of|through|tidy up|here(?:'?s| is)) my|see the|my(?= draft)|the(?= (?:\w+ ){1,3}(?:below|above|attached|i(?:'?ve| have)? attached))) (?:\w+ )??(cover letter|email|letter|message|contract|terms|lease|article|essay|dissertation|intro\w*|paragraph|draft|document|pdf|report|cv|resume|photo|picture|screenshot|spreadsheet|slides|presentation|transcript|portfolio|menu|recipe|story|poem|statement|invoice|bill|quote|notes|script|code|speech)(?!s? (?:i(?!(?:'?ve| have)? attached)|he|she|we|they|that|by|about|is due|is late)\b)(?=s?(?: ?[^\w ]| ?$| (?:${JOINING}|attached|below|too|any|good|ok|clear|shorter|reasonable|say|mean|make|flow|fair|please|better|intro|actually|before|look|pls|legit|sound|(?:friendli|clear|warm|nic|kind|soft|simpl|tight|punchi|firm|funni)er|clause|i'?ve?)s?\b))`);
/* Only mentioned, or asking how to handle one. */
const GENERAL = words(r`how (?!can i make this)(?:do|can|should|would|long|to)|get an? \w+ to|where|when|who|remind me|do i (?:need|have)|should an?|(?:can|ok to) (?:i )?(?:use|send)|(?:i|just) (?:sent|got|had|found|hate|lost)|can'?t open|(?:write|writing|draft|send|finish|should|will) (?:me |my )?(?:this|these|draft)|(?:this|these) (?:kind|sort|type|week|code of|\w+ is (?:for|about))|email (?:address|account|for me)`);

export function missing(text: string, hasFile: boolean): string | null {
  // Long, on several lines, quoted, or after a colon: probably pasted in.
  if (hasFile || typeof text !== "string" || text.length > 240 || /\n|:\s*\S+\s+\S+\s+\S/.test(text.trim())) return null;
  const low = lower(text);
  if (low.search(QUOTED) >= 0 || low.search(GENERAL) >= 0) return null;
  return low.matchAll(ATTACHED).next().value?.[2] ?? null;
}
