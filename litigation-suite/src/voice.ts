// Whose words are these? An opinion spends pages reporting what the parties argued and what the court below decided
// before it says anything of its own. A sentence from those pages proves nothing about the law, however good it sounds.
// These are plain rules about who the sentence says is speaking. When they cannot tell, they say nothing.

/** "party": what a litigant argued. "below": another court's ruling, described. "history": the account of the case before the court's own analysis. "syllabus": the summary printed ahead of the opinion, which is not part of it. "separate": a concurrence or dissent. */
export type Voice = "party" | "below" | "history" | "syllabus" | "separate";

export const VOICE_NOTE: Record<Voice, string> = {
  party: "This passage reports what a party argued. It is not the court's holding.",
  below: "This passage describes another court's ruling. It is not this court's holding.",
  history: "This passage comes from the opinion's account of the case below, before the court's own analysis. Do not quote it as the holding.",
  syllabus: "This passage comes from the syllabus printed ahead of the opinion, which is not part of the opinion. Quote the opinion itself.",
  separate: "This passage comes from a concurrence or dissent. It is not the opinion of the court.",
};

const ROLE = "(?:plaintiff|defendant|appellant|appellee|respondent|petitioner|movant|claimant|intervenor|cross-appellant|cross-respondent|objector|insurer|insured|employer|employee)s?(?:[- ](?:appellant|appellee|respondent|petitioner|intervenor)s?)?";
const BODY = "(?:State|County|City|Township|Borough|Town|Village|Board|Department|Division|Commission|Authority|District|Government|Commissioner|Attorney General|Public Defender|Prosecutor|prosecutor|prosecution|defense|union|amic(?:us|i)(?: curiae)?|parties|dissenters?)";
const COURTLY = "(?!(?:We|I|It|This|That|The|These|Those|There|Here|Court|Courts|Judge|Justice|Panel|Division|Circuit|Congress|Legislature|Majority|Section|Rule|Chief)\\b)";
const ADV = "(?:\\s+(?:also|further|additionally|alternatively|next|now|then|again|first|second|finally|therefore|thus|nevertheless|nonetheless|instead|likewise|similarly|correctly|essentially|principally|primarily|simply|does|do|did|\\w+ly))*";
const PLEAD = "(?:argu(?:e|es|ed)|contend(?:s|ed)?|aver(?:s|red)?|assert(?:s|ed)?|maintain(?:s|ed)?|submit(?:s|ted)? that|insist(?:s|ed)?|urg(?:e|es|ed)|posit(?:s|ed)?|counter(?:s|ed)|repl(?:y|ies|ied)|respond(?:s|ed)?|alleg(?:e|es|ed)|claim(?:s|ed)?|suggest(?:s|ed)?|attempt(?:s|ed)? to|seek(?:s)? to|tr(?:y|ies|ied) to|complain(?:s|ed)?)";
const NAME = `${COURTLY}[A-Z][\\w.'’&-]+(?:\\s+[A-Z][\\w.'’&-]+){0,3}`;
const WHO = `(?:(?:[Tt]he|[Bb]oth|[Aa]ll|[Tt]hese|[Tt]his)\\s+)?(?:(?:[A-Z][\\w.'’-]+|individual|municipal|public|State|County)\\s+)?(?:${ROLE}|${ROLE.replace("(?:plaintiff", "(?:Plaintiff").replace("|defendant", "|Defendant").replace("|appellant", "|Appellant").replace("|respondent", "|Respondent").replace("|petitioner", "|Petitioner")}|${BODY})(?:\\s+[A-Z][\\w.'’-]+){0,3}|[Hh]e|[Ss]he|[Tt]hey`;
/** "Plaintiff further contends", "The Township argues", "Smith argues", "She maintains". */
const PLEADS = new RegExp(`(?:^|[,;—“"(]\\s*|\\b(?:[Aa]lthough|[Ww]hile|[Tt]hough|[Aa]s|[Bb]ecause|[Aa]nd|[Bb]ut|[Tt]hat|[Hh]ere|[Ww]here)\\s+)(?:${WHO}|${NAME})(?:,[^,]{2,60},)?${ADV}\\s+${PLEAD}\\b`, "g");
/** "According to plaintiff", "in the County's view", "plaintiff's argument that". */
const VIEW = new RegExp(`\\b[Aa]ccording to (?:${WHO})\\b|\\b[Ii]n (?:${WHO})(?:['’]s?|s['’])? (?:view|estimation|telling)\\b|(?:${WHO})(?:['’]s?)? (?:argument|contention|assertion|claim|position|theory|suggestion|attempt)s? (?:that|to)\\b`, "g");
const LOWER = "(?:trial|motion|sentencing|PCR|remand|lower|district|bankruptcy|reviewing|administrative law|assignment|Law Division|Chancery Division|Family Part|municipal)\\s+(?:court|judge)|(?:Appellate|Law|Chancery) Division|Tax Court|District Court|(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh) Circuit|(?:appellate )?panel|court below|ALJ|judge";
const RULED = "(?:revers(?:ed|es)|affirm(?:ed|s)|vacated|granted|denied|dismissed|excluded|barred|instructed|found|held|conclud(?:ed|es)|determin(?:ed|es)|rul(?:ed|es)|reason(?:ed|s)|not(?:ed|es)|distinguish(?:ed|es)|declin(?:ed|es)|refus(?:ed|es)|reject(?:ed|s)|observ(?:ed|es)|explain(?:ed|s)|stat(?:ed|es)|agreed|disagreed|relied|followed|applied|criticized|questioned|limited|believed|considered|deemed|expressed|recognized|abandoned|disapproved)";
const RULES = new RegExp(`\\b[Tt]he (?:${LOWER})(?:['’]s)?(?:,[^,]{2,60},)?${ADV}\\s+(?:had\\s+|has\\s+)?${RULED}\\b|\\b[Tt]he (?:${LOWER})['’]s (?:conclusion|determination|finding|holding|ruling|view|decision|reasoning) that\\b`, "g");
/** The court speaking for itself. */
const OWN = /\b(?:[Ww]e|[Tt]his [Cc]ourt|[Tt]he Court|[Oo]ur (?:view|judgment|conclusion|holding))\b/;
const AGREES = /\b(?:[Ww]e|[Tt]his [Cc]ourt|[Tt]he [Cc]ourt)(?: (?:fully|also|generally|largely|substantially|wholly))? (?:agrees?|concurs?|finds? merit|(?:are|is) persuaded)\b|\b(?:argument|contention|position|claim|point)s? (?:is|are|has|have) (?:correct|persuasive|well[- ]taken|merit|sound|compelling)\b|\b(?:is|are) (?:right|correct)\b/;
const REFUSES = /\b(?:not|cannot|never|un)\s?(?:agree|persua|correct|right|merit)|\bdisagree/;
const roles = (s: string) => ["plaintiff", "defendant", "appellant", "respondent", "petitioner", "state"].filter((r) => new RegExp(`\\b${r}`, "i").test(s));

