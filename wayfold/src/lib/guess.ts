/* Guesses who a message is for, on the phone, on every keystroke. Never throws.

   How the points work. Each person has three kinds of signal:
     ask    what a sentence opens with: "proofread ...", "should I ..."
     thing  what the person wants to end up with: "caption for", "packing list"
     clue   anything else, anywhere: "red flag"
   Each kind counts at its best, plus a quarter of any others. "sure" takes one signal that settles it, or
   different kinds that add up, and a clear lead over the next person.
   To teach it something, add a word: these are regular expressions on whole words, and a plural s is free. */
import type { AgentId } from "./crew";

type Mark = [number, number];
export type Guess = { state: "quiet" | "sure" | "probably" | "either" | "unsure"; who?: AgentId; other?: AgentId; marks: Mark[] };

/* Every list is [strong, weak]. A thing counts for more when it is what's asked for than when just mentioned. */
const ASK = [4, 2.25], THING = [4, 2.25], MENTIONED = [1.75, 0.75], CLUE = [3, 1];
const SURE = 3.5, SURE_LEAD = 1.75, LEAN = 1, LEAN_LEAD = 0.75;

const APPS = "(instagram|insta|linkedin|facebook|youtube|tik ?tok)";
const DAY = "(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?", CLOCK = "\\d+([:.]\\d\\d)? ?[ap]m|at \\d+|\\d+:\\d\\d";
const PEOPLE: Record<AgentId, { ask: string[]; thing: string[]; clue: string[] }> = {
  voss: {
    ask: ["compare|research|recommend|explain|how (does|do) (?!i |we |you ).{3,50}? work|why (do|does|did|are|is)(?! (my|i|he|she|we|you|it|this|that|his|our) )(?= \\S+ )|(best|cheapest|safest|most \\w+) (?!way).{3,40} (under|for|in|at|to)|who won",
      "why|which|what (actually )?happen(s|ed)|what (did|was|are) the|(did|has|have) the|(are|is|do|does) .{2,50} (cheaper|better|safer|worse|safe|bad for \\w+)|is (it true|there any)|when|how (did|much|far|safe)|do i need an?|best|cheapest"],
    thing: ["reviews|evidence", "price|hotel|flight"],
    clue: ["latest|studies|proven|difference between|in the news|confirmed|visa|rules (on|for)|vs", "actual(ly)?|right now|currently|under [£$€]?\\d+|cheaper"],
  },
  chassis: {
    ask: ["code|automate|debug|why (won'?t|doesn'?t|isn'?t) .{0,30}(run|script|formula|site|app|page)", "build|fix|add an?|convert"],
    thing: ["(web ?)?app|web ?(site|page)|calculator|tracker|spreadsheet|excel|formula|regex|python|javascript|html|code|dashboard|browser \\w+|generator|converter|scaler|bot|csv", "sheet|page|quiz|game|tool|template|form|site|timer|files"],
    clue: ["(page|tool|map|form|game) (for .{3,20} )?(where|that)|script (that|to)|where (i|people|we) (can )?(put|type|tick|enter|add)|it (adds|works out|changes)|\\w*error|column [a-z]|automatically|=[a-z]+", "stopped working"],
  },
  vee: {
    ask: ["caption|what should (i|we) post", "come up with"],
    thing: ["caption|hashtag|tagline|slogan|headline|tweet|reel|tik ?tok|thread|hook|post|" + APPS + " (stor(y|ies)|bio|ad|title|video)|(story|content|video) idea", APPS + "|video|content"],
    clue: ["for (a |my )?" + APPS + "|(my|\\w+'s) (reel|" + APPS + ")|followers|punchy|go viral|to post", "social media"],
  },
  quill: {
    ask: ["rewrite|re-?(word|phrase)|proof ?read|edit|shorten|polish|fix the (grammar|spelling|wording)|make (this|it|my|the) .{0,25}?(shorter|clearer|sound|flow|formal|less \\w+|more \\w+)|help me (say|word|write)|say(ing)? no|tell(ing)? (my|our) (boss|landlord|neighbour|ex|friend|mum)|(look|read) over this|thank.you (note|letter|card)|(an )?out of office|(cut|trim|get) (this|it|my \\w+) (down|to)",
      "word|shorter|summari[sz]e|text"],
    thing: ["(cover )?letter|note|email|speech|toast|eulogy|vow|essay|cv|resume|apology|complaint|(condolence|leaving) card|poem|(dating )?profile|message|reference|statement|bio|words", "paragraph|text|card|invite|draft|sentence"],
    clue: ["sounds? (like|too|more|less)|plain english|too (long|angry|wordy|formal)|(better|shorter) version", "polite|\\d+ words"],
  },
  milo: {
    ask: ["should (i|we)(?= \\w+ )|do (i|we) (take|push|buy|sell|quit|leave|accept|sign|say|move|let|tell|go|pay|just|keep)|is (it|that|this) (normal|fair|legal|legit|a scam|a good|a bad|worth)|(am i|are we) (being|wrong|mad|crazy)|thinking (of|about)|can'?t decide|is .{3,40} worth (it|the)|worth it|talk me (out|through)|what (am i|i'?m) (missing|not seeing)|what(('?s| is| could go) wrong) (with|if)|convince me|(rent|buy|lease|stay) or \\w+",
      "can (they|he|she)|is (this|that|my|the|\\d+k?) .{0,50}(real|enough|normal|fair|ok|right|legit|scam|any good)|signed"],
    thing: ["pros and cons|(second|honest) opinion", "decision"],
    clue: ["red flag|(good|bad) idea|worth it|walk away|(fair|normal|legit|thoughts|take it)(?= ?\\?)|push back|(not|sound|be) (right|real)(?= is it| ?\\?|$| thing)|would you (sign|take)|who'?s right|rip(ped|ping)?[ -]?off",
      "contract|clause|lease|landlord|deposit|offer(ed|ing)?|quote|risk|reckon|(true|right)(?= ?\\?)"],
  },
  pip: {
    ask: ["(plan|organi[sz]e|sort|arrange) (out )?(my|our|the|this|these|who) .{0,30}?(\\w*day|week|month|timetable|trip|party|inbox|into)|(re)?schedule|remind me|(reply|respond) to (all|these)|cancel (my|all|the)|(book|move|decline) (me |us )?(a|an|the|my) (\\w+ )?(table|dentist|doctor|appointment|meeting|\\w*day)",
      "plan|sort|organi[sz]e|book|reply|set up an?"],
    thing: ["(packing|shopping|to.?do|guest|chore|job) list|check ?list|itinerary|timetable|rota|agenda|schedule|meal plan|routine|(the|meeting) minutes", "calendar|list|appointment|chore|forms"],
    clue: ["(put|need|sort) (them|it|these|this)? ?(all )?in(to)? (some kind of |an? |the )?order|where do i (even )?start|things to do|inbox|(" + CLOCK + ") .*(" + CLOCK + ")|" + DAY + " .*" + DAY, "plan|due|deadline"],
  },
  blip: {
    ask: ["translate|define|spell|convert \\d+|how do (you|i) (say|spell)|(what'?s|what is) (\\d+ ?%|the (capital|plural))|(what (does|do)) .{1,40} (mean|stand for)|what do you call|(meaning|capital) of|(another word|substitute|sub) for|how many .{2,30} (in|to) (a|an|the)|who (do|should) i (ring|call|ask|contact|tell)|what (day|time|date) is|what (do|should|can) i (wear|cook|make|eat|watch|have|use)|how long .{0,30}(boil|cook|roast|bake|last|keep)|is an? \\w+ an? \\w+|who (painted|wrote|sang|invented)|can (you|i) (eat|freeze)",
      "cook|bake|(so |i'?m |feeling )+(a bit )?(tired|bored|sad|lonely|low)|something \\w+ to (watch|say|do|eat)|is it (rude|weird|bad luck)"],
    thing: ["recipe|joke|gift|(leaving|good) present|(gift|present|dinner|lunch|party|date) idea|name|playlist|questions", "dinner|lunch"],
    clue: ["bored|can'?t sleep|chicken|rice|butter|oven", "how (long|many|much|do|to)|what'?s|what is|cook(ed|ing)?|gift|present|birthday"],
  },
};

