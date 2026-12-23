// The claim and defense map for a new matter. It reads the complaint the way a defense lawyer does on day one:
// what is each count, what must the plaintiff prove on it, where does the complaint say so, what does it never say,
// which defenses are open, and what to ask for in discovery. Everything shown points at a numbered paragraph of the
// complaint or a named authority; an element with no paragraph behind it is a pleading gap, flagged for a
// R. 4:6-2(e) or Rule 12(b)(6) look.
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { NUMBERS, ORDINALS } from "./counts.ts";
import { CLAIMS, type Claim, type Element } from "./elements.ts";
import { ladTimeline, tcaTimeline } from "./strategy.ts";
import type { Finding } from "./types.ts";

export interface Para { text: string; num?: string }
export interface Count { label: string; title: string; start: number; paras: (Para & { index: number })[] }
export interface Allegation { para: string; text: string; common: boolean }
export interface MappedElement { element: Element; alleged: Allegation[]; conclusory: boolean; ask: string[]; lead?: { cite: string; passage: string; url?: string; flag?: string } }
export interface MappedDefense { element: Element; facts: Allegation[]; ask: string[] }
export interface MappedCount { count: Count; claim?: Claim; also: Claim[]; why: string; elements: MappedElement[]; defenses: MappedDefense[] }
export interface ClaimMap { counts: MappedCount[]; common: number; dates: { date: string; para: string; text: string; event?: boolean }[]; timeline: Finding[]; publicEntity: boolean }

const HEADING = new RegExp(`^\\s*(?:AS AND FOR (?:A|THE) )?(?:(?:${ORDINALS}) (?:COUNT|CAUSE OF ACTION|CLAIM(?: FOR RELIEF)?)|(?:COUNT|CLAIM) (?:${NUMBERS})|COUNT(?=\\s*$))\\b[\\s:.–—-]*(.*)$`, "i");
const CLOSING = /^\s*(?:JURY DEMAND|DEMAND FOR (?:A )?(?:TRIAL BY )?JURY|DESIGNATION OF TRIAL COUNSEL|CERTIFICATION\b|DEMAND FOR (?:PRESERVATION|PRODUCTION|ANSWERS|INSURANCE|STATEMENT)|NOTICE (?:OF|PURSUANT|TO PRESERVE)|(?:LITIGATION HOLD|PRESERVATION) (?:NOTICE|DEMAND)|RULE 4:5-1)/i;
const END = /^\s*(?:WHEREFORE|PRAYER FOR RELIEF|JURY DEMAND|DEMAND FOR (?:TRIAL BY )?JURY|DESIGNATION OF TRIAL COUNSEL|CERTIFICATION)\b/i;

/** Split a complaint into its counts. Paragraphs before the first count are the facts every count incorporates. */
export function splitCounts(paras: Para[]): { common: (Para & { index: number })[]; counts: Count[] } {
  const common: (Para & { index: number })[] = [], counts: Count[] = [];
  let cur: Count | undefined, titling = false, closed = false;
  paras.forEach((p, index) => {
    const text = p.text.trim();
    if (!text) return;
    const h = !p.num && text.length < 240 ? text.match(HEADING) : null;
    if (h) { cur = { label: text.slice(0, text.length - h[1].length).replace(/[\s:.–—-]+$/, ""), title: h[1].trim(), start: index, paras: [] }; counts.push(cur); titling = true; return; }
    // A count's title often runs onto the next line or two, in capitals or parentheses, before its first paragraph.
    if (cur && titling && !p.num && text.length < 240 && (text === text.toUpperCase() || /^\(.*\)$/.test(text) || (!cur.title && !/[.;]$/.test(text)))) { cur.title = `${cur.title} ${text}`.trim(); return; }
    titling = false;
    // After the last count come the jury demand, the certifications and the preservation notice: not allegations of any count.
    if (closed) return;
    if (cur && !p.num && CLOSING.test(text)) { closed = true; return; }
    if (cur && END.test(text) && !p.num) { cur.paras.push({ ...p, index }); return; }
    (cur ? cur.paras : common).push({ ...p, index });
  });
  // A scan can lose the numeral of the first heading. When the next count is the second, the bare one was the first.
  if (counts[0]?.label.toUpperCase() === "COUNT" && /^COUNT (?:II|2|TWO)$/i.test(counts[1]?.label ?? "")) counts[0].label = "COUNT I";
  return { common, counts };
}