/** Does the court take the argument up as its own in the next sentence or two? "Defendant argues X is distinguishable. We agree." */
function adopted(all: string[], i: number): boolean {
  for (const n of all.slice(i + 1, i + 3)) {
    if (REFUSES.test(n)) return false;
    if (!AGREES.test(n)) continue;
    // "We agree with defendant" does not adopt what plaintiff argued.
    const mine = roles(all[i]), theirs = roles((n.match(/\bagrees? with\b.{0,60}/) ?? [""])[0]);
    return !theirs.length || !mine.length || theirs.some((r) => mine.includes(r));
  }
  return false;
}

/** Who is speaking at character `at` of sentence `i`? Nothing back means the court, or that these rules cannot tell. */
export function voiceAt(all: string[], i: number, at = all[i].length): Voice | undefined {
  const s = all[i], before = s.slice(0, at), after = s.slice(at);
  const last = (re: RegExp) => { let m: RegExpMatchArray | undefined; for (const x of before.matchAll(re)) m = x; return m; };
  // A speaker holds the floor for a stretch, or until the court takes it back in a later clause: "Although plaintiff argues X, we find Y distinguishable."
  const holds = (m: RegExpMatchArray | undefined) => !!m && (at === s.length || at - m.index! - m[0].length < 250) && !/[,;:—]\s*(?:but |and |however, |nevertheless, |yet )?(?:we|this [Cc]ourt|the [Cc]ourt|our)\b/.test(before.slice(m.index! + m[0].length));
  const said = last(PLEADS) ?? last(VIEW);
  const trailing = new RegExp(`,["”]?\\s+(?:${WHO})${ADV}\\s+${PLEAD}\\b[^,]{0,40}$`).test(after) || new RegExp(`,["”]?\\s+according to (?:${WHO})\\b[^,]{0,30}$`).test(after);
  if (holds(said) || (trailing && !OWN.test(before))) {
    const lead = said ? s.slice(0, said.index!) : "";
    if (AGREES.test(lead) && !REFUSES.test(lead)) return undefined;
    if (!REFUSES.test(after) && /\b(?:is|are|has|have) (?:correct|persuasive|well[- ]taken|merit)\b/.test(after)) return undefined;
    return adopted(all, i) ? undefined : "party";
  }
  // Here the treatment word is often the ruling verb itself: "the trial judge distinguished X".
  const ruled = [...s.slice(0, at + 25).matchAll(RULES)].filter((m) => m.index! < at).pop();
  if (holds(ruled) && !OWN.test(s.slice(0, ruled!.index!))) return "below";
  return undefined;
}