/* Phrases that only look like a signal, and the person's own quoted material. Both are blanked out first. */
const NOT_THIS = words("post ?(office|code|box|natal)|(in|by) the post|blog post|(last|goal|lamp) ?post|writ(e|ten)[- ]?off|build(ing)? (muscle|up|strength|confidence|trust|credit)|new[- ]build|(dress|zip|qr|discount) code|speech therap\\w+|on toast|best (man|friend|mate|wishes)|phone (plan|contract)|(hospital|calendar) app|book club|test (message|email)");
const QUOTED = /(^|[\s(:,])(["“][^"”\n]{2,400}["”]|['‘](?=\S)[^\n]{2,400}?[^\s]['’](?!\w))/g;
/* Said before the real request: "hi, can you please help me ..." */
const OPENER = /((hi|hey|hello|ok|so|and|also|please|pls|just|now|any|(can|could|would|will) (you|u)|help( me| us)?( to| with)?|(i|we)('d| would)?( really| just)? (need|want|like|love)( you)?( to)?|(i'?m )?(looking for|trying to)|need( to| you to)?|want( to)?|(i'?ve )?got to|(give|get|tell) me|how (do|can|should) (i|we)|how to)[ ,!.]+)+/y;
const MAKING = /((make|write|create|draft|do|design|come up with|put together|set up|find|build) )?((me|us) )?/y;
/* The words up to the first joining word: "5 instagram story ideas" out of "5 instagram story ideas for a florist". */
const PHRASE = /((?!(for|about|to(?!.do)|that|which|where|who|with|from|in|on|of|and|or|is|are|was|were|has|have|had|got|so|because|when|if|this|these|by|at|i|we|you|he|she|it|they|what|how|why|do(?! list)|does|did|can|could|should|would|no|not)\b)[\w'&£$-]+ ?){1,7}/y;
const OWNED = /^(my|our|his|her|their|the|your|\w+'s)\b/;
/* "Should I" about these is a small thing: a lean, never a commitment. */
const TRIVIAL = words("(should|do) (i|we) (just )?(have|eat|wear|watch|cook|drink|order|nap|read|play|shower|text|get (a |some )?(haircut|pizza|coffee))");
const FOREIGN = words("que|para|una|los|por|como|mi|con|est|les|des|une|pour|avec|je|der|das|und|ist|ich|ein|eine|für|mit|il|che|sono|não|uma|het|een|voor|ik|jest|się|och|att|bir|için");
const ENGLISH = words("the|a|is|my|me|i|to|for|of|and|it|in|on|with|that|this|you|do|what|how");
const OTHER_SCRIPT = /[\u0370-\u1fff\u2c00-\ud7ff\uf900-\ufdff\ufe70-\ufeff\uff66-\uffdc]/g;

function words(list: string): RegExp {
  return new RegExp("(?:^|[^\\w'])((?:" + list + ")s?)(?!\\w)", "g");
}
const RULES = (Object.keys(PEOPLE) as AgentId[]).map((who) => {
  const { ask, thing, clue } = PEOPLE[who];
  return { who, ask: ask.map((list) => new RegExp("(" + list + ")(?!\\w)", "y")), thing: thing.map(words), clue: clue.map(words) };
});
type Hit = { who: AgentId; kind: string; points: number; mark: Mark };

const blank = (s: string) => "_".repeat(s.length);
const all = (re: RegExp, text: string) => Array.from(text.matchAll(re), (m): Mark => [m.index + m[0].length - m[1].length, m.index + m[0].length]);
function endAt(re: RegExp, text: string, from: number): number {
  re.lastIndex = from;
  return from + (re.exec(text)?.[0].length ?? 0);
}
/* Same length as the original, so positions still line up. */
function lower(text: string): string {
  const low = text.toLowerCase();
  return (low.length === text.length ? low : text).replace(/[‘’`]/g, "'").replace(/\s/g, " ");
}

function collect(low: string): Hit[] {
  const hits: Hit[] = [];
  const add = (who: AgentId, kind: string, points: number, from: number, to: number) => hits.push({ who, kind, points, mark: [from, to] });
  // A request can begin at the start, after punctuation, and after "into" ("turn this into a post").
  const starts = [0, ...all(/([.?!:;,] | - | (?:into|then|and|but) )/g, low).map((m) => m[1])];
  for (const at of starts.length > 20 ? [...starts.slice(0, 14), ...starts.slice(-6)] : starts) {
    const first = endAt(/[\s"'(.,!?-]*/y, low, at), start = endAt(OPENER, low, first), from = endAt(MAKING, low, start);
    // After "how do I ..." a thing is only what the verb acts on: "how do I open my spreadsheet".
    let acting = /\b(i|we|you|u|to) $/.test(low.slice(first, start));
    for (const { who, ask } of RULES) for (const [n, re] of ask.entries()) {
      const end = endAt(re, low, start);
      if (end === start) continue;
      add(who, "ask", ASK[n], start, end);
      acting = true;
      break;
    }
    if (acting && from === start) continue;
    // The last thing named in the opening phrase is what is wanted: a "recipe scaler" is a scaler.
    const phrase = low.slice(from, endAt(PHRASE, low, from));
    const named = RULES.flatMap(({ who, thing }) => thing.flatMap((re, n) => all(re, phrase).map(([a, b]) => ({ who, points: THING[n], a, b }))));
    const last = named.sort((x, y) => y.b - x.b || x.a - y.a)[0];
    if (last) add(last.who, "thing", last.points * (start > 40 || OWNED.test(phrase) ? 0.6 : 1), from + last.a, from + last.b);
  }
  for (const { who, thing, clue } of RULES) for (const n of [0, 1]) {
    for (const [a, b] of all(thing[n], low)) add(who, "thing", MENTIONED[n], a, b);
    for (const [a, b] of all(clue[n], low)) add(who, "clue", CLUE[n], a, b);
  }
  return hits.sort((x, y) => y.points - x.points);
}

function weigh(hits: Hit[]) {
  const people = RULES.map(({ who }) => {
    const used: Hit[] = [];
    let points = 0;
    for (const h of hits) {
      if (h.who !== who || used.some(({ mark }) => mark[0] < h.mark[1] && h.mark[0] < mark[1])) continue; // no word counts twice
      points += used.some((u) => u.kind === h.kind) ? h.points / 4 : h.points;
      used.push(h);
    }
    return { who, points, marks: used.map((h) => h.mark) };
  });
  const [a, b] = people.sort((x, y) => y.points - x.points), lead = a.points - b.points;
  const state = a.points < LEAN ? "unsure" : a.points >= SURE && lead >= SURE_LEAD ? "sure" : lead >= LEAN_LEAD ? "probably" : "either";
  return { state, a, b } as const;
}

export function guess(text: string): Guess {
  const quiet: Guess = { state: "quiet", marks: [] }, unsure: Guess = { state: "unsure", marks: [] };
  if (typeof text !== "string") return quiet;
  // Long text: the first 600 and last 200 characters, cut between words.
  const long = text.length > 800, head = long ? text.slice(0, 600).replace(/\S*$/, "") : text;
  let low = lower(head + (long ? text.slice(-200).replace(/^\S*/, "") : ""));
  const typed = low.trim(), count = typed.split(/ +/).length, letters = typed.match(OTHER_SCRIPT)?.length ?? 0;
  if (letters > typed.length * 0.3) return letters < 6 ? quiet : unsure;
  if (count < 3) return count === 1 && typed.length > 24 ? unsure : quiet;
  low = low.replace(QUOTED, (m, before: string) => before + blank(m.slice(before.length)));
  const foreign = new Set(low.match(FOREIGN)).size;
  if (foreign > 1 && foreign > new Set(low.match(ENGLISH)).size) return unsure;
  low = low.replace(NOT_THIS, blank);

  const hits = collect(low), { state, a, b } = weigh(hits), growing = /\w$/.test(low);
  if (state === "unsure") return growing && count < 4 ? quiet : unsure;
  const marks = whole(state === "either" ? [...a.marks, ...b.marks] : a.marks, text, low, head.length);
  if (state === "either") return { state, who: a.who, other: b.who, marks };
  // The last word may still be growing, "app" into "appointment": alone, it can lean but not commit.
  const safe = /\b\w{1,4}$/.test(low) ? weigh(hits.filter((h) => h.mark[1] < low.length || /\S \S+ \S/.test(low.slice(...h.mark)))) : { state, a };
  const sure = state === "sure" && safe.state === "sure" && safe.a.who === a.who && low.search(TRIVIAL) < 0;
  return { state: sure ? "sure" : "probably", who: a.who, marks };
}

/* Whole words, in the original text's positions, in order, joined where they touch. Of a long match, the first two words. */
function whole(marks: Mark[], text: string, low: string, cut: number): Mark[] {
  const inWord = (i: number) => /[\p{L}\p{N}\p{M}_'’\ud800-\udfff]/u.test(text[i] ?? " ");
  const out: Mark[] = [];
  for (const [from, to] of marks.sort((x, y) => x[0] - y[0])) {
    const shift = from < cut ? 0 : text.length - low.length;
    let a = from + shift, b = shift + (to - from > 26 ? endAt(/\S+ +\S+/y, low, from) : to);
    while (inWord(a) && inWord(a - 1)) a--;
    while (inWord(b) && inWord(b - 1)) b++;
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/* Something they talk about as if it were attached. Wrong is annoying, so when in doubt, nothing. */
const PAPER = "(cover letter|email|letter|message|contract|clause|terms|agreement|lease|article|essay|paragraph|draft|document|pdf|report|cv|resume|photo|screenshot|spreadsheet|invoice|bill|quote|notes|script|code|speech)";
const ATTACHED = words([
  "(?:the |my |this )?" + PAPER + "s? (?:is |are )?(?:below|above|attached)",
  "(?:this|these|the attached) (?:\\w+ )??" + PAPER,
  "(?:proof ?read|edit|check|rewrite|reword|shorten|fix|polish|improve|review|look (?:at|over)|summari[sz]e|cut) my (?:\\w+ )??" + PAPER,
  "my (draft)",
].join("|"));
const GENERAL = words("(?:write|writing|draft|sen[dt]|sending|finish|lost|should|will) (?:me |my )?(?:this|these|draft)|(?:this|these) (?:kind|sort|type|morning|week|year|code of|\\w+ is (?:for|about))|email (?:address|account|app|for me)|draft beer");

export function missing(text: string, hasFile: boolean): string | null {
  // Long, on several lines, in quotes, or with something after a colon: it is probably pasted in.
  if (hasFile || typeof text !== "string" || text.length > 240 || /\n|:\s*\S+\s+\S+\s+\S/.test(text.trim())) return null;
  const low = lower(text);
  if (low.search(QUOTED) >= 0 || low.search(GENERAL) >= 0) return null;
  const found = low.matchAll(ATTACHED).next().value;
  return found?.slice(2).find(Boolean) ?? null;
}