// What tells one claim from another, weighted. A heading names the claim outright; the body often only cites the statute.
const CLAIM_CUES: Record<string, [RegExp, number][]> = {
  "tca-dangerous-condition": [[/dangerous condition/i, 4], [/59:4-[1-9]/, 5], [/public property|roadway|sidewalk|pothole|premises/i, 1], [/palpably unreasonable/i, 3]],
  "lad-hostile-environment": [[/hostile (?:work )?environment/i, 6], [/harass/i, 3], [/severe (?:or|and) pervasive/i, 4], [/10:5-/, 1], [/law against discrimination|\bLAD\b/i, 1]],
  "lad-retaliation": [[/retaliat/i, 5], [/10:5-12\(?d/i, 5], [/protected activity/i, 3], [/10:5-/, 1], [/law against discrimination|\bLAD\b/i, 1]],
  "lad-discrimination": [[/(?<!against )discriminat/i, 3], [/10:5-12(?!\(?d)/i, 3], [/law against discrimination|\bLAD\b/i, 2], [/disparate treatment|wrongful (?:discharge|termination)|failure to (?:hire|promote|accommodate)/i, 2], [/terminat|discharg|demot/i, 1]],
  njcra: [[/10:6-[12]/, 6], [/New Jersey Civil Rights Act|\bNJCRA\b/i, 6], [/under color of (?:state )?law/i, 1], [/New Jersey Constitution/i, 2]],
  cepa: [[/34:19-/, 6], [/Conscientious Employee Protection|\bCEPA\b/i, 6], [/whistle-?blow/i, 4], [/retaliat/i, 1]],
  negligence: [[/\bnegligen/i, 4], [/duty of care|breach(?:ed)? (?:of )?(?:that|its|their|the) duty/i, 3], [/reasonable care|carelessly|recklessly/i, 1]],
  "breach-of-contract": [[/breach of (?:the )?(?:contract|agreement)/i, 6], [/\bcontract\b|\bagreement\b/i, 1], [/breach(?:ed)?\b/i, 1]],
  cfa: [[/56:8-/, 6], [/Consumer Fraud/i, 6], [/unconscionable commercial practice|ascertainable loss/i, 4]],
  "good-faith": [[/good faith and fair dealing/i, 7], [/implied covenant/i, 5], [/bad faith/i, 1]],
  pierce: [[/\bPierce\b/, 6], [/(?:violation of|contrary to) (?:a clear mandate of )?public policy/i, 6], [/public policy/i, 2], [/wrongful (?:discharge|termination)/i, 2]],
  defamation: [[/defam|\blibel|\bslander/i, 6], [/false(?:ly)? (?:stat|accus)|reputation/i, 2], [/publish|publicat/i, 1]],
  "title-vii": [[/Title VII|Civil Rights Act of 1964|2000e-2/i, 9], [/(?<!against )discriminat/i, 1]],
  "title-vii-retaliation": [[/Title VII|Civil Rights Act of 1964|2000e-3/i, 5], [/retaliat/i, 5]],
  ada: [[/Americans with Disabilities|\bADA\b|12112/i, 9], [/disabilit|accommodat/i, 1]],
  adea: [[/Age Discrimination in Employment|\bADEA\b/i, 9], [/\bage\b/i, 1]],
  "fmla-interference": [[/family and medical leave|\bFMLA\b/i, 5], [/interfer|den(?:ied|ial)|restrain/i, 4]],
  "fmla-retaliation": [[/family and medical leave|\bFMLA\b/i, 5], [/retaliat/i, 5]],
  "section-1981": [[/§\s*1981|section 1981/i, 9], [/make and enforce contracts/i, 3]],
  nuisance: [[/private nuisance|(?<!public )\bnuisance\b/i, 8], [/use and enjoyment/i, 3]],
  trespass: [[/\btrespass\b(?! to chattels)/i, 8], [/entered|entry (?:on|onto|upon)/i, 2]],
  "abnormally-dangerous": [[/abnormally dangerous|ultrahazardous|absolute liability/i, 9]],
  monell: [[/\bMonell\b/, 8], [/municipal liability/i, 6], [/policy,? (?:practice,? )?(?:or|and) custom|custom,? (?:or|and) (?:policy|practice)/i, 4], [/fail(?:ed|ure) to (?:train|supervise|discipline)/i, 4], [/deliberate indifference/i, 2], [/§\s*1983|section 1983/i, 1]],
  fraud: [[/(?<!consumer )\bfraud(?!ulent (?:transfer|conveyance))(?! act)/i, 5], [/misrepresent/i, 4], [/fraudulent inducement|deceit/i, 5], [/justifiabl[ey]|reasonabl[ey] reli/i, 2]],
  "tortious-interference": [[/tortious(?:ly)? interfer/i, 8], [/interfer\w+ with (?:\w+ ){0,4}(?:contract|prospective|economic|business)/i, 6], [/prospective economic advantage/i, 5]],
  "unjust-enrichment": [[/unjust(?:ly)? enrich/i, 8], [/quantum meruit/i, 8], [/conferred a benefit|retention of (?:the|that|such) benefit/i, 3]],
  "fiduciary-duty": [[/fiduciary/i, 7], [/duty of loyalty/i, 4], [/trust and confidence/i, 2]],
  "prerogative-writs": [[/prerogative writs?/i, 9], [/4:69/, 6], [/arbitrary,? capricious/i, 4], [/(?:planning|zoning) board|board of adjustment|\bvariance\b|\bresolution\b|\bordinance\b/i, 1]],
  "section-1983": [[/§\s*1983|section 1983/i, 6], [/under color of (?:state )?law/i, 2], [/Fourth Amendment|Fourteenth Amendment|First Amendment|Eighth Amendment/i, 2], [/United States Constitution/i, 1]],
};

// Theories a heading names that the suite has no element map for. Saying so beats forcing the count into the nearest map.
const OTHER = /public nuisance|company polic|domestic violence|SAFE Act|emotional distress|conversion|malicious prosecution|false (?:arrest|imprisonment)|assault|battery|wage|overtime|equal pay|promissory estoppel|negligent (?:hiring|supervision|retention)|punitive damages|loss of consortium|per quod|trespass to chattels|strict(?:ly)? liab|products? liability|failure to warn|defective design|wrongful death|survival(?: act| action)?|medical monitoring|spill act|civil conspiracy|aiding and abetting/i;

const FEDERAL = /Title VII|Civil Rights Act of 1964|Americans with Disabilities|\bADA\b|\bADEA\b|Age Discrimination in Employment|family and medical leave|\bFMLA\b|§\s*1981|Equal Pay Act|Fair Labor Standards|\bFLSA\b|Rehabilitation Act/i;
const STATE = /law against discrimination|\bN?J?LAD\b|10:5-|Conscientious Employee|\bCEPA\b|34:19-|New Jersey/i;

// Where a complaint alleges an element, and what to ask for to prove or defeat it. The words are the ones pleaders use.
const ELEMENT: Record<string, { cue: RegExp; ask: string[] }> = {
  "dc-condition": { cue: /dangerous(?:ly)? (?:condition|defect)|defect(?:ive)?|hazard|pothole|depression|uneven|crack|broken|disrepair|unsafe/i, ask: ["Photographs and measurements of the condition on the date of loss", "How plaintiff was using the property, and whether with due care"] },
  "dc-cause": { cue: /proximate(?:ly)? (?:cause|result)|as a (?:direct|proximate)[^.]{0,30}result|caused (?:plaintiff|the|her|his)|was caused by/i, ask: ["Incident and EMS reports; first statements of how the fall or crash happened", "Prior injuries and medical history for the same body part"] },
  "dc-foreseeable": { cue: /foreseeab|risk of (?:the kind of )?(?:injury|harm)|substantial risk/i, ask: ["Prior accidents at the same location, five years back"] },
  "dc-notice": { cue: /\bnotice\b|knew or should have known|actual or constructive|prior complaints?|\breported\b|complain(?:ed|ts?) (?:to|about)|created (?:the|said|that) (?:dangerous )?(?:condition|hazard|defect)|aware of/i, ask: ["Complaints, work orders and inspection logs for the location, five years back", "Who inspects, how often, and the last inspection before the loss", "Whether the entity's own work created the condition"] },
  "dc-palpable": { cue: /palpabl[ey] unreasonable|fail(?:ed|ure) to (?:repair|warn|inspect|maintain|correct|remedy|barricade)/i, ask: ["Repair priorities, budget and staffing when the condition was known", "What was done after any earlier report, and why"] },
  "tca-notice-of-claim": { cue: /notice of (?:tort )?claim|59:8-[89]|within ninety|90 days/i, ask: ["The notice of claim, its date and proof of service on the right entity", "Any motion for leave to file late"] },
  "tca-threshold": { cue: /permanent|disfigur|loss of (?:a )?bodily function|59:9-2|medical (?:expenses|bills)/i, ask: ["Objective medical proof of a permanent, substantial loss", "Medical bills, to test the $3,600 threshold"] },
  "tca-discretion": { cue: /discretion|policy|allocat|budget|priorit/i, ask: ["Who decided what to repair and when, and the criteria used"] },
  "lad-class": { cue: /\b(?:race|African[- ]American|Black|Hispanic|Latin[oa]|national origin|gender|sex\b|female|woman|pregnan|age\b|years old|disab|handicap|religio|sexual orientation|gender identity|protected class|ancestry|marital)\w*/i, ask: ["Personnel file; who knew of the protected characteristic and when"] },
  "lad-qualified": { cue: /qualified|perform(?:ed|ing|ance)|satisfactor|positive (?:reviews?|evaluations?)|years of (?:service|experience)|exemplary/i, ask: ["Performance reviews, discipline and commendations for the three years before the action"] },
  "lad-adverse": { cue: /terminat|discharg|fired|demot|suspend|denied (?:a )?promotion|fail(?:ed|ure) to (?:promote|hire)|constructive(?:ly)? discharg|reduc(?:ed|tion) (?:in|of) (?:pay|hours|salary)/i, ask: ["The decision documents: who decided, when, and the reasons recorded at the time"] },
  "lad-inference": { cue: /replac|similarly situated|comparator|treated (?:more|less|differently)|younger|outside (?:the|her|his) protected|pretext|because of (?:her|his|their|plaintiff)/i, ask: ["Who replaced plaintiff or took the duties; comparators and how each was treated", "Decision-makers' other comments and decisions"] },
  "lad-reason": { cue: /pretext|reason (?:given|offered|stated)|purported|false(?:ly)?/i, ask: ["Every reason the employer gave, in order, and who gave it", "Whether the same rule was enforced against others"] },
  "lad-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["Date of each discrete act; the last act of any continuing violation"] },
  "hwe-butfor": { cue: /because of (?:her|his|their|plaintiff)|based (?:up)?on (?:her|his|their|plaintiff)|sexual(?:ly)?|racial(?:ly)?|slur|epithet|on account of/i, ask: ["Each incident: who, what was said or done, who witnessed it"] },
  "hwe-severe": { cue: /severe|pervasive|repeated(?:ly)?|continuous|daily|constant|on (?:multiple|numerous|several) occasions|touch|grab|threat/i, ask: ["A dated list of incidents; frequency and whether any was physical or threatening"] },
  "hwe-reasonable": { cue: /reasonable (?:person|woman|man|employee)|offensive|humiliat|degrad|unwelcome/i, ask: ["How co-workers in the same class perceived the conduct"] },
  "hwe-altered": { cue: /hostile|abusive|intimidating|altered|conditions of (?:her|his|their|plaintiff'?s?)? ?employment|unable to (?:work|perform)|interfer/i, ask: ["Complaints to supervisors or HR, the anti-harassment policy, and what was done (the Aguas defense)"] },
  "ret-protected": { cue: /complain(?:ed|t)|report(?:ed)?|object(?:ed)?|oppos(?:ed|ition)|filed (?:a|an) (?:charge|complaint|grievance)|protected activity|requested (?:an )?accommodation/i, ask: ["Each complaint: date, to whom, in what form, and who learned of it"] },
  "ret-adverse": { cue: /terminat|discharg|fired|demot|suspend|disciplin|written up|reassign|transfer|reduc(?:ed|tion)/i, ask: ["The decision documents and timing against the complaint"] },
  "ret-causal": { cue: /in retaliation|because (?:she|he|they|plaintiff) (?:complain|report|object|oppos)|shortly after|days after|weeks after|as a result of (?:her|his|their|plaintiff'?s?) complain|causal/i, ask: ["Timeline from complaint to action; decision-maker's knowledge; treatment before and after"] },
  "cra-right": { cue: /right|Constitution|Article I|Amendment|due process|equal protection|free(?:dom of)? speech|unreasonable (?:search|seizure)/i, ask: ["The specific right and its source; the authority recognizing it at the time"] },
  "cra-deprived": { cue: /depriv|violat|interfer|threat|intimidat|coerc|arrest|seiz|search|force/i, ask: ["Reports, recordings and body-camera video of the encounter"] },
  "cra-color": { cue: /color of (?:state )?law|in (?:his|her|their) (?:official )?capacity|police officer|public employee|acting (?:as|within)/i, ask: ["Each defendant's employer, position and duty status at the time"] },
  "cepa-belief": { cue: /reasonabl[ey] believ|violat(?:ed|ion|es|ing) (?:of )?(?:a |the )?(?:law|statute|regulation|rule|public policy)|illegal|unlawful|fraud/i, ask: ["The law, rule or policy plaintiff says was violated, and the facts plaintiff knew"] },
  "cepa-activity": { cue: /disclos|report(?:ed)?|object(?:ed)?|refus(?:ed|al) to participate|complain(?:ed|t)|whistle/i, ask: ["Each disclosure or objection: date, recipient, form; whether to a supervisor or a public body"] },
  "cepa-adverse": { cue: /terminat|discharg|fired|demot|suspend|retaliatory action|disciplin/i, ask: ["The decision documents and who decided"] },
  "cepa-causal": { cue: /in retaliation|because (?:she|he|they|plaintiff)|as a result of|shortly after|causal/i, ask: ["Timeline and decision-maker's knowledge of the whistle-blowing"] },
  "cepa-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["Date of the retaliatory act against the filing date (one year)"] },
  "cepa-waiver": { cue: /common law|Pierce|wrongful discharge|public policy/i, ask: ["Which other counts rest on the same retaliation"] },
  "neg-duty": { cue: /\bduty\b|owed|responsib|owned|operated|controlled|maintained/i, ask: ["Who owned, controlled and maintained the place or instrumentality"] },
  "neg-breach": { cue: /breach|negligen|careless|reckless|fail(?:ed|ure) to/i, ask: ["Policies, training and what was actually done"] },
  "neg-cause": { cue: /proximate|as a (?:direct )?(?:and proximate )?result|caus(?:ed|ing)/i, ask: ["Incident reports; medical causation; prior condition"] },
  "neg-damages": { cue: /injur|damages|pain and suffering|medical (?:expenses|treatment)|lost wages|loss of/i, ask: ["Medical records and bills, wage records, prior claims"] },
  "neg-comparative": { cue: /fail(?:ed)? to (?:observe|look|watch)|plaintiff'?s? own/i, ask: ["Plaintiff's own account, footwear, lighting, distraction, familiarity with the place"] },
  "neg-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["Date of accrual against the filing date"] },
  "con-contract": { cue: /entered into|contract|agreement|agreed|executed|purchase order|terms/i, ask: ["The signed contract, amendments and the parties' course of dealing"] },
  "con-performed": { cue: /plaintiff (?:has )?(?:fully |duly )?perform|performed (?:all|its|his|her)|complied|paid|delivered|conditions precedent/i, ask: ["Plaintiff's own performance: invoices, deliveries, payments, notices"] },
  "con-breach": { cue: /breach|fail(?:ed|ure) to (?:pay|perform|deliver|comply)|refus(?:ed|al)|default/i, ask: ["What the defendant did against each term claimed to be broken"] },
  "con-loss": { cue: /damages|loss|owed|unpaid|in the amount of|\$\s?[\d,]+/i, ask: ["How damages are computed; mitigation"] },
  "con-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["Date of breach against the filing date (six years; four for a sale of goods)"] },
  "cfa-unlawful": { cue: /misrepresent|decepti|fraud|unconscionable|false|conceal|omi(?:t|ssion)|bait/i, ask: ["Every statement relied on: who, when, where, in what document"] },
  "cfa-loss": { cue: /ascertainable loss|paid|out[- ]of[- ]pocket|\$\s?[\d,]+|loss of money/i, ask: ["Receipts and repair or replacement estimates"] },
  "cfa-causal": { cue: /as a result|caus|relied|because of/i, ask: ["What plaintiff would have done had the truth been known"] },
  "gf-contract": { cue: /entered into|contract|agreement|agreed|executed|terms|polic(?:y|ies)|handbook|promis/i, ask: ["The contract, and the term or expectation plaintiff says was defeated"] },
  "gf-conduct": { cue: /depriv|den(?:y|ied|ying)|benefit of (?:the|its|her|his) bargain|fruits|frustrat|interfer|terminat|refus(?:ed|al)|withh[eo]ld/i, ask: ["What defendant did, and which contract right or discretion it used to do it"] },
  "gf-motive": { cue: /bad faith|bad motive|malic|intentional(?:ly)?|ill will|dishonest|arbitrar|pretext|improper purpose/i, ask: ["Why defendant acted: internal communications at the time of the decision"] },
  "pierce-discharge": { cue: /terminat|discharg|\bfired\b|constructive(?:ly)? discharg/i, ask: ["The decision documents: who decided, when, and the reasons recorded at the time"] },
  "pierce-policy": { cue: /public policy|N\.J\.S\.A|N\.J\.A\.C|statute|regulation|\bcode of (?:ethics|conduct)|Constitution|\bAct\b/i, ask: ["The exact statute, regulation, decision or ethics code plaintiff says states the policy", "Whether a statute already gives a remedy for the same wrong (CEPA, the LAD)"] },
  "pierce-contrary": { cue: /because (?:she|he|they|plaintiff)|in retaliation|for (?:refusing|objecting|reporting|complaining)|as a result of (?:her|his|their|plaintiff)/i, ask: ["What plaintiff refused, reported or did, and what the decision-maker knew of it"] },
  "def-statement": { cue: /false(?:ly)?|defamatory|untrue|accus|stat(?:ed|ement)|\btold\b|\bsaid\b|called (?:her|him|plaintiff)|rumor/i, ask: ["The exact words, who said or wrote them, when, and in what medium"] },
  "def-publication": { cue: /publish|publicat|communicat|\btold\b|third (?:part|person)|e-?mail|posted|circulat|announc|in front of|to (?:co-?workers|others|the public)/i, ask: ["Everyone who heard or read the statement", "Any privilege: common interest, litigation, fair report, official duty"] },
  "def-fault": { cue: /knew|knowing(?:ly)?|reckless|negligen|malic|without (?:any )?(?:basis|investigation)|should have known/i, ask: ["What the speaker knew and checked before speaking", "Whether plaintiff is a public official or public figure"] },
  "def-damages": { cue: /reputation|damages|harm(?:ed)?|humiliat|loss of|injur/i, ask: ["Who thought less of plaintiff, and any economic loss that followed"] },
  "def-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["Date of each publication against the filing date (one year)"] },
  "s1983-right": { cue: /Amendment|Constitution|due process|equal protection|excessive force|unreasonable (?:search|seizure)|false arrest|malicious prosecution|depriv/i, ask: ["The constitutional right at issue and the law on it at the time"] },
  "s1983-color": { cue: /color of (?:state )?law|police officer|acting (?:as|within|in (?:his|her|their))|official capacity|individual capacity/i, ask: ["Each defendant's employer, role and duty status"] },
  "s1983-qi": { cue: /clearly established|individual capacity|officer/i, ask: ["Exactly what each officer knew and did, minute by minute"] },
  "t7-class": { cue: /race|color|religio|sex|gender|national origin|pregnan|protected class/i, ask: ["The protected characteristic and how the decision-maker knew of it"] },
  "t7-qualified": { cue: /qualif|perform|satisfactor|experience|evaluation|review/i, ask: ["Performance reviews, discipline and the job description"] },
  "t7-adverse": { cue: /terminat|fired|discharg|demot|suspend|denied|failed to (?:promote|hire)|reduc|transfer/i, ask: ["The decision: who made it, when, and every stated reason"] },
  "t7-inference": { cue: /similarly situated|replaced|treated (?:less|more|differently)|comment|remark|because of/i, ask: ["Comparators outside the class and how each was treated", "Remarks by the decision-maker, with dates and witnesses"] },
  "fed-reason": { cue: /reason|performance|restructur|pretext|polic/i, ask: ["Each stated reason and the documents made at the time"] },
  "fed-charge": { cue: /EEOC|charge|right.to.sue|exhaust|\b(?:19|20)\d{2}\b/i, ask: ["The charge, its filing date, and the date the right-to-sue letter was received"] },
  "t7r-protected": { cue: /complain|report|oppos|charge|EEOC|testif|participat/i, ask: ["Each complaint: to whom, when, in what words, and whether it named discrimination"] },
  "t7r-adverse": { cue: /terminat|fired|discharg|demot|suspend|disciplin|denied|reduc|transfer/i, ask: ["Each act said to be retaliation, with its date and decision-maker"] },
  "t7r-causal": { cue: /because|after|shortly|within (?:days|weeks)|caus|retaliat/i, ask: ["The time between complaint and action, and what the decision-maker knew"] },
  "ada-disabled": { cue: /disab|impair|condition|diagnos|regarded as|record of/i, ask: ["Medical records showing the impairment and the life activity it limits"] },
  "ada-qualified": { cue: /qualif|essential functions|accommodat|perform/i, ask: ["The essential functions, and each accommodation requested and the answer given"] },
  "ada-adverse": { cue: /terminat|fired|discharg|demot|denied|fail(?:ed|ure) to accommodate|because of/i, ask: ["The decision, the decision-maker and the interactive process, step by step"] },
  "adea-age": { cue: /\bage\b|years old|born|over (?:the age of )?(?:40|forty)/i, ask: ["Plaintiff's date of birth"] },
  "adea-adverse": { cue: /terminat|fired|discharg|demot|denied|laid off|reduc/i, ask: ["The decision, the decision-maker and every stated reason"] },
  "adea-qualified": { cue: /qualif|perform|satisfactor|experience/i, ask: ["Performance reviews and the job description"] },
  "adea-replaced": { cue: /replac|younger|substantially younger|hired/i, ask: ["Who took over the work, and that person's age"] },
  "fmla-eligible": { cue: /eligible|12 months|1,?250 hours|employed/i, ask: ["Hire date and hours worked in the prior twelve months"] },
  "fmla-employer": { cue: /employer|50 (?:or more )?employees|covered/i, ask: ["Head count within 75 miles"] },
  "fmla-entitled": { cue: /serious health condition|entitled|birth|care for|medical leave/i, ask: ["The certification and the condition it describes"] },
  "fmla-notice": { cue: /notice|notif|request(?:ed)? (?:FMLA |medical )?leave|informed/i, ask: ["When and how leave was requested, and to whom"] },
  "fmla-denied": { cue: /den(?:ied|ial)|interfer|refus|terminat|fail(?:ed|ure) to (?:reinstate|restore)/i, ask: ["What benefit was withheld: leave, reinstatement or continued health coverage"] },
  "fmlar-invoked": { cue: /request(?:ed)? (?:FMLA |medical )?leave|took (?:FMLA |medical )?leave|invok/i, ask: ["The leave request and its date"] },
  "fmlar-adverse": { cue: /terminat|fired|discharg|demot|disciplin|denied/i, ask: ["The adverse decision and its date"] },
  "fmlar-causal": { cue: /because|after|shortly|caus|retaliat/i, ask: ["Timing between the leave and the decision, and the decision-maker's knowledge"] },
  "s1981-minority": { cue: /race|African.American|Black|Hispanic|Latino|Asian|minority|ancestry/i, ask: ["Plaintiff's race or ancestry as pleaded"] },
  "s1981-intent": { cue: /intent|because of|on the basis of|racial|motivat/i, ask: ["Facts showing purpose, not just effect: remarks, comparators, departures from procedure"] },
  "s1981-activity": { cue: /contract|employment|make and enforce|terminat|refus(?:ed|al) to (?:serve|deal|hire)/i, ask: ["The contract or relationship that was impaired, and how"] },
  "tr-entry": { cue: /enter|entry|encroach|migrat|flood|deposit|dump|crossed|remain|placed|built/i, ask: ["What entered plaintiff's land (a person, a structure, water, oil), when, and whether it is still there", "Plaintiff's possession of the land on that date: deed, lease or occupancy"] },
  "tr-fault": { cue: /intentional|knowing|negligen|reckless|permission|consent|licens|abnormally dangerous/i, ask: ["Whether the entry was intended; any permission, easement or license", "If the entry was not intended: the negligent or reckless act behind it and the harm it caused"] },
  "nu-interference": { cue: /interfer|use and enjoyment|odor|noise|flood|contaminat|migrat|discharg|runoff|seep/i, ask: ["What reached plaintiff's land, when, how often, and what it stopped plaintiff from doing"] },
  "nu-fault": { cue: /intentional|negligen|reckless|knew|unreasonabl|abnormally dangerous/i, ask: ["What defendant knew about the invasion and when; what it would have cost to stop it"] },
  "ad-activity": { cue: /abnormally dangerous|ultrahazardous|hazardous|toxic|chemical|explos|radio|PFAS|contaminat/i, ask: ["The activity, the substances, the place, and how common the activity is there"] },
  "ad-harm": { cue: /caus|result|contaminat|damag|harm|injur/i, ask: ["The pathway from the activity to plaintiff's person or land, with sampling data"] },
  "s1983-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["The date plaintiff knew of the injury against the filing date (two years)"] },
  "mon-violation": { cue: /Amendment|Constitution|depriv|excessive force|unreasonable (?:search|seizure)|false arrest|due process|equal protection/i, ask: ["Which employee did what, and the right it is said to have violated"] },
  "mon-policy": { cue: /polic(?:y|ies)|custom|practice|fail(?:ed|ure) to (?:train|supervise|discipline|investigate)|deliberate indifference|policymaker|pattern/i, ask: ["The written policy or the named policymaker's decision; for a custom, each prior similar incident with date and outcome", "Training curricula, attendance records and internal affairs files for the officers involved"] },
  "mon-cause": { cue: /moving force|proximate(?:ly)?|caus(?:ed|al)|as a (?:direct )?result|resulted in/i, ask: ["How the policy or the training gap, and not the employee's own choice, produced this injury"] },
  "mon-respondeat": { cue: /respondeat superior|vicarious(?:ly)?|employ(?:ed|er|s)\b|agents?, servants?/i, ask: ["Whether anything but the employment relationship ties the entity to the act"] },
  "fr-misrep": { cue: /misrepresent|represent(?:ed|ation)|false(?:ly)?|stated|told|assur(?:ed|ance)|promis|conceal|omit|fail(?:ed|ure) to disclose/i, ask: ["Each statement: the exact words, who said them, to whom, when, and in what document", "Whether each was a statement of existing fact or a prediction or opinion"] },
  "fr-scienter": { cue: /knew|knowing(?:ly)?|knowledge|reckless|aware|intentional(?:ly)?/i, ask: ["What the speaker knew when speaking, and every document that shows it"] },
  "fr-intent": { cue: /intend|intent|in order to induce|for the purpose of|induc/i, ask: ["Why the statement was made and what the speaker stood to gain"] },
  "fr-reliance": { cue: /reli(?:ed|ance)|in reliance|induced/i, ask: ["What plaintiff did because of the statement, and what plaintiff knew or could have checked first", "Any contract clause disclaiming reliance or integrating the deal"] },
  "fr-damages": { cue: /damag|loss|lost|harm|injur/i, ask: ["Each dollar of loss and how it is tied to the statement"] },
  "fr-particularity": { cue: /\b(?:19|20)\d{2}\b|stated|told|represent/i, ask: ["Whether the complaint gives the who, what, when and where of each misstatement"] },
  "biz-sol": { cue: /\b(?:19|20)\d{2}\b/, ask: ["The accrual date, and any discovery-rule facts, against the filing date (six years)"] },
  "ti-right": { cue: /contract|agreement|prospective|expectat|relationship|customer|client|business (?:with|opportunit)|deal/i, ask: ["The contract or the specific expected deal: with whom, for what, how far along"] },
  "ti-malice": { cue: /intentional(?:ly)?|malic|wrongful(?:ly)?|without justification|interfer|induc/i, ask: ["What defendant did, to whom, and its own business reason for doing it", "Whether defendant was a party to the contract (a party cannot interfere with its own contract)"] },
  "ti-cause": { cue: /caus(?:ed|ing)|as a (?:direct )?result|but for|terminat|cancel|lost|withdrew/i, ask: ["Why the third party walked away, in the third party's own words"] },
  "ti-damage": { cue: /damag|loss|lost (?:profits?|revenue|business)|harm/i, ask: ["The profit the lost deal would have produced, and how it is computed"] },
  "ue-benefit": { cue: /benefit|received|retain|enrich|paid|services|goods|labor|work performed/i, ask: ["What was conferred, its value, and proof defendant got it"] },
  "ue-unjust": { cue: /unjust|inequitable|without (?:payment|compensat)|fail(?:ed|ure) to pay|refus(?:ed|al) to pay/i, ask: ["Whether an express contract covers the same subject (which bars the quasi-contract claim)"] },
  "ue-expected": { cue: /expect(?:ed|ation)|remunerat|compensat|payment|invoice/i, ask: ["Invoices, demands and any agreement on price when the benefit was conferred"] },
  "fd-relationship": { cue: /fiduciary|trust(?:ed)? and confidence|agent|trustee|partner|officer|director|attorney|advis|shareholder|member|manag/i, ask: ["The source of the duty: statute, agreement, office held, or the facts showing dependence"] },
  "fd-breach": { cue: /breach|self-dealing|loyalty|divert|usurp|conflict of interest|misappropriat|conceal/i, ask: ["Each act said to breach the duty, with date, and who approved or knew of it"] },
  "fd-harm": { cue: /damag|loss|harm|injur|profit/i, ask: ["Plaintiff's loss, or the profit defendant made from the breach"] },
  "pw-action": { cue: /resolution|ordinance|approv|deni(?:ed|al)|grant(?:ed)?|variance|site plan|adopt|board|council|committee/i, ask: ["The resolution or ordinance, the full record below, and the hearing transcripts"] },
  "pw-arbitrary": { cue: /arbitrary|capricious|unreasonable|contrary to law|ultra vires|not supported by|insufficient (?:evidence|proofs)|conflict of interest|notice/i, ask: ["What in the record supports each finding the board made", "Any defect in notice, jurisdiction or a member's disqualifying interest"] },
  "pw-45days": { cue: /\b(?:19|20)\d{2}\b|publish|publication|notice of (?:the )?decision/i, ask: ["Date of publication of the notice of decision against the filing date (45 days)", "Any ground for enlargement under R. 4:69-6(c)"] },
  "pw-exhaust": { cue: /appeal(?:ed)?|exhaust|board of adjustment|administrative/i, ask: ["Every administrative appeal that was open, and whether it was taken"] },
  "s1983-monell": { cue: /policy|custom|practice|fail(?:ed|ure) to (?:train|supervise|discipline)|Monell|deliberate indifference/i, ask: ["Written policies, training records and prior similar complaints"] },
};

// The injury or the adverse act: a date pleaded beside one of these is a candidate accrual date.
const EVENT = /injur|\bfell\b|\bfall\b|accident|collision|struck|terminat|discharg|\bfired\b|arrest|no shifts|laid off|let go/i;
const CONCLUSORY = /^(?:(?:plaintiff|defendants?)\s+)?(?:repeats?|realleges?|incorporates?)|(?:^|\s)(?:upon information and belief, )?defendants? (?:is|are|was|were) (?:negligent|liable)\b|in violation of (?:the )?(?:law|N\.J\.S\.A)/i;
const INCORPORATES = /\b(?:repeat(?:s|ed)?|re-?alleg(?:es?|ed)|incorporat(?:es?|ed|ing)|restat(?:es?|ed))\b[^.]{0,200}\b(?:as if|as though|herein|above|foregoing|preceding|previous|by reference)/i;
const body = (p: Para) => (p.num ? p.text.replace(new RegExp(`^\\s*${p.num}\\.\\s+`), "") : p.text);
const label = (p: Para & { index: number }) => (p.num ? `¶ ${p.num}` : `paragraph ${p.index + 1}`);

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE = new RegExp(`\\b(?:(${MONTHS})\\s+(\\d{1,2}),?\\s+((?:19|20)\\d{2})|(\\d{1,2})/(\\d{1,2})/((?:19|20)?\\d{2}))\\b`, "g");
function datesIn(text: string): { date: string; at: number }[] {
  return [...text.matchAll(DATE)].map((m) => {
    const y = m[3] ?? (m[6].length === 2 ? `20${m[6]}` : m[6]), mo = m[1] ? MONTHS.split("|").indexOf(m[1]) + 1 : +m[4], d = +(m[2] ?? m[5]);
    return { date: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, at: m.index! };
  });
}

/** The words that mark an element in a pleading or a record, for callers that sort record passages by element. */
export const elementCue = (id: string): RegExp | undefined => ELEMENT[id]?.cue;

const PLACE = "(?:Township|Twp\\.?|Borough|City|Town|Village|County|State)";
const PUBLIC: RegExp[] = [
  /\bTort Claims Act\b|N\.?J\.?S\.?A\.?\s*59:\d|\bpublic (?:entity|entities|employees?)\b|\bBoard of Education\b|\bBd\. of Educ\b|\bmunicipal(?:ity| corporation| entity| defendants?)\b|\bbody politic\b|\bpolitical subdivision\b|\b(?:Housing|Parking|Transit|Turnpike|Port|Sewerage|Utilities) Authority\b|\bNew Jersey Transit\b/i,
  // Named as a party or an employer: "Defendant Township of X", "employed by the City of Y", "(the "Township")".
  new RegExp(`\\bdefendants?,? (?:the )?${PLACE} of\\b`, "i"),
  new RegExp(`\\b(?:employed by|employees? of|officers? (?:of|with|for)|on behalf of) (?:defendants?,? )?(?:the )?${PLACE} of\\b`, "i"),
  new RegExp(`\\(\\s*(?:hereinafter,? )?["“”']?(?:the )?["“”']?${PLACE}["“”']`, "i"),
];
/**
 * Whether the complaint sues a public body, which is what brings in the Tort Claims Act. Nearly every New Jersey
 * complaint names a city, a county and the State in giving someone's address, so a place name counts only where it is a
 * party: in the caption, after "defendant", as an employer, or as the subject of its own allegation.
 */
export function suesPublicEntity(paras: Para[]): boolean {
  if (paras.some((p) => PUBLIC.some((re) => re.test(p.text)))) return true;
  const subject = new RegExp(`^(?:The )?${PLACE} of [A-Z]\\w+`);
  if (paras.some((p) => p.num && subject.test(p.text.replace(/^\s*\d+\.\s+/, "")))) return true;
  // The caption runs up to the first numbered paragraph; the defendants come after the "v."
  const first = paras.findIndex((p) => p.num), caption = paras.slice(0, first < 0 ? 40 : first).map((p) => p.text).join("\n");
  const defendants = caption.split(/(?:^|\s)v(?:s)?\.?(?=\s|$)/im).slice(1).join(" ")
    .split(/\bplaintiffs?\b[^\n]{0,240}?\b(?:by way of|complaining of|residing|resides?|says?|alleges?)\b/i)[0];
  // An address in the opening paragraph ("residing in the City of Newark, County of Essex") is not a party.
  return new RegExp(`${PLACE} of [A-Z]|police department`, "i").test(defendants.replace(new RegExp(`\\b(?:residing|resides?|located|situated?|doing business)\\b[^.;]*|\\b(?:in|within|of) (?:the )?${PLACE} of\\b`, "gi"), " "));
}

export interface MapOptions { filed?: string; /** Where `filed` came from, when it was read off the pleading and not given by the lawyer. */ filedFrom?: string; accrual?: string; lead?: (element: Element, claim: Claim) => Promise<MappedElement["lead"] | undefined> }

/** Build the map from the complaint's paragraphs. `lead` (optional) supplies the leading authority for an element from the library. */
export async function mapClaims(paras: Para[], opts: MapOptions = {}): Promise<ClaimMap> {
  const { common, counts } = splitCounts(paras);
  const publicEntity = suesPublicEntity(paras);
  const allege = (list: (Para & { index: number })[], cue: RegExp, isCommon: boolean): Allegation[] => list.filter((p) => cue.test(p.text) && !INCORPORATES.test(p.text) && !END.test(p.text)).map((p) => { const t = body(p); return { para: label(p), text: t.length > 320 ? `${t.slice(0, 320)}…` : t, common: isCommon }; });
  const mapped: MappedCount[] = [];
  for (const count of counts) {
    const body = count.paras.map((p) => p.text).join("\n");
    const strongInTitle = (id: string) => (CLAIM_CUES[id] ?? []).some(([re, w]) => w >= 3 && re.test(count.title));
    const scores = CLAIMS.map((claim) => ({ claim, score: (CLAIM_CUES[claim.id] ?? []).reduce((n, [re, w]) => n + (re.test(count.title) ? w * 3 : 0) + (re.test(body) ? w : 0), 0) })).filter((s) => s.score >= 5).sort((a, b) => b.score - a.score);
    // A common-law negligence count against a public entity is really a Tort Claims Act count when it is about property.
    let best = scores[0]?.claim.id === "negligence" && publicEntity && scores.some((s) => s.claim.id === "tca-dangerous-condition") ? scores.find((s) => s.claim.id === "tca-dangerous-condition")! : scores[0];
    // The heading governs. If it names a theory with no map on file, and does not also name a mapped claim, the count is left for the lawyer.
    if (best && count.title && OTHER.test(count.title) && !strongInTitle(best.claim.id)) best = undefined as unknown as typeof best;
    // "Title VII: discrimination and retaliation" is not a Law Against Discrimination count, however alike the words.
    const federalOnly = !!count.title && FEDERAL.test(count.title) && !STATE.test(count.title);
    if (best && federalOnly && /^(?:lad-|cepa$|pierce$)/.test(best.claim.id)) best = undefined as unknown as typeof best;
    if (!best) { mapped.push({ count, also: [], why: `${count.title && (OTHER.test(count.title) || federalOnly) ? "The heading names a theory the suite has no element map for." : "No element map on file matches this count."} Map it by hand; the suite's maps cover the Tort Claims Act, LAD, CEPA, NJCRA, § 1983, § 1981 and Monell, Title VII, the ADA, the ADEA, the FMLA, negligence, nuisance, abnormally dangerous activities, contract, the implied covenant, the Consumer Fraud Act, common-law fraud, tortious interference, unjust enrichment, fiduciary duty, defamation, Pierce wrongful discharge and actions in lieu of prerogative writs.`, elements: [], defenses: [] }); continue; }
    // One count often pleads two claims ("disability discrimination and hostile work environment"): map each the heading names.
    const titleCues = (id: string) => (CLAIM_CUES[id] ?? []).filter(([re]) => re.test(count.title));
    const chosen = [best, ...scores.filter((s) => s !== best && !(federalOnly && /^(?:lad-|cepa$|pierce$)/.test(s.claim.id)) && (titleCues(s.claim.id).length >= 2 || titleCues(s.claim.id).some(([, w]) => w >= 6)))].slice(0, 3);
    for (const pick of chosen) {
    const claim = pick.claim;
    const incorporates = count.paras.some((p) => INCORPORATES.test(p.text));
    const elements: MappedElement[] = [];
    for (const element of claim.elements) {
      const e = ELEMENT[element.id];
      const own = e ? allege(count.paras, e.cue, false) : [];
      // A count that incorporates the facts relies on them; one that does not stands on its own paragraphs.
      const alleged = [...own, ...(e && incorporates ? allege(common, e.cue, true) : [])];
      elements.push({ element, alleged: alleged.slice(0, 4), conclusory: alleged.length > 0 && alleged.every((a) => CONCLUSORY.test(a.text) || a.text.length < 60), ask: e?.ask ?? [], lead: await opts.lead?.(element, claim) });
    }
    // A negligence count against a public entity meets the Tort Claims Act's defenses whatever the count is called.
    const tca = claim.id === "negligence" && publicEntity ? CLAIMS.find((c) => c.id === "tca-dangerous-condition")!.defenses : [];
    const defenses = [...claim.defenses, ...tca].map((element) => { const e = ELEMENT[element.id]; return { element, facts: e && !/-sol$/.test(element.id) ? [...allege(count.paras, e.cue, false), ...allege(common, e.cue, true)].slice(0, 3) : [], ask: e?.ask ?? [] }; });
    mapped.push({ count, claim, also: scores.filter((s) => !chosen.includes(s) && s.score >= best.score * 0.6).map((s) => s.claim), why: `Matched on ${(CLAIM_CUES[claim.id] ?? []).filter(([re]) => re.test(count.title) || re.test(body)).map(([re]) => (`${count.title}\n${body}`.match(re)?.[0] ?? "").trim()).filter(Boolean).slice(0, 3).map((w) => `"${w}"`).join(", ")}.`, elements, defenses });
    }
  }
  const dates = [...common, ...counts.flatMap((c) => c.paras)].flatMap((p) => datesIn(p.text).map(({ date, at }) => ({ date, para: label(p), text: body(p).length > 200 ? `${body(p).slice(0, 200)}…` : body(p), event: EVENT.test(p.text.slice(Math.max(0, at - 90), at + 110)) })));
  // The accrual date is assumed: the first date pleaded beside the injury or the adverse act. The lawyer confirms it.
  const accrual = opts.accrual ? { date: opts.accrual, para: "given", text: "" } : dates.find((d) => d.event);
  const timeline: Finding[] = [];
  const has = (test: (id: string) => boolean) => mapped.some((m) => m.claim && test(m.claim.id));
  if (accrual) timeline.push({ para: 0, severity: "info", code: "ACCRUAL_ASSUMED", message: opts.accrual ? `Accrual date given: ${accrual.date}.` : `Accrual assumed to be ${accrual.date}, from ${accrual.para}. Confirm it before relying on any deadline below.` });
  if (accrual && has((id) => id === "tca-dangerous-condition" || (publicEntity && id === "negligence"))) timeline.push(...tcaTimeline({ accrual: accrual.date, suitFiled: opts.filed }));
  if (accrual && has((id) => id.startsWith("lad-"))) timeline.push(...ladTimeline(accrual.date, opts.filed));
  if (opts.filed) {
    if (opts.filedFrom) timeline.push({ para: 0, severity: "info", code: "FILED_ASSUMED", message: `Filing date taken as ${opts.filed}, from the ${opts.filedFrom} on the first page. Confirm it. If this is an amended complaint, the original filing date may control (relation back: R. 4:9-3; Fed. R. Civ. P. 15(c)).` });
    // What the filing date alone settles: anything before the look-back line is outside the limitations period, whatever the accrual date turns out to be.
    const back = (years: number) => { const d = new Date(`${opts.filed}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - years); return d.toISOString().slice(0, 10); };
    const near = (line: string) => { const t = +new Date(line); const hits = [...new Map(dates.filter((d) => Math.abs(+new Date(d.date) - t) <= 45 * 864e5).map((d) => [`${d.date} ${d.para}`, d])).values()].sort((a, b) => a.date.localeCompare(b.date)); return hits.length ? ` Dates pleaded within 45 days of that line: ${hits.map((d) => `${d.date} (${d.para})`).join(", ")}.` : ""; };
    const periods: [(id: string) => boolean, string, number, string][] = [[(id) => id === "cepa", "CEPA", 1, "N.J.S.A. 34:19-5"], [(id) => id === "defamation", "Defamation (from each publication)", 1, "N.J.S.A. 2A:14-3"], [(id) => id.startsWith("lad-"), "LAD", 2, "Montells v. Haynes, 133 N.J. 282 (1993)"], [(id) => id === "njcra" || id === "section-1983" || id === "monell" || id === "negligence" || id === "tca-dangerous-condition", "Personal-injury and civil-rights counts", 2, "N.J.S.A. 2A:14-2; N.J.S.A. 59:8-8"], [(id) => id === "breach-of-contract" || id === "cfa" || id === "good-faith" || id === "fraud" || id === "tortious-interference" || id === "unjust-enrichment" || id === "fiduciary-duty", "Contract, fraud and business-tort counts", 6, "N.J.S.A. 2A:14-1"], [(id) => id === "nuisance" || id === "trespass", "Nuisance and trespass to land (two years if the defendant is a public entity, N.J.S.A. 59:8-8)", 6, "N.J.S.A. 2A:14-1; Russo Farms, Inc. v. Vineland Bd. of Educ., 144 N.J. 84 (1996)"], [(id) => id.startsWith("fmla-"), "FMLA (three years if the violation was willful)", 2, "29 U.S.C. § 2617(c)(1), (2)"], [(id) => id === "section-1981", "Section 1981 (claims the 1991 Act made possible, such as termination and hostile environment; other § 1981 claims borrow the state period)", 4, "28 U.S.C. § 1658(a); Jones v. R.R. Donnelley & Sons Co., 541 U.S. 369 (2004)"]];
    if (has((id) => id === "prerogative-writs")) { const d = new Date(`${opts.filed}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 45); const line = d.toISOString().slice(0, 10); timeline.push({ para: 0, severity: "warn", code: "LOOKBACK", message: `Prerogative writs: 45 days. Suit was filed ${opts.filed}; if the right to review accrued (for a land-use board, notice of the decision was published) before ${line}, the complaint is late unless the court enlarges the time (R. 4:69-6(a), (b)(3), (c)).${near(line)}` }); }
    for (const [test, name, years, auth] of periods) if (has(test)) timeline.push({ para: 0, severity: "warn", code: "LOOKBACK", message: `${name}: ${years} year${years === 1 ? "" : "s"}. Suit was filed ${opts.filed}; an act before ${back(years)} is outside the period unless tolled or part of a continuing violation (${auth}).${near(back(years))}` });
  }
  return { counts: mapped, common: common.length, dates, timeline, publicEntity };
}

export function claimMapText(m: ClaimMap): string {
  const out: string[] = [`CLAIM AND DEFENSE MAP: ${m.counts.length} count${m.counts.length === 1 ? "" : "s"}; ${m.common} paragraphs of common facts.`];
  if (!m.counts.length) out.push("No count headings were found (FIRST COUNT, COUNT I, FIRST CAUSE OF ACTION). If this is a notice of removal or a brief, give the complaint itself, which is usually its Exhibit A.");
  const gaps = m.counts.flatMap((c) => c.elements.filter((e) => !e.alleged.length).map((e) => `${c.count.label}: ${e.element.text}`));
  if (gaps.length) out.push(`PLEADING GAPS (no paragraph alleges the element; consider R. 4:6-2(e) or Rule 12(b)(6))\n${gaps.map((g) => `- ${g}`).join("\n")}`);
  for (const c of m.counts) {
    const lines = [`${c.count.label.toUpperCase()}${c.count.title ? `: ${c.count.title}` : ""}`, c.claim ? `Read as: ${c.claim.name}. ${c.why}${c.also.length ? ` Could also be: ${c.also.map((a) => a.name).join("; ")}.` : ""}` : c.why];
    for (const e of c.elements) {
      lines.push(`  ELEMENT  ${e.element.text}\n           Authority: ${e.element.authority}${e.element.checked ? "" : "  [unverified: check before relying on it]"}`);
      if (!e.alleged.length) lines.push("           NOT ALLEGED: no paragraph of this count or the incorporated facts speaks to it.");
      else lines.push(...e.alleged.map((a) => `           ${a.para}${a.common ? " (facts)" : ""}: ${a.text}`), ...(e.conclusory ? ["           Only a conclusion is pleaded; no fact supports it."] : []));
      if (e.lead) lines.push(`           Leading case: ${e.lead.cite}${e.lead.flag ? `  ** ${e.lead.flag} **` : ""}\n             "${e.lead.passage}"`);
      if (e.ask.length) lines.push(`           Ask for: ${e.ask.join("; ")}.`);
    }
    for (const d of c.defenses) lines.push(`  DEFENSE  ${d.element.text}\n           Authority: ${d.element.authority}${d.element.checked ? "" : "  [unverified: check before relying on it]"}`, ...d.facts.map((a) => `           ${a.para}${a.common ? " (facts)" : ""}: ${a.text}`), ...(d.ask.length ? [`           Pin down: ${d.ask.join("; ")}.`] : []));
    out.push(lines.join("\n"));
  }
  if (m.timeline.length) out.push(`DEADLINES FROM THE DATES PLEADED (confirm the accrual date)\n${m.timeline.map((f) => `- ${f.message}`).join("\n")}`);
  if (m.dates.length) {
    const uniq = [...new Map(m.dates.map((d) => [`${d.date} ${d.para}`, d])).values()].sort((a, b) => a.date.localeCompare(b.date));
    const events = uniq.filter((d) => d.event);
    out.push(`DATES PLEADED BESIDE AN INJURY OR ADVERSE ACT (${events.length} of ${uniq.length} dates in the complaint)\n${events.slice(0, 30).map((d) => `- ${d.date}  ${d.para}: ${d.text}`).join("\n") || "- None."}`);
  }
  out.push("A paragraph is matched to an element by the words pleaders use; read each one. A gap means no such words appear, not that the count must fail.");
  return out.join("\n\n");
}

/** The map as a Word document: one table per count, a row per element and defense, ready to mark up. */
export async function claimMapDocx(m: ClaimMap, title = "CLAIM AND DEFENSE MAP"): Promise<Buffer> {
  const p = (text: string, o: { bold?: boolean; italics?: boolean; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold, italics: o.italics })], spacing: { after: o.after ?? 80 } });
  const cell = (paras: Paragraph[], width: number) => new TableCell({ width: { size: width, type: WidthType.PERCENTAGE }, children: paras.length ? paras : [p("")] });
  const row = (cells: Paragraph[][]) => new TableRow({ children: cells.map((c, i) => cell(c, [30, 40, 30][i])) });
  const auth = (e: Element) => p(`${e.authority}${e.checked ? "" : " [unverified]"}`, { italics: true });
  const body: (Paragraph | Table)[] = [p(title, { bold: true, after: 200 })];
  const gaps = m.counts.flatMap((c) => c.elements.filter((e) => !e.alleged.length).map((e) => `${c.count.label}: ${e.element.text}`));
  if (gaps.length) body.push(p("Pleading gaps: no paragraph alleges the element", { bold: true }), ...gaps.map((g) => p(`•  ${g}`)), p("", { after: 160 }));
  if (m.timeline.length) body.push(p("Deadlines from the dates pleaded (confirm the accrual date)", { bold: true }), ...m.timeline.map((f) => p(`•  ${f.message}`)), p("", { after: 160 }));
  for (const c of m.counts) {
    body.push(p(`${c.count.label.toUpperCase()}${c.count.title ? `: ${c.count.title}` : ""}`, { bold: true }), p(c.claim ? `Read as: ${c.claim.name}. ${c.why}${c.also.length ? ` Could also be: ${c.also.map((a) => a.name).join("; ")}.` : ""}` : c.why, { after: 120 }));
    if (!c.claim) continue;
    body.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
      row([[p("Element or defense", { bold: true })], [p("Where the complaint says so", { bold: true })], [p("Proof to get", { bold: true })]]),
      ...c.elements.map((e) => row([[p(e.element.text), auth(e.element), ...(e.lead ? [p(`Leading case: ${e.lead.cite}${e.lead.flag ? ` (${e.lead.flag})` : ""}`)] : [])],
        e.alleged.length ? [...e.alleged.map((a) => p(`${a.para}${a.common ? " (facts)" : ""}: ${a.text}`)), ...(e.conclusory ? [p("Only a conclusion is pleaded; no fact supports it.", { bold: true })] : [])] : [p("NOT ALLEGED. No paragraph of this count or the incorporated facts speaks to it.", { bold: true })],
        e.ask.map((a) => p(`•  ${a}`))])),
      ...c.defenses.map((d) => row([[p(`Defense: ${d.element.text}`), auth(d.element)], d.facts.map((a) => p(`${a.para}${a.common ? " (facts)" : ""}: ${a.text}`)), d.ask.map((a) => p(`•  ${a}`))])),
    ] }), p("", { after: 200 }));
  }
  body.push(p("A paragraph is matched to an element by the words pleaders use; read each one. A gap means no such words appear, not that the count must fail. Entries marked unverified have not been compared with a primary source.", { italics: true }));
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