const TURN = /\bWe (?:thereafter |then |subsequently )?granted\b.{0,140}\b(?:certification|certiorari|leave to appeal|petition|motion for leave)|\b(?:[Tt]his|[Tt]hese|[Tt]he|[Aa]) (?:timely |instant |present )?(?:cross-)?appeals? (?:followed|ensued|follows)\b|\btimely appealed\b/;
/** Where the account of the case below ends and the court's own analysis can begin; -1 when the opinion does not mark it. */
export function turn(all: string[]): number {
  const i = all.findIndex((s) => TURN.test(s));
  return i >= 0 && i < all.length * 0.7 ? i : -1;
}

// "JUSTICE GINSBURG, with whom JUSTICE BREYER joins, dissenting." opens a separate opinion; "(Brennan, J., dissenting)" only cites one.
const SEPARATE = /(?<!\([^()]{0,60})\b(?:(?:CHIEF |Chief )?(?:JUSTICE|Justice) [A-Z][\w'’-]+(?: [A-Z][\w'’-]+)?|[A-Z][A-Za-z'’-]+(?: \(temporarily assigned\))?, (?:C\.\s?)?(?:P\.\s?)?J\.(?:A\.D\.|T\.C\.)?),? ?(?:(?:with whom|joined by|joining)[^()]{3,160}, )?(?:respectfully )?(?:concurring|dissenting)\b(?: [A-Z\d]|[^()"“]{0,80}?(?:[.:]|$))/;
const LEAD = /\bdelivered (?:the|an) opinion (?:of|for) the [Cc]ourt\b|\b(?:[Oo]pinion of the [Cc]ourt was|judgment of the [Cc]ourt and) delivered\b|\bPER CURIAM\b/;
const FIRST_PERSON = /\bI (?:would|will|do|am|cannot|can|dissent|concur|write|agree|disagree|respectfully|join|simply|thus|therefore|think|believe|see|find|conclude)\b|\b(?:indulging in )?my (?:own|view|colleagues|dissent|concurrence|opinion|judgment)\b/;

/** For each sentence, whether it sits inside a concurrence or dissent. */
export function separateOpinions(all: string[]): boolean[] {
  let on = false;
  return all.map((s) => { if (LEAD.test(s)) on = false; else if (SEPARATE.test(s)) on = true; return on; });
}

/** The last sentence of the syllabus, known by its page references into the opinion: "(pp. 17-18)" in New Jersey, "Pp. 5-9." in Washington. -1 when there is none. */
export function syllabusEnds(all: string[]): number {
  const refs = all.flatMap((s, i) => (i < all.length * 0.5 && /\(pp?\. ?\d+(?:\s?[-–]\s?\d+)?\)|(?:^|[.?!”"] )Pp?\. \d+(?:[-–]\d+)?\./.test(s) ? [i] : []));
  return refs.length > 1 ? refs[refs.length - 1] : -1;
}

/** Who is speaking in a passage of `n` sentences starting at `i`, given where the case history ends. */
export function voiceOf(all: string[], i: number, n = 1, historyEnds = turn(all), syllabus = syllabusEnds(all), separate = separateOpinions(all)): Voice | undefined {
  if (i <= syllabus) return "syllabus";
  if (all.slice(i, i + n).some((s, k) => separate[i + k] || (FIRST_PERSON.test(s) && !/["“][^"”]*\bI\b/.test(s)))) return "separate";
  for (let k = i; k < i + n && k < all.length; k++) { const v = OWN.test(all[k]) ? undefined : voiceAt(all, k); if (v) return v; }
  return i <= historyEnds && !all.slice(i, i + n).some((s) => OWN.test(s.replace(TURN, ""))) ? "history" : undefined;
}
